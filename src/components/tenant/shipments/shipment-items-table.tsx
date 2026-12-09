"use client";

import { useId, useMemo, useState } from "react";
import Image from "next/image";
import { Bug, CheckCircle2, Minus, Plus, Trash2 } from "lucide-react";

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
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
  SpeciesSearchToolbar,
  type SpeciesFilters,
} from "@/components/shared/species-search-toolbar";
import { useSpeciesSearch, type SpeciesItem } from "@/hooks/use-species-search";
import { cn } from "@/lib/utils";

import { POSTGRES_INTEGER_MAX } from "@/lib/quantity";
import {
  computeItemMaximumReleased,
  computeItemRemaining,
  formatReleasedQuantity,
  isShipmentItemRemovalBlocked,
  SHIPMENT_ITEM_REMOVAL_BLOCKED_REASON,
  type ShipmentItemRow,
} from "./types";
import type { ManualReleasedDraft } from "./manual-released-draft";
import {
  deriveMetricDraft,
  metricDraftKey,
  type MetricDraft,
  type MetricKey,
} from "./metric-draft";

interface MetricColumn {
  key: MetricKey;
  label: string;
  short: string;
}

const METRIC_COLUMNS: MetricColumn[] = [
  { key: "numberReceived", label: "Number received", short: "Received" },
  { key: "emergedInTransit", label: "Emerged in transit", short: "Emerged" },
  { key: "damagedInTransit", label: "Damaged in transit", short: "Damaged" },
  { key: "diseasedInTransit", label: "Diseased in transit", short: "Diseased" },
  { key: "parasite", label: "Parasite", short: "Parasite" },
  { key: "nonEmergence", label: "Non-emergence", short: "Non-emerg" },
  { key: "poorEmergence", label: "Poor emergence", short: "Poor-emerg" },
];

interface ShipmentItemsTableProps {
  items: ShipmentItemRow[];
  /** When true, every metric is editable inline with steppers + a numeric input. */
  editing: boolean;
  /**
   * Called when editing mode is on and the user changes a metric. Receives the
   * raw text, which the parent parses — this table never rewrites it.
   */
  onMetricChange?: (itemId: number, field: MetricKey, raw: string) => void;
  /** Keyed by `metricDraftKey(itemId, field)`. */
  metricDrafts?: Record<string, MetricDraft>;
  releasedInputs?: Record<number, string>;
  releasedErrors?: Record<number, string | undefined>;
  releasedDrafts?: Record<number, ManualReleasedDraft>;
  onReleasedChange?: (itemId: number, value: string) => void;
  /** Called when editing mode is on and the user wants to remove an item. */
  onRemoveItem?: (itemId: number) => void;
}

type ItemSpeciesItem = SpeciesItem & ShipmentItemRow;

/**
 * The items table for the Individual Shipment page. Always wrapped in
 * `SpeciesSearchToolbar` per the outline. Each row shows both common and
 * scientific names plus an image. In view mode metrics are read-only; in
 * editing mode every column gets +/− steppers and a numeric input.
 */
