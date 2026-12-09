"use client";

import { type MouseEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { notFound, useParams, useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { ArrowLeft, Pencil, Plus, Trash2 } from "lucide-react";

import { Link } from "@/components/ui/link";
import { formatDateOnlyForDisplay } from "@/lib/date-only";
import { logger } from "@/lib/logger";
import { ROUTES } from "@/lib/routes";
import { hasPermission } from "@/lib/permissions";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

import { ShipmentItemsTable } from "@/components/tenant/shipments/shipment-items-table";
import {
  buildExpectedShipmentItemSnapshot,
  buildShipmentItemDeletion,
  deriveManualReleasedDrafts,
} from "@/components/tenant/shipments/manual-released-draft";
import {
  buildConflictRecoveryMessage,
  buildMissingResourceMessage,
  type ConflictRecoveryContext,
} from "@/components/tenant/shipments/conflict-recovery-message";
import { SpeciesPickerDialog } from "@/components/tenant/shipments/species-picker-dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  computeItemRemaining,
  computeShipmentReleasedTotal,
  formatReleasedQuantity,
  type ReleaseHistoryRow,
  type ShipmentDetailResponse,
  type ShipmentItemRow,
  type SpeciesPickerOption,
} from "@/components/tenant/shipments/types";
import type { SpeciesImage } from "@/lib/wingspan/images";
import {
  confirmDiscardUnsavedChanges,
  useUnsavedChangesWarning,
} from "@/hooks/use-unsaved-changes-warning";
import {
  commitParsedMetrics,
  deriveMetricDrafts,
  hasRawQuantityEdits,
  metricDraftKey,
  type MetricKey,
} from "@/components/tenant/shipments/metric-draft";

const METRIC_TO_API: Record<MetricKey, string> = {
  numberReceived: "number_received",
  emergedInTransit: "emerged_in_transit",
  damagedInTransit: "damaged_in_transit",
  diseasedInTransit: "diseased_in_transit",
  parasite: "parasite",
  nonEmergence: "non_emergence",
  poorEmergence: "poor_emergence",
};

export default function ShipmentDetailPage() {
  const params = useParams<{ institution: string; id: string }>();
  const router = useRouter();
  const { data: session } = useSession();
  const canDelete = hasPermission(session?.user?.role ?? "", "DELETE_SHIPMENT");
  const slug = params?.institution ?? "";
  const shipmentId = Number(params?.id);

  const [data, setData] = useState<ShipmentDetailResponse | null>(null);
  const [releases, setReleases] = useState<ReleaseHistoryRow[]>([]);
  const [status, setStatus] = useState<"idle" | "loading" | "error">("loading");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [forceEditPrompted, setForceEditPrompted] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draftItems, setDraftItems] = useState<ShipmentItemRow[]>([]);
  const [releasedInputs, setReleasedInputs] = useState<Record<number, string>>({});
  // Raw Received/loss text, keyed by `metricDraftKey`. Present only for boxes
  // the user has touched; everything else reads its committed number.
  const [metricInputs, setMetricInputs] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [pendingRecovery, setPendingRecovery] = useState<ConflictRecoveryContext | null>(null);

  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Species catalog for the picker is lazy-loaded the first time the user
  // opens it from edit mode. We keep it in state so re-opening is instant.
  const [pickerOpen, setPickerOpen] = useState(false);
  const [species, setSpecies] = useState<SpeciesPickerOption[]>([]);
  const [speciesLoaded, setSpeciesLoaded] = useState(false);

  // Counter for temporary IDs assigned to newly added (unsaved) items.
  // Real shipment item ids are positive serials, so negative ids are an
  // unambiguous "this is a draft, send via add_items" marker.
  const tempIdCounter = useRef(0);
  // Edit mode's "Add butterflies"; force-edit "Continue" hands focus here (the "Edit items"
  // button that opened the prompt is gone once editing starts).
  const addButtonRef = useRef<HTMLButtonElement>(null);

  const tenantHeaders = useMemo(() => ({ "x-tenant-slug": slug }), [slug]);

  const loadShipment = useCallback(
    async (
      signal?: AbortSignal,
      options?: { recovery?: ConflictRecoveryContext; resetEditingDraft?: boolean },
    ) => {
      const recovery = options?.recovery;
      setStatus("loading");
      if (!recovery) {
        setPendingRecovery(null);
        setErrorMessage(null);
      }
      // Reloading after a conflict failed: keep the context so an explicit
      // retry can finish recovery. Nothing retries the mutation itself.
      const failRecovery = (context: ConflictRecoveryContext) => {
        setStatus("error");
        setPendingRecovery(context);
        setErrorMessage(
          buildConflictRecoveryMessage({
            entity: "shipment",
            ...context,
            outcome: "reload-failed",
          }),
        );
      };
      try {
        // Fetch the shipment + its release history in parallel. The release
        // endpoint already returns totalReleased per event so the history table
        // can render without an extra round-trip.
        const [detailResponse, releasesResponse] = await Promise.all([
          fetch(`/api/tenant/shipments/${shipmentId}`, { headers: tenantHeaders, signal }),
          fetch(`/api/tenant/shipments/${shipmentId}/releases`, {
            headers: tenantHeaders,
            signal,
          }),
        ]);

        const detailResult = await detailResponse.json().catch(() => null);
        if (signal?.aborted) return;
        if (!detailResponse.ok) {
          if (recovery && detailResponse.status === 404) {
            // The shipment itself is gone; retrying cannot succeed.
            setStatus("error");
            setPendingRecovery(null);
            setErrorMessage(
              buildMissingResourceMessage({ entity: "shipment", action: recovery.action }),
            );
          } else if (recovery) {
            failRecovery(recovery);
          } else {
            setStatus("error");
            setErrorMessage(detailResult?.error?.message ?? "Failed to load shipment.");
          }
          return;
        }
        setData(detailResult);
        const currentItems: ShipmentItemRow[] = detailResult.items ?? [];
        setDraftItems(currentItems);
        if (options?.resetEditingDraft) {
          setReleasedInputs(
            Object.fromEntries(
              currentItems
                .filter((item) => item.id > 0 && item.goodEmergence !== null)
                .map((item) => [item.id, String(item.goodEmergence)]),
            ),
          );
          setMetricInputs({});
          setEditing(true);
          setForceEditPrompted(false);
          setPickerOpen(false);
          tempIdCounter.current = 0;
        }

        // Releases are non-essential — if they fail to load, surface the
        // shipment anyway and just leave the history empty.
        if (releasesResponse.ok) {
          const releasesResult = await releasesResponse.json().catch(() => null);
          if (signal?.aborted) return;
          const events = Array.isArray(releasesResult?.releaseEvents)
            ? (releasesResult.releaseEvents as ReleaseHistoryRow[]).map((row) => ({
                ...row,
                totalLosses: Number(row.totalLosses ?? 0),
              }))
            : [];
          setReleases(events);
        } else {
          setReleases([]);
        }

        setStatus("idle");
        if (recovery) {
          setPendingRecovery(null);
          setErrorMessage(
            buildConflictRecoveryMessage({ entity: "shipment", ...recovery, outcome: "recovered" }),
          );
        }
      } catch (err) {
        if (signal?.aborted) return;
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (recovery) {
          failRecovery(recovery);
        } else {
          setStatus("error");
          setErrorMessage("Failed to load shipment.");
        }
      }
    },
    [shipmentId, tenantHeaders],
  );

  useEffect(() => {
    const ac = new AbortController();
    void loadShipment(ac.signal);
    return () => ac.abort();
  }, [loadShipment]);

  const releasedDrafts = useMemo(
    () => deriveManualReleasedDrafts(draftItems, releasedInputs),
    [draftItems, releasedInputs],
  );

  const metricDrafts = useMemo(
    () => deriveMetricDrafts(draftItems, metricInputs),
    [draftItems, metricInputs],
  );

  // Gated on `editing`: outside edit mode the drafts mirror the server's rows,
  // and a legacy out-of-range row is not a draft the user can correct.
  const hasInvalidMetricDraft = useMemo(
    () => editing && Object.values(metricDrafts).some((draft) => draft.value === null),
    [editing, metricDrafts],
  );

  const hasInvalidReleasedDraft = useMemo(
    () => editing && Object.values(releasedDrafts).some((draft) => draft.value === null),
    [editing, releasedDrafts],
  );

  const hasInvalidDraft = hasInvalidMetricDraft || hasInvalidReleasedDraft;

  const accountingItems = useMemo(() => {
    if (!editing) return data?.items ?? [];
    return draftItems.map((item) => {
      const releasedDraft = releasedDrafts[item.id];
      return releasedDraft?.value === null || releasedDraft?.value === undefined
        ? item
        : { ...item, goodEmergence: releasedDraft.value };
    });
  }, [data, draftItems, editing, releasedDrafts]);

  // A refused entry leaves its column's last committed number in place, so
  // every total that number feeds is reported unavailable rather than shown as
  // an accounting figure the boxes contradict.
  const totals = useMemo(() => {
    const items = accountingItems;
    const totalReceived = hasInvalidMetricDraft
      ? null
      : items.reduce((acc, item) => acc + item.numberReceived, 0);
    const totalLosses = hasInvalidMetricDraft
      ? null
      : items.reduce(
          (acc, item) =>
            acc +
            item.emergedInTransit +
            item.damagedInTransit +
            item.diseasedInTransit +
            item.parasite +
            item.nonEmergence +
            item.poorEmergence,
          0,
        );
    const totalReleased = hasInvalidDraft ? null : computeShipmentReleasedTotal(items);
    const remaining = hasInvalidDraft
      ? null
      : items.reduce((acc, item) => acc + computeItemRemaining(item), 0);
    return {
      totalReceived,
      totalLosses,
      totalReleased,
      remaining,
      isCompleted: items.length > 0 && remaining === 0,
    };
  }, [accountingItems, hasInvalidDraft, hasInvalidMetricDraft]);

  const speciesAbortRef = useRef<AbortController | null>(null);

  const loadSpecies = useCallback(async () => {
    if (speciesLoaded) return;
    speciesAbortRef.current?.abort();
    const ac = new AbortController();
    speciesAbortRef.current = ac;
    try {
      const response = await fetch("/api/tenant/species", {
        headers: tenantHeaders,
        signal: ac.signal,
      });
      const result = await response.json().catch(() => null);
      if (ac.signal.aborted) return;
      const rows = Array.isArray(result?.species) ? result.species : [];
      const options: SpeciesPickerOption[] = rows
        .map(
          (row: {
            id?: number;
            scientificName?: string;
            commonName?: string;
            commonNameOverride?: string;
            family?: string;
            images?: SpeciesImage[];
          }) => {
            const id = typeof row.id === "number" ? row.id : Number(row.id);
            const sci = (row.scientificName ?? "").trim();
            if (!Number.isFinite(id) || id <= 0 || !sci) return null;
            const common =
              (row.commonNameOverride ?? "").trim() || (row.commonName ?? "").trim() || sci;
            return {
              id,
              scientificName: sci,
              commonName: common,
              family: (row.family ?? "").trim() || "—",
              images: row.images ?? [],
            };
          },
        )
        .filter((row: SpeciesPickerOption | null): row is SpeciesPickerOption => row !== null);
      setSpecies(options);
      setSpeciesLoaded(true);
    } catch (error) {
      if (ac.signal.aborted) return;
      if (error instanceof DOMException && error.name === "AbortError") return;
      // Picker will show an empty list; user can close and reopen to retry.
      logger.error("Failed to load species for picker:", error);
    }
  }, [speciesLoaded, tenantHeaders]);

  useEffect(() => {
    return () => speciesAbortRef.current?.abort();
  }, []);

  const handleStartEditing = () => {
    setForceEditPrompted(false);
    setDraftItems(data?.items ?? []);
    setReleasedInputs(
      Object.fromEntries(
        (data?.items ?? [])
          .filter((item) => item.id > 0 && item.goodEmergence !== null)
          .map((item) => [item.id, String(item.goodEmergence)]),
      ),
    );
    setMetricInputs({});
    setEditing(true);
  };

  const handleCancelEditing = () => {
    // Cancel doesn't navigate, so the hook can't see it — confirm here.
    if (isDirty && !confirmDiscardUnsavedChanges()) return;
    setEditing(false);
    setDraftItems(data?.items ?? []);
    setReleasedInputs({});
    setMetricInputs({});
    // Reset the temp id counter so a fresh edit session starts at -1.
    tempIdCounter.current = 0;
  };

  const handleOpenPicker = () => {
    void loadSpecies();
    setPickerOpen(true);
  };

  const handlePickerConfirm = useCallback((chosen: SpeciesPickerOption[]) => {
    setDraftItems((current) => {
      const existingSpeciesIds = new Set(current.map((item) => item.butterflySpeciesId));
      const additions: ShipmentItemRow[] = chosen
        .filter((option) => !existingSpeciesIds.has(option.id))
        .map((option) => {
          tempIdCounter.current -= 1;
          return {
            id: tempIdCounter.current,
            butterflySpeciesId: option.id,
            scientificName: option.scientificName,
            commonName: option.commonName,
            images: option.images,
            numberReceived: 0,
            emergedInTransit: 0,
            damagedInTransit: 0,
            diseasedInTransit: 0,
            parasite: 0,
            nonEmergence: 0,
            poorEmergence: 0,
            inFlightQuantity: 0,
            goodEmergence: 0,
          };
        });
      return [...current, ...additions];
    });
  }, []);

  const handleMetricChange = useCallback(
    (itemId: number, field: MetricKey, raw: string) => {
      const nextInputs = { ...metricInputs, [metricDraftKey(itemId, field)]: raw };
      setMetricInputs(nextInputs);
      // Commit only usable numbers, and re-resolve the whole item: this edit
      // can widen another column's bound, and a committed number that lagged
      // behind its box would be the one that got saved. An entry that still
      // doesn't parse keeps its last valid number, so the bounds derived from
      // it stay computable while the raw text — and its error — stay on screen.
      setDraftItems((current) =>
        current.map((item) => (item.id === itemId ? commitParsedMetrics(item, nextInputs) : item)),
      );
    },
    [metricInputs],
  );

  const handleReleasedChange = useCallback((itemId: number, raw: string) => {
    setReleasedInputs((current) => ({ ...current, [itemId]: raw }));
  }, []);

  const releasedErrors = useMemo(() => {
    const errors: Record<number, string | undefined> = {};
    for (const [itemId, draft] of Object.entries(releasedDrafts)) {
      if (draft.error) errors[Number(itemId)] = draft.error;
    }
    return errors;
  }, [releasedDrafts]);

  /**
   * The edit session's diff against the server's values. Shared by Save and
   * the unsaved-changes guard so there is one definition of "changed".
   */
  const pendingChanges = useMemo(() => {
    const originalItems = data?.items ?? [];
    const original = new Map(originalItems.map((item) => [item.id, item]));
    // Only consider real (positive id) draft rows when computing deletions —
    // negative ids are session-local additions, not existing rows.
    const existingDraftIds = new Set(
      draftItems.filter((item) => item.id > 0).map((item) => item.id),
    );

    const updateItems = draftItems
      .filter((draft) => {
        if (draft.id <= 0) return false;
        const orig = original.get(draft.id);
        if (!orig) return false;
        return (
          (Object.keys(METRIC_TO_API) as MetricKey[]).some((k) => orig[k] !== draft[k]) ||
          releasedDrafts[draft.id]?.changed === true
        );
      })
      .map((draft) => {
        const orig = original.get(draft.id)!;
        const releasedDraft = releasedDrafts[draft.id];
        return {
          id: draft.id,
          number_received: draft.numberReceived,
          emerged_in_transit: draft.emergedInTransit,
          damaged_in_transit: draft.damagedInTransit,
          diseased_in_transit: draft.diseasedInTransit,
          parasite: draft.parasite,
          non_emergence: draft.nonEmergence,
          poor_emergence: draft.poorEmergence,
          ...(releasedDraft?.changed && releasedDraft.value !== null
            ? { good_emergence: releasedDraft.value }
            : {}),
          expected_item: buildExpectedShipmentItemSnapshot(orig),
        };
      });

    const addItems = draftItems
      .filter((draft) => draft.id <= 0)
      .map((draft) => ({
        butterfly_species_id: draft.butterflySpeciesId,
        number_received: draft.numberReceived,
        emerged_in_transit: draft.emergedInTransit,
        damaged_in_transit: draft.damagedInTransit,
        diseased_in_transit: draft.diseasedInTransit,
        parasite: draft.parasite,
        non_emergence: draft.nonEmergence,
        poor_emergence: draft.poorEmergence,
      }));

    const deleteItems = originalItems
      .filter((item) => !existingDraftIds.has(item.id))
      .map(buildShipmentItemDeletion);

    return { updateItems, addItems, deleteItems };
  }, [data, draftItems, releasedDrafts]);

  const isDirty =
    editing &&
    (pendingChanges.updateItems.length > 0 ||
      pendingChanges.addItems.length > 0 ||
      pendingChanges.deleteItems.length > 0 ||
      hasRawQuantityEdits(data?.items ?? [], draftItems, metricInputs, releasedInputs));

  useUnsavedChangesWarning(isDirty && !saving);

  const handleRemoveDraftItem = useCallback((itemId: number) => {
    setDraftItems((current) => current.filter((item) => item.id !== itemId));
  }, []);

  const handleSave = async () => {
    if (!data) return;

    if (hasInvalidDraft) {
      setErrorMessage("Correct the invalid values before saving.");
      return;
    }

    const { updateItems, addItems, deleteItems } = pendingChanges;

    if (updateItems.length === 0 && addItems.length === 0 && deleteItems.length === 0) {
      setEditing(false);
      setReleasedInputs({});
      setMetricInputs({});
      return;
    }

    setSaving(true);
    setErrorMessage(null);
    try {
      const body: Record<string, unknown> = {};
      if (updateItems.length > 0) body.update_items = updateItems;
      if (addItems.length > 0) body.add_items = addItems;
      if (deleteItems.length > 0) body.delete_items = deleteItems;

      const response = await fetch(`/api/tenant/shipments/${shipmentId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", ...tenantHeaders },
        body: JSON.stringify(body),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) {
        // A field-level validation issue (e.g. "Total losses cannot exceed
        // number received") is more actionable than the generic top-level
        // message, so prefer it when present.
        const detailMessage: string | undefined = result?.error?.details?.[0]?.message;
        const message = detailMessage ?? result?.error?.message ?? "Unable to save changes.";
        // 409: something loaded here changed (or the request hit a rule that
        // only current values can explain). 404: the shipment may be gone.
        // Either way, reload authoritative values; the reload decides whether
        // the editor recovers or ends in a "no longer exists" state.
        if (response.status === 409 || response.status === 404) {
          await loadShipment(undefined, {
            recovery: { action: "save", serverMessage: message },
            resetEditingDraft: true,
          });
        } else {
          setErrorMessage(message);
        }
        return;
      }
      setEditing(false);
      setReleasedInputs({});
      setMetricInputs({});
      tempIdCounter.current = 0;
      await loadShipment();
      // loadShipment without a signal is fine here — the post-save reload
      // is short-lived and intentionally outlives the original effect.
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = async (event: MouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    if (!canDelete || deleting) return;
    setDeleting(true);
    setErrorMessage(null);
    try {
      const response = await fetch(`/api/tenant/shipments/${shipmentId}`, {
        method: "DELETE",
        headers: tenantHeaders,
      });
      if (!response.ok) {
        const result = await response.json().catch(() => null);
        setDeleteOpen(false);
        setErrorMessage(result?.error?.message ?? "Unable to delete shipment.");
        return;
      }
      setDeleteOpen(false);
      router.push(ROUTES.tenant.shipments(slug));
    } catch {
      setDeleteOpen(false);
      setErrorMessage("Unable to delete shipment.");
    } finally {
      setDeleting(false);
    }
  };

  // Bad URL ids — bail to the nearest not-found boundary instead of showing a
  // bespoke "invalid id" message inside the tenant shell.
  if (!Number.isFinite(shipmentId) || shipmentId <= 0) {
    notFound();
  }

  if (status === "loading") {
    return (
      <div className="text-muted-foreground" role="status" aria-live="polite" aria-busy="true">
        Loading shipment…
      </div>
    );
  }
  if (status === "error" || !data) {
    return (
      <div className="flex flex-col gap-4">
        <p className="text-destructive" role="alert">
          {errorMessage ?? "Shipment not available."}
        </p>
        {pendingRecovery && (
          <Button
            type="button"
            onClick={() =>
              void loadShipment(undefined, {
                recovery: pendingRecovery,
                resetEditingDraft: true,
              })
            }
          >
            Retry loading current values
          </Button>
        )}
        <Button asChild variant="outline">
          <Link href={ROUTES.tenant.shipments(slug)}>
            <ArrowLeft className="size-4" />
            Back to shipments
          </Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <Button asChild variant="ghost" size="sm" className="-ml-2">
            <Link href={ROUTES.tenant.shipments(slug)}>
              <ArrowLeft className="size-4" />
              All shipments
            </Link>
          </Button>
          <h1 className="text-3xl font-semibold">Shipment from {data.shipment.supplierCode}</h1>
          <p className="text-muted-foreground">
            Shipped {formatDateOnlyForDisplay(data.shipment.shipmentDate)} · Arrived{" "}
            {formatDateOnlyForDisplay(data.shipment.arrivalDate)}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {!editing && !totals.isCompleted && data.items.length > 0 && (
            <Button asChild>
              <Link href={ROUTES.tenant.shipmentReleaseNew(slug, shipmentId)}>Add release</Link>
            </Button>
          )}
          {!editing && (
            <Button variant="outline" onClick={() => setForceEditPrompted(true)}>
              <Pencil className="size-4" />
              Edit items
            </Button>
          )}
          {!editing && canDelete && (
            <Button variant="destructive" onClick={() => setDeleteOpen(true)}>
              <Trash2 aria-hidden="true" className="size-4" />
              Delete
            </Button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-4 gap-3">
        <Card className="gap-1 py-3">
          <CardHeader className="px-3">
            <CardDescription className="text-xs">Status</CardDescription>
          </CardHeader>
          <CardContent className="px-3">
            <div className="text-base font-semibold">
              {hasInvalidDraft
                ? "Invalid draft"
                : totals.isCompleted
                  ? "Completed"
                  : `${totals.remaining} remaining`}
            </div>
          </CardContent>
        </Card>
        <SummaryCard label="Received" value={totals.totalReceived ?? "—"} />
        <SummaryCard label="Losses" value={totals.totalLosses ?? "—"} />
        <SummaryCard
          label="Released"
          value={hasInvalidDraft ? "—" : formatReleasedQuantity(totals.totalReleased)}
        />
      </div>

      {errorMessage && (
        <div className="text-destructive text-sm" role="alert">
          {errorMessage}
        </div>
      )}

      <Card>
        {/*
          Sticky so the title and (most importantly) the Save / Cancel buttons
          remain visible while the user scrolls through a long species list.
          The nearest scroll ancestor is the tenant `<main>` so `top-0` pins
          this just below the tenant header.
        */}
        <CardHeader className="bg-card sticky top-0 z-10 flex flex-row items-center justify-between gap-4 space-y-0 rounded-t-xl border-b">
          <div>
            <CardTitle>Butterflies</CardTitle>
            <CardDescription>
              {editing
                ? "Editing the shipment items directly. Be careful — this bypasses release tracking."
                : "Search and review the species in this shipment."}
            </CardDescription>
          </div>
          {editing && (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                ref={addButtonRef}
                variant="secondary"
                onClick={handleOpenPicker}
                disabled={saving}
              >
                <Plus className="size-4" />
                Add butterflies
              </Button>
              <Button variant="outline" onClick={handleCancelEditing} disabled={saving}>
                Cancel
              </Button>
              <Button onClick={handleSave} disabled={saving || hasInvalidDraft}>
                {saving ? "Saving…" : "Save changes"}
              </Button>
            </div>
          )}
        </CardHeader>
        <CardContent>
          <ShipmentItemsTable
            items={editing ? draftItems : data.items}
            editing={editing}
            onMetricChange={handleMetricChange}
            metricDrafts={metricDrafts}
            releasedInputs={releasedInputs}
            releasedErrors={releasedErrors}
            releasedDrafts={releasedDrafts}
            onReleasedChange={handleReleasedChange}
            onRemoveItem={handleRemoveDraftItem}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Release history</CardTitle>
          <CardDescription>
            All releases recorded against this shipment, newest first.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {releases.length === 0 ? (
            <p className="text-muted-foreground rounded-md border p-6 text-center text-sm">
              No releases yet.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Release date</TableHead>
                    <TableHead>Released by</TableHead>
                    <TableHead className="text-right">Released</TableHead>
                    <TableHead className="text-right">Losses</TableHead>
                    <TableHead className="text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {releases.map((release) => (
                    <TableRow key={release.id}>
                      <TableCell className="font-medium">
                        {formatDateOnlyForDisplay(release.releaseDate)}
                      </TableCell>
                      <TableCell>{release.releasedBy}</TableCell>
                      <TableCell className="text-right">{release.totalReleased}</TableCell>
                      <TableCell className="text-right">{release.totalLosses}</TableCell>
                      <TableCell className="text-right">
                        <Button asChild size="sm" variant="outline">
                          <Link
                            href={ROUTES.tenant.shipmentReleaseEdit(slug, shipmentId, release.id)}
                          >
                            Edit
                          </Link>
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      <AlertDialog open={forceEditPrompted} onOpenChange={setForceEditPrompted}>
        <AlertDialogContent
          onCloseAutoFocus={(event) => {
            // After "Continue", start edit mode at its first control. On Cancel/Escape the
            // button is not rendered and the dialog returns focus to "Edit items".
            if (!addButtonRef.current) return;
            event.preventDefault();
            addButtonRef.current.focus();
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>Edit shipment items?</AlertDialogTitle>
            <AlertDialogDescription>
              This bypasses release tracking. Use it only when correcting data entry mistakes.
              Released is an authoritative aggregate and can intentionally differ from release event
              history. Current values are checked again when you save.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleStartEditing}>Continue</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={canDelete && deleteOpen}
        onOpenChange={(open) => {
          if (!deleting) setDeleteOpen(open);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete shipment?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-1.5">
                <p>
                  Are you sure you want to delete this shipment? This will permanently delete the
                  shipment and all information associated with it. This action cannot be undone.
                </p>
                <div className="bg-muted text-muted-foreground rounded-md p-3 text-sm">
                  <div className="text-foreground font-medium">
                    {data.shipment.supplierCode} shipment #{data.shipment.id}
                  </div>
                  <div>
                    Shipped {formatDateOnlyForDisplay(data.shipment.shipmentDate)} - Arrived{" "}
                    {formatDateOnlyForDisplay(data.shipment.arrivalDate)}
                  </div>
                </div>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" disabled={deleting} onClick={confirmDelete}>
              <Trash2 aria-hidden="true" className="size-4" />
              {deleting ? "Deleting..." : "Delete shipment"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <SpeciesPickerDialog
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        species={species}
        excludeIds={draftItems.map((item) => item.butterflySpeciesId)}
        onConfirm={handlePickerConfirm}
      />
    </div>
  );
}

function SummaryCard({ label, value }: { label: string; value: number | string }) {
  return (
    <Card className="gap-1 py-3">
      <CardHeader className="px-3">
        <CardDescription className="text-xs">{label}</CardDescription>
      </CardHeader>
      <CardContent className="px-3">
        <div className="text-base font-semibold">{value}</div>
      </CardContent>
    </Card>
  );
}
