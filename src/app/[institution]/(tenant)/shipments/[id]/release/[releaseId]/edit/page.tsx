"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { notFound, useParams, useRouter } from "next/navigation";
import { ArrowLeft, Trash2 } from "lucide-react";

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
import { formatDateOnlyForDisplay } from "@/lib/date-only";
import { ROUTES } from "@/lib/routes";
import {
  buildReleaseClampConfirmation,
  computeReleaseAggregateAdjustment,
  ZERO_RELEASE_LOSSES,
  type ReleaseAggregateAdjustment,
  type ReleaseClampConfirmation,
  type ReleaseLossSnapshot,
} from "@/lib/release-accounting";

import {
  ReleaseEditComposer,
  type ReleaseEditLossesByItem,
  type ReleaseEditLossField,
  type ReleaseEditLossValues,
  type ReleaseEditQuantities,
} from "@/components/tenant/releases/release-edit-composer";
import {
  computeReleaseEditBounds,
  ZERO_RELEASE_EDIT_LOSSES,
} from "@/components/tenant/releases/release-edit-capacity";
import {
  buildConflictRecoveryMessage,
  buildMissingResourceMessage,
  type ConflictRecoveryContext,
} from "@/components/tenant/shipments/conflict-recovery-message";
import type {
  ReleaseEventDetail,
  ShipmentDetailResponse,
} from "@/components/tenant/shipments/types";