export function ShipmentItemsTable({
  items,
  editing,
  onMetricChange,
  metricDrafts = {},
  releasedInputs = {},
  releasedErrors = {},
  releasedDrafts = {},
  onReleasedChange,
  onRemoveItem,
}: ShipmentItemsTableProps) {
  const adapted = useMemo<ItemSpeciesItem[]>(
    () =>
      items.map((item) => ({
        ...item,
        scientific_name: item.scientificName,
        common_name: item.commonName,
        // The shipment items query doesn't expose `family`, so default to "—"
        // which renders harmlessly in the toolbar's family filter.
        family: "—",
      })),
    [items],
  );

  const search = useSpeciesSearch<ItemSpeciesItem>({ items: adapted, pageSize: items.length || 1 });

  const [pendingDelete, setPendingDelete] = useState<ShipmentItemRow | null>(null);
  // Which blocked Remove control is showing its reason (hover, focus, or tap).
  const [blockedReasonOpenId, setBlockedReasonOpenId] = useState<number | null>(null);
  const removalReasonIdPrefix = useId();

  return (
    <TooltipProvider>
      <div className="space-y-4">
        <SpeciesSearchToolbar
          query={search.query}
          sortField={search.sortField}
          sortDirection={search.sortDirection}
          filters={{ families: search.activeFamilies }}
          families={search.families}
          onQueryChange={search.setQuery}
          onSortChange={search.setSort}
          onFiltersChange={(filters: SpeciesFilters) => search.setActiveFamilies(filters.families)}
          onReset={search.resetAll}
        />

        {/* One wrapping card per species (mirrors the add-shipment form). */}
        <div>
          {search.results.length === 0 ? (
            <p className="text-muted-foreground py-6 text-center text-sm">
              No species in this shipment.
            </p>
          ) : (
            <ul className="grid gap-4">
              {search.results.map((item) => {
                const releasedDraft = editing ? releasedDrafts[item.id] : undefined;
                const remaining = releasedDraft
                  ? releasedDraft.remaining
                  : computeItemRemaining(item);
                const releasedDisplay = releasedDraft
                  ? releasedDraft.value === null
                    ? "Invalid"
                    : String(releasedDraft.value)
                  : formatReleasedQuantity(item.goodEmergence);
                return (
                  <li
                    key={item.id}
                    className="bg-card @container flex flex-col gap-4 rounded-lg border p-4"
                  >
                    {/*
                    Header grid driven by the card's own width (container query),
                    not the viewport, since the sidebar changes how much room a
                    card gets. Narrow: image / name / remove on row one, stats on
                    row two. Wide (@lg): everything on a single row.
                  */}
                    <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-3 @lg:grid-cols-[auto_minmax(0,1fr)_auto_auto]">
                      <div className="bg-muted relative size-16 shrink-0 overflow-hidden rounded">
                        {item.images[0] ? (
                          <Image
                            src={item.images[0].thumb}
                            alt=""
                            width={128}
                            height={128}
                            unoptimized
                            className="size-full object-cover"
                          />
                        ) : (
                          <Bug className="text-muted-foreground absolute inset-0 m-auto size-7" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="truncate text-base font-medium">{item.commonName}</div>
                        <div className="text-muted-foreground truncate text-sm italic">
                          {item.scientificName}
                        </div>
                      </div>
                      <dl className="order-last col-span-3 flex gap-2 @lg:order-none @lg:col-span-1">
                        <div className="bg-muted min-w-16 rounded-md px-3 py-1.5 text-center">
                          <dt className="text-muted-foreground text-xs font-medium">Released</dt>
                          <dd className="text-lg leading-tight font-semibold">{releasedDisplay}</dd>
                        </div>
                        <div
                          className={cn(
                            "min-w-16 rounded-md px-3 py-1.5 text-center",
                            remaining === 0
                              ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"
                              : "bg-muted",
                          )}
                        >
                          <dt
                            className={cn(
                              "text-xs font-medium",
                              remaining !== 0 && "text-muted-foreground",
                            )}
                          >
                            Remaining
                          </dt>
                          <dd className="text-lg leading-tight font-semibold">
                            {remaining === null ? (
                              "—"
                            ) : remaining === 0 ? (
                              <span className="inline-flex items-center gap-1">
                                <CheckCircle2 className="size-4" aria-hidden="true" />
                                <span>0</span>
                                <span className="sr-only"> (none remaining)</span>
                              </span>
                            ) : (
                              remaining
                            )}
                          </dd>
                        </div>
                      </dl>
                      {editing &&
                        (isShipmentItemRemovalBlocked(item) ? (
                          // Blocked, but still focusable (aria-disabled, not
                          // `disabled`): a disabled button gets no hover or
                          // focus, so its reason could never be shown. The
                          // reason is always the accessible description, and
                          // shows as a tooltip on hover, keyboard focus, or tap.
                          <>
                            <Tooltip
                              open={blockedReasonOpenId === item.id}
                              onOpenChange={(open) => setBlockedReasonOpenId(open ? item.id : null)}
                            >
                              <TooltipTrigger asChild>
                                <Button
                                  type="button"
                                  size="icon"
                                  variant="ghost"
                                  aria-label={`Remove ${item.commonName}`}
                                  aria-disabled="true"
                                  aria-describedby={`${removalReasonIdPrefix}-${item.id}`}
                                  className="cursor-not-allowed opacity-50 hover:bg-transparent"
                                  onClick={(event) => {
                                    // Never opens the remove dialog. preventDefault
                                    // keeps Radix from closing the tooltip on click,
                                    // so a tap shows the reason on touch screens.
                                    event.preventDefault();
                                    setBlockedReasonOpenId(item.id);
                                  }}
                                >
                                  <Trash2 className="size-4" />
                                </Button>
                              </TooltipTrigger>
                              <TooltipContent>
                                {SHIPMENT_ITEM_REMOVAL_BLOCKED_REASON}
                              </TooltipContent>
                            </Tooltip>
                            <span id={`${removalReasonIdPrefix}-${item.id}`} className="sr-only">
                              {SHIPMENT_ITEM_REMOVAL_BLOCKED_REASON}
                            </span>
                          </>
                        ) : (
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            aria-label={`Remove ${item.commonName}`}
                            onClick={() => setPendingDelete(item)}
                          >
                            <Trash2 className="size-4" />
                          </Button>
                        ))}
                    </div>

                    {editing ? (
                      <div className="grid grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] gap-3">
                        <div className="space-y-1">
                          <div className="text-xs font-medium">Released</div>
                          {item.id > 0 && item.goodEmergence !== null ? (
                            <QuantityStepper
                              value={
                                releasedDraft?.raw ??
                                releasedInputs[item.id] ??
                                String(item.goodEmergence)
                              }
                              max={
                                releasedDraft?.maximum ??
                                Math.max(0, computeItemMaximumReleased(item))
                              }
                              error={releasedErrors[item.id]}
                              ariaLabel={`Released for ${item.commonName}`}
                              onChange={(next) => onReleasedChange?.(item.id, next)}
                            />
                          ) : (
                            <div className="text-muted-foreground h-7 text-sm leading-7">
                              {formatReleasedQuantity(item.goodEmergence)}
                            </div>
                          )}
                        </div>
                        {METRIC_COLUMNS.map((col) => {
                          const draft =
                            metricDrafts[metricDraftKey(item.id, col.key)] ??
                            deriveMetricDraft(item, col.key);
                          return (
                            <div key={col.key} className="space-y-1">
                              <div className="text-xs font-medium">{col.short}</div>
                              <QuantityStepper
                                value={draft.raw}
                                min={draft.minimum}
                                max={draft.maximum}
                                error={draft.error}
                                ariaLabel={`${col.label} for ${item.commonName}`}
                                onChange={(next) => onMetricChange?.(item.id, col.key, next)}
                              />
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <dl className="grid grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] gap-3">
                        {METRIC_COLUMNS.map((col) => (
                          <div key={col.key} className="space-y-1">
                            <dt className="text-xs font-medium">
                              <span aria-hidden="true">{col.short}</span>
                              <span className="sr-only">{col.label}</span>
                            </dt>
                            <dd className="text-sm">{item[col.key]}</dd>
                          </div>
                        ))}
                      </dl>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <AlertDialog
          open={pendingDelete !== null}
          onOpenChange={(open) => {
            if (!open) setPendingDelete(null);
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Remove this species from the shipment?</AlertDialogTitle>
              <AlertDialogDescription>
                {pendingDelete
                  ? `${pendingDelete.commonName} (${pendingDelete.scientificName}) will be removed when you save changes. Items referenced by a release or release-associated loss cannot be removed.`
                  : null}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                onClick={() => {
                  if (pendingDelete) onRemoveItem?.(pendingDelete.id);
                  setPendingDelete(null);
                }}
              >
                Remove
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </TooltipProvider>
  );
}

interface QuantityStepperProps {
  /** The raw text the user typed; never rewritten by this component. */
  value: string;
  ariaLabel: string;
  onChange: (value: string) => void;
  min?: number;
  /** Omit for a field with no ceiling beyond the column's own `int4` bound. */
  max?: number;
  error?: string;
}

/**
 * One quantity box with +/− steppers, shared by Released and every
 * Received/loss metric.
 *
 * It deliberately does not clamp: an out-of-range or unparseable entry stays
 * on screen and is reported through `error`, so the user sees what they typed
 * and why it was refused instead of having it silently replaced. The steppers
 * stop at the bounds, and are unavailable while the text is unusable, since
 * there is no number to step from.
 */
function QuantityStepper({
  value,
  ariaLabel,
  onChange,
  min = 0,
  max,
  error,
}: QuantityStepperProps) {
  // Stable ids for the visually-hidden constraint hint and the error text so
  // screen readers get both via aria-describedby. useId() is hydration-safe.
  const hintId = useId();
  const errorId = useId();

  const parsed = /^\d+$/.test(value) ? Number(value) : null;
  const hint = typeof max === "number" ? `Allowed range ${min} to ${max}.` : `Minimum ${min}.`;

  return (
    <div>
      <div className="inline-flex items-center gap-1">
        <Button
          type="button"
          size="icon"
          variant="outline"
          className="size-7"
          aria-label={`Increase ${ariaLabel}`}
          disabled={parsed === null || parsed >= (max ?? POSTGRES_INTEGER_MAX)}
          onClick={() => onChange(String((parsed ?? 0) + 1))}
        >
          <Plus className="size-3" />
        </Button>
        <Input
          type="number"
          inputMode="numeric"
          min={min}
          max={max}
          step={1}
          value={value}
          aria-label={ariaLabel}
          aria-invalid={!!error}
          aria-describedby={`${hintId}${error ? ` ${errorId}` : ""}`}
          className="h-7 w-14 px-1 text-center text-sm"
          onChange={(event) => onChange(event.target.value)}
        />
        <span id={hintId} className="sr-only">
          {hint}
        </span>
        <Button
          type="button"
          size="icon"
          variant="outline"
          className="size-7"
          aria-label={`Decrease ${ariaLabel}`}
          disabled={parsed === null || parsed <= min}
          onClick={() => onChange(String((parsed ?? 0) - 1))}
        >
          <Minus className="size-3" />
        </Button>
      </div>
      {error && (
        <p id={errorId} className="text-destructive mt-1 text-xs">
          {error}
        </p>
      )}
    </div>
  );
}