export default function EditReleasePage() {
  const params = useParams<{ institution: string; id: string; releaseId: string }>();
  const router = useRouter();
  const slug = params?.institution ?? "";
  const shipmentId = Number(params?.id);
  const releaseId = Number(params?.releaseId);

  const [release, setRelease] = useState<ReleaseEventDetail | null>(null);
  const [shipment, setShipment] = useState<ShipmentDetailResponse | null>(null);
  const [releaseValues, setReleaseValues] = useState<ReleaseEditQuantities>({});
  const [originalReleaseValues, setOriginalReleaseValues] = useState<ReleaseEditQuantities>({});
  const [lossValues, setLossValues] = useState<ReleaseEditLossesByItem>({});
  const [originalLossValues, setOriginalLossValues] = useState<ReleaseEditLossesByItem>({});
  const [status, setStatus] = useState<"idle" | "loading" | "error">("loading");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [pendingClamp, setPendingClamp] = useState<ReleaseAggregateAdjustment[] | null>(null);
  const [pendingRecovery, setPendingRecovery] = useState<ConflictRecoveryContext | null>(null);

  const tenantHeaders = useMemo(() => ({ "x-tenant-slug": slug }), [slug]);
  const detailHref = ROUTES.tenant.shipmentById(slug, shipmentId);
  const errorMessageId = "release-edit-error-message";

  const handleGoBack = () => router.back();

  const loadRelease = useCallback(
    async (signal?: AbortSignal, recovery?: ConflictRecoveryContext) => {
      setStatus("loading");
      if (!recovery) {
        setPendingRecovery(null);
        setErrorMessage(null);
      }

      // `missing`: the release (or its shipment) no longer exists, so a retry
      // cannot succeed and none is offered. Otherwise a failed recovery reload
      // keeps its context for an explicit retry; nothing retries the mutation.
      const fail = (message: string, missing = false) => {
        setStatus("error");
        if (recovery && missing) {
          setPendingRecovery(null);
          setErrorMessage(
            buildMissingResourceMessage({ entity: "release", action: recovery.action }),
          );
        } else if (recovery) {
          setPendingRecovery(recovery);
          setErrorMessage(
            buildConflictRecoveryMessage({
              entity: "release",
              ...recovery,
              outcome: "reload-failed",
            }),
          );
        } else {
          setErrorMessage(message);
        }
      };

      try {
        const releaseRes = await fetch(`/api/tenant/releases/${releaseId}`, {
          headers: tenantHeaders,
          signal,
        });
        const releaseJson = await releaseRes.json().catch(() => null);
        if (signal?.aborted) return;
        if (!releaseRes.ok) {
          fail(releaseJson?.error?.message ?? "Failed to load release.", releaseRes.status === 404);
          return;
        }

        // Defensive: the release_event must belong to the shipment in the URL.
        // The API already enforces tenant scoping, but mismatched ids would be
        // a bug worth surfacing rather than silently editing the wrong row.
        if (releaseJson.event.shipmentId !== shipmentId) {
          fail("This release does not belong to that shipment.");
          return;
        }

        const shRes = await fetch(`/api/tenant/shipments/${shipmentId}`, {
          headers: tenantHeaders,
          signal,
        });
        const shJson = await shRes.json().catch(() => null);
        if (signal?.aborted) return;
        if (!shRes.ok) {
          fail(shJson?.error?.message ?? "Failed to load shipment.", shRes.status === 404);
          return;
        }

        setRelease(releaseJson);
        setShipment(shJson);

        const initialReleaseValues: ReleaseEditQuantities = {};
        for (const item of releaseJson.items as ReleaseEventDetail["items"]) {
          initialReleaseValues[item.shipmentItemId] = item.quantity;
        }

        const initialLossValues: ReleaseEditLossesByItem = {};
        for (const row of releaseJson.losses as ReleaseEventDetail["losses"]) {
          initialLossValues[row.shipmentItemId] = {
            damagedInTransit: row.damagedInTransit,
            diseasedInTransit: row.diseasedInTransit,
            parasite: row.parasite,
            nonEmergence: row.nonEmergence,
            poorEmergence: row.poorEmergence,
          };
        }

        setReleaseValues(initialReleaseValues);
        setOriginalReleaseValues(initialReleaseValues);
        setLossValues(initialLossValues);
        setOriginalLossValues(initialLossValues);
        setPendingClamp(null);
        setDeleteOpen(false);
        setStatus("idle");
        if (recovery) {
          setPendingRecovery(null);
          setErrorMessage(
            buildConflictRecoveryMessage({ entity: "release", ...recovery, outcome: "recovered" }),
          );
        }
      } catch (err) {
        if (signal?.aborted) return;
        if (err instanceof DOMException && err.name === "AbortError") return;
        fail("Failed to load release.");
      }
    },
    [releaseId, shipmentId, tenantHeaders],
  );

  useEffect(() => {
    const ac = new AbortController();
    void loadRelease(ac.signal);
    return () => ac.abort();
  }, [loadRelease]);

  const handleReleaseChange = useCallback((itemId: number, quantity: number) => {
    setReleaseValues((current) => ({ ...current, [itemId]: quantity }));
  }, []);

  const handleLossChange = useCallback(
    (itemId: number, field: ReleaseEditLossField, quantity: number) => {
      setLossValues((current) => {
        const currentItem: ReleaseEditLossValues = current[itemId] ?? {
          damagedInTransit: 0,
          diseasedInTransit: 0,
          parasite: 0,
          nonEmergence: 0,
          poorEmergence: 0,
        };
        return {
          ...current,
          [itemId]: {
            ...currentItem,
            [field]: quantity,
          },
        };
      });
    },
    [],
  );

  const trackedItemIds = useMemo(() => {
    if (!release) return [];
    const ids = new Set<number>();
    for (const item of release.items) ids.add(item.shipmentItemId);
    for (const row of release.losses) ids.add(row.shipmentItemId);
    return Array.from(ids);
  }, [release]);

  const trackedItems = useMemo(() => {
    if (!shipment || trackedItemIds.length === 0) return [];
    const idSet = new Set(trackedItemIds);
    return shipment.items.filter((item) => idSet.has(item.id));
  }, [shipment, trackedItemIds]);

  const hasInfeasibleReleaseEditRange = useMemo(
    () =>
      trackedItems.some((item) => {
        const bounds = computeReleaseEditBounds({
          item,
          desiredLosses: lossValues[item.id] ?? ZERO_RELEASE_EDIT_LOSSES,
          originalLosses: originalLossValues[item.id] ?? ZERO_RELEASE_EDIT_LOSSES,
          originalRelease: originalReleaseValues[item.id] ?? 0,
        });
        return !bounds.isFeasible;
      }),
    [lossValues, originalLossValues, originalReleaseValues, trackedItems],
  );

  const totalReleased = useMemo(
    () => Object.values(releaseValues).reduce((acc, value) => acc + (value || 0), 0),
    [releaseValues],
  );

  const totalLosses = useMemo(
    () =>
      Object.values(lossValues).reduce(
        (acc, row) =>
          acc +
          row.damagedInTransit +
          row.diseasedInTransit +
          row.parasite +
          row.nonEmergence +
          row.poorEmergence,
        0,
      ),
    [lossValues],
  );

  const expectedItems = useMemo(
    () =>
      (release?.items ?? []).map((item) => ({
        shipment_item_id: item.shipmentItemId,
        quantity: item.quantity,
      })),
    [release],
  );

  const expectedLosses = useMemo(
    () =>
      (release?.losses ?? []).map((row) => ({
        shipment_item_id: row.shipmentItemId,
        damaged_in_transit: row.damagedInTransit,
        diseased_in_transit: row.diseasedInTransit,
        parasite: row.parasite,
        non_emergence: row.nonEmergence,
        poor_emergence: row.poorEmergence,
      })),
    [release],
  );

  const computeAdjustments = useCallback(
    (deletingRelease: boolean) => {
      const adjustments: ReleaseAggregateAdjustment[] = [];
      for (const item of trackedItems) {
        if (item.goodEmergence === null) continue;
        const originalLoss = originalLossValues[item.id] ?? ZERO_RELEASE_EDIT_LOSSES;
        const desiredLoss = deletingRelease
          ? ZERO_RELEASE_EDIT_LOSSES
          : (lossValues[item.id] ?? ZERO_RELEASE_EDIT_LOSSES);
        const toLossSnapshot = (row: ReleaseEditLossValues): ReleaseLossSnapshot => ({
          damaged_in_transit: row.damagedInTransit,
          diseased_in_transit: row.diseasedInTransit,
          parasite: row.parasite,
          non_emergence: row.nonEmergence,
          poor_emergence: row.poorEmergence,
        });
        adjustments.push(
          computeReleaseAggregateAdjustment({
            shipment: {
              shipment_item_id: item.id,
              good_emergence: item.goodEmergence,
              number_received: item.numberReceived,
              emerged_in_transit: item.emergedInTransit,
              damaged_in_transit: item.damagedInTransit,
              diseased_in_transit: item.diseasedInTransit,
              parasite: item.parasite,
              non_emergence: item.nonEmergence,
              poor_emergence: item.poorEmergence,
            },
            previousEventQuantity: originalReleaseValues[item.id] ?? 0,
            requestedEventQuantity: deletingRelease ? 0 : (releaseValues[item.id] ?? 0),
            previousEventLosses: toLossSnapshot(originalLoss),
            requestedEventLosses: deletingRelease
              ? ZERO_RELEASE_LOSSES
              : toLossSnapshot(desiredLoss),
          }),
        );
      }
      return adjustments;
    },
    [lossValues, originalLossValues, originalReleaseValues, releaseValues, trackedItems],
  );

  const confirmationsFor = (adjustments: ReleaseAggregateAdjustment[]) =>
    adjustments
      .filter((adjustment) => adjustment.requires_confirmation)
      .map(buildReleaseClampConfirmation);

  const deleteClampAdjustments = useMemo(
    () => computeAdjustments(true).filter((adjustment) => adjustment.requires_confirmation),
    [computeAdjustments],
  );

  const submitSave = async (clampConfirmations: ReleaseClampConfirmation[]) => {
    const items = trackedItems.map((item) => ({
      shipment_item_id: item.id,
      quantity: releaseValues[item.id] ?? 0,
    }));
    const losses = trackedItems.map((item) => {
      const row = lossValues[item.id] ?? ZERO_RELEASE_EDIT_LOSSES;
      return {
        shipment_item_id: item.id,
        damaged_in_transit: row.damagedInTransit,
        diseased_in_transit: row.diseasedInTransit,
        parasite: row.parasite,
        non_emergence: row.nonEmergence,
        poor_emergence: row.poorEmergence,
      };
    });

    setSaving(true);
    setErrorMessage(null);
    try {
      const response = await fetch(`/api/tenant/releases/${releaseId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", ...tenantHeaders },
        body: JSON.stringify({
          items,
          losses,
          expected_items: expectedItems,
          expected_losses: expectedLosses,
          clamp_confirmations: clampConfirmations,
        }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) {
        const message = result?.error?.message ?? "Unable to update release.";
        // 409: the release or its shipment changed. 404: either may be gone.
        // Reload authoritative values; the reload decides recovered vs. missing.
        if (response.status === 409 || response.status === 404) {
          await loadRelease(undefined, { action: "save", serverMessage: result?.error?.message });
        } else {
          setErrorMessage(message);
        }
        return;
      }
      router.push(detailHref);
    } finally {
      setSaving(false);
    }
  };

  const handleSave = async () => {
    if (!release) return;
    if (trackedItems.length === 0) {
      setErrorMessage("This release has no editable rows.");
      return;
    }
    if (hasInfeasibleReleaseEditRange) {
      setErrorMessage(
        "Shipment Received/loss accounting must be corrected before this release can be saved.",
      );
      return;
    }

    const items = trackedItems.map((item) => ({
      shipment_item_id: item.id,
      quantity: releaseValues[item.id] ?? 0,
    }));

    const losses = trackedItems.map((item) => {
      const row = lossValues[item.id] ?? {
        damagedInTransit: 0,
        diseasedInTransit: 0,
        parasite: 0,
        nonEmergence: 0,
        poorEmergence: 0,
      };
      return {
        shipment_item_id: item.id,
        damaged_in_transit: row.damagedInTransit,
        diseased_in_transit: row.diseasedInTransit,
        parasite: row.parasite,
        non_emergence: row.nonEmergence,
        poor_emergence: row.poorEmergence,
      };
    });

    const nextTotalReleased = items.reduce((sum, row) => sum + row.quantity, 0);
    const nextTotalLosses = losses.reduce(
      (sum, row) =>
        sum +
        row.damaged_in_transit +
        row.diseased_in_transit +
        row.parasite +
        row.non_emergence +
        row.poor_emergence,
      0,
    );

    if (nextTotalReleased === 0 && nextTotalLosses === 0) {
      setErrorMessage(
        "Release must include at least one in-flight or loss quantity. Delete release instead.",
      );
      return;
    }

    const adjustments = computeAdjustments(false);
    const confirmations = confirmationsFor(adjustments);
    if (confirmations.length > 0) {
      setPendingClamp(adjustments);
      return;
    }
    await submitSave([]);
  };

  const submitDeleteRelease = async (clampConfirmations: ReleaseClampConfirmation[]) => {
    setDeleteOpen(false);
    setDeleting(true);
    setErrorMessage(null);
    try {
      const response = await fetch(`/api/tenant/releases/${releaseId}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json", ...tenantHeaders },
        body: JSON.stringify({
          expected_items: expectedItems,
          expected_losses: expectedLosses,
          clamp_confirmations: clampConfirmations,
        }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) {
        if (response.status === 409 || response.status === 404) {
          await loadRelease(undefined, { action: "delete", serverMessage: result?.error?.message });
          return;
        }
        setErrorMessage(result?.error?.message ?? "Unable to delete release.");
        return;
      }

      router.push(detailHref);
    } finally {
      setDeleting(false);
    }
  };

  const handleDeleteRelease = async () => {
    const adjustments = computeAdjustments(true);
    await submitDeleteRelease(confirmationsFor(adjustments));
  };

  // Bad URL ids — bail to the nearest not-found boundary instead of rendering
  // a custom error state.
  if (
    !Number.isFinite(shipmentId) ||
    shipmentId <= 0 ||
    !Number.isFinite(releaseId) ||
    releaseId <= 0
  ) {
    notFound();
  }

  if (status === "loading") {
    return (
      <div className="text-muted-foreground" role="status" aria-live="polite" aria-busy="true">
        Loading release…
      </div>
    );
  }
  if (status === "error" || !release || !shipment) {
    return (
      <div className="flex flex-col gap-4">
        <p className="text-destructive" role="alert">
          {errorMessage ?? "Release not available."}
        </p>
        {pendingRecovery && (
          <Button type="button" onClick={() => void loadRelease(undefined, pendingRecovery)}>
            Retry loading current values
          </Button>
        )}
        <Button variant="outline" onClick={handleGoBack}>
          <ArrowLeft className="size-4" />
          Back
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6 pb-32">
      <div>
        <Button variant="ghost" size="sm" className="-ml-2" onClick={handleGoBack}>
          <ArrowLeft className="size-4" />
          Back
        </Button>
        <h1 className="text-3xl font-semibold">Edit release</h1>
        <p className="text-muted-foreground">
          {shipment.shipment.supplierCode} · Released{" "}
          {formatDateOnlyForDisplay(release.event.releaseDate)} by {release.event.releasedBy}
        </p>
        <div className="mt-3">
          <Button
            variant="destructive"
            size="sm"
            onClick={() => setDeleteOpen(true)}
            disabled={saving || deleting}
          >
            <Trash2 className="size-4" />
            Delete Release
          </Button>
        </div>
      </div>

      {errorMessage && (
        <div id={errorMessageId} className="text-destructive text-sm" role="alert">
          {errorMessage}
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Release quantities</CardTitle>
          <CardDescription>
            Adjust this release&apos;s in-flight and loss-attribution values. Loss fields are
            event-level quantities for this release only.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ReleaseEditComposer
            items={trackedItems}
            releaseValues={releaseValues}
            lossValues={lossValues}
            originalReleaseValues={originalReleaseValues}
            originalLossValues={originalLossValues}
            onReleaseChange={handleReleaseChange}
            onLossChange={handleLossChange}
            errorMessageId={errorMessage ? errorMessageId : undefined}
          />
        </CardContent>
      </Card>

      <div className="bg-background sticky bottom-0 -mx-4 border-t px-4 py-4 sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
        <div className="mx-auto flex w-full max-w-7xl items-center justify-between gap-4">
          <div>
            <div className="text-muted-foreground text-xs uppercase">This release</div>
            <div
              className="text-2xl font-semibold"
              role="status"
              aria-live="polite"
              aria-atomic="true"
            >
              {totalReleased} released · {totalLosses} losses
            </div>
          </div>
          <Button
            size="lg"
            onClick={handleSave}
            disabled={
              saving ||
              deleting ||
              hasInfeasibleReleaseEditRange ||
              (totalReleased === 0 && totalLosses === 0)
            }
          >
            {saving ? "Saving…" : "Save changes"}
          </Button>
        </div>
      </div>

      <AlertDialog
        open={deleteOpen}
        onOpenChange={(open) => {
          if (!deleting) setDeleteOpen(open);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this release?</AlertDialogTitle>
            <AlertDialogDescription>
              This will undo the in-flight quantities and event-attributed loss quantities recorded
              by this release. If shipment totals were edited later, delete can be blocked to
              prevent negative loss totals.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {deleteClampAdjustments.length > 0 && (
            <div className="space-y-3">
              <p className="text-sm">
                Deleting the event is valid, but the shipment&apos;s authoritative Released total
                must stay between zero and Received minus all losses. The event and its in-flight
                records will still be deleted; confirm these exact Released adjustments:
              </p>
              <ul className="max-h-72 space-y-3 overflow-auto text-sm">
                {deleteClampAdjustments.map((adjustment) => {
                  const item = trackedItems.find(
                    (candidate) => candidate.id === adjustment.shipment.shipment_item_id,
                  );
                  const requestedDelta =
                    adjustment.requested_event_quantity - adjustment.previous_event_quantity;
                  return (
                    <li
                      key={adjustment.shipment.shipment_item_id}
                      className="rounded-md border p-3"
                    >
                      <div className="font-medium">{item?.commonName ?? "Shipment item"}</div>
                      <div>
                        Event quantity: {adjustment.previous_event_quantity} →{" "}
                        {adjustment.requested_event_quantity} (requested change{" "}
                        {requestedDelta >= 0 ? "+" : ""}
                        {requestedDelta})
                      </div>
                      <div>
                        Released: {adjustment.shipment.good_emergence} →{" "}
                        {adjustment.resulting_good_emergence} (allowed maximum{" "}
                        {adjustment.maximum_released})
                      </div>
                      <div>
                        Received {adjustment.shipment.number_received}; emerged in transit{" "}
                        {adjustment.shipment.emerged_in_transit}; damaged{" "}
                        {adjustment.shipment.damaged_in_transit}; diseased{" "}
                        {adjustment.shipment.diseased_in_transit}; parasite{" "}
                        {adjustment.shipment.parasite}; non-emergence{" "}
                        {adjustment.shipment.non_emergence}; poor emergence{" "}
                        {adjustment.shipment.poor_emergence}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting || saving}>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleDeleteRelease} disabled={deleting || saving}>
              {deleting ? "Deleting…" : "Delete Release"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={pendingClamp !== null}
        onOpenChange={(open) => {
          if (!open) setPendingClamp(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Confirm Released adjustment</AlertDialogTitle>
            <AlertDialogDescription>
              This event change is valid, but the shipment&apos;s authoritative Released total must
              stay between zero and Received minus all losses. The release event and its in-flight
              quantities will still use the requested values. Confirm each exact adjustment.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <ul className="max-h-72 space-y-3 overflow-auto text-sm">
            {pendingClamp
              ?.filter((adjustment) => adjustment.requires_confirmation)
              .map((adjustment) => {
                const item = trackedItems.find(
                  (candidate) => candidate.id === adjustment.shipment.shipment_item_id,
                );
                const requestedDelta =
                  adjustment.requested_event_quantity - adjustment.previous_event_quantity;
                return (
                  <li key={adjustment.shipment.shipment_item_id} className="rounded-md border p-3">
                    <div className="font-medium">{item?.commonName ?? "Shipment item"}</div>
                    <div>
                      Event quantity: {adjustment.previous_event_quantity} →{" "}
                      {adjustment.requested_event_quantity} (requested change{" "}
                      {requestedDelta >= 0 ? "+" : ""}
                      {requestedDelta})
                    </div>
                    <div>
                      Released: {adjustment.shipment.good_emergence} →{" "}
                      {adjustment.resulting_good_emergence} (allowed maximum{" "}
                      {adjustment.maximum_released})
                    </div>
                    <div>
                      Received {adjustment.shipment.number_received}; emerged in transit{" "}
                      {adjustment.shipment.emerged_in_transit}; damaged{" "}
                      {adjustment.shipment.damaged_in_transit}; diseased{" "}
                      {adjustment.shipment.diseased_in_transit}; parasite{" "}
                      {adjustment.shipment.parasite}; non-emergence{" "}
                      {adjustment.shipment.non_emergence}; poor emergence{" "}
                      {adjustment.shipment.poor_emergence}
                    </div>
                  </li>
                );
              })}
          </ul>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={saving || deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={saving || deleting}
              onClick={() => {
                if (!pendingClamp) return;
                const confirmations = confirmationsFor(pendingClamp);
                setPendingClamp(null);
                void submitSave(confirmations);
              }}
            >
              Confirm adjustment
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
