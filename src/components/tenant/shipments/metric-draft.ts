import { POSTGRES_INTEGER_MAX, parseNonNegativeQuantityInput } from "@/lib/quantity";

import { computeItemEditReserve, type ShipmentItemRow } from "./types";

export type LossField =
  | "emergedInTransit"
  | "damagedInTransit"
  | "diseasedInTransit"
  | "parasite"
  | "nonEmergence"
  | "poorEmergence";

export type MetricKey = "numberReceived" | LossField;

/**
 * Loss columns that must satisfy
 * `sum(losses) + (goodEmergence ?? 0) ≤ numberReceived` server-side.
 * Good Emergence is the authoritative shipment-accounting reserve; event
 * history may intentionally differ and is not a second metric-edit floor.
 */
export const LOSS_FIELDS: LossField[] = [
  "emergedInTransit",
  "damagedInTransit",
  "diseasedInTransit",
  "parasite",
  "nonEmergence",
  "poorEmergence",
];

export const METRIC_KEYS: MetricKey[] = ["numberReceived", ...LOSS_FIELDS];

export type MetricDraft = {
  raw: string;
  minimum: number;
  /** Absent for `numberReceived`, which has no upper bound beyond `int4`. */
  maximum?: number;
  /** `null` when the raw text is not a usable quantity. */
  value: number | null;
  error?: string;
};

/**
 * Per-column maximum in edit mode. Individual loss columns cannot push the
 * total losses past `numberReceived - reserved`; `numberReceived` itself has
 * no ceiling.
 */
export function metricMaximumFor(item: ShipmentItemRow, field: MetricKey): number | undefined {
  if (field === "numberReceived") return undefined;

  const otherLosses = LOSS_FIELDS.filter((k) => k !== field).reduce((acc, k) => acc + item[k], 0);
  return Math.max(0, item.numberReceived - computeItemEditReserve(item) - otherLosses);
}

/** `numberReceived` cannot drop below aggregate Released plus `sum(losses)`. */
export function metricMinimumFor(item: ShipmentItemRow, field: MetricKey): number {
  if (field !== "numberReceived") return 0;
  const totalLosses = LOSS_FIELDS.reduce((acc, k) => acc + item[k], 0);
  return computeItemEditReserve(item) + totalLosses;
}

export function metricDraftKey(itemId: number, field: MetricKey): string {
  return `${itemId}:${field}`;
}

/**
 * Derive one metric box's state from the raw text the user typed plus the
 * item's committed numbers. Mirrors `deriveManualReleasedDraft`: the raw text
 * is never rewritten, and an unusable value reports an error instead of being
 * clamped to the bound.
 */
export function deriveMetricDraft(
  item: ShipmentItemRow,
  field: MetricKey,
  rawInput?: string,
): MetricDraft {
  const raw = rawInput ?? String(item[field]);
  const minimum = metricMinimumFor(item, field);
  const maximum = metricMaximumFor(item, field);
  const parsed = parseNonNegativeQuantityInput(raw, maximum ?? POSTGRES_INTEGER_MAX, minimum);

  if (!parsed.ok) {
    return { raw, minimum, maximum, value: null, error: parsed.error };
  }

  return { raw, minimum, maximum, value: parsed.value };
}

/**
 * Commit every raw entry for this item that currently parses.
 *
 * A column's bound is derived from its siblings, so editing one field can make
 * a previously refused entry on another field valid with no change event of
 * its own. The committed numbers are what the save payload, the totals and
 * every bound read, so they must not lag behind what the boxes show.
 *
 * Passes repeat until nothing else parses: each column can only ever settle on
 * its own raw value, so this commits at most once per column and terminates.
 * Returns the same object when nothing changed, so callers can skip a render.
 */
export function commitParsedMetrics(
  item: ShipmentItemRow,
  metricInputs: Readonly<Record<string, string>>,
): ShipmentItemRow {
  let committed = item;

  for (let progressed = true; progressed; ) {
    progressed = false;
    for (const field of METRIC_KEYS) {
      const raw = metricInputs[metricDraftKey(committed.id, field)];
      if (raw === undefined) continue;

      const draft = deriveMetricDraft(committed, field, raw);
      if (draft.value === null || draft.value === committed[field]) continue;

      committed = { ...committed, [field]: draft.value };
      progressed = true;
    }
  }

  return committed;
}

export function deriveMetricDrafts(
  items: readonly ShipmentItemRow[],
  metricInputs: Readonly<Record<string, string>>,
): Record<string, MetricDraft> {
  const drafts: Record<string, MetricDraft> = {};

  for (const item of items) {
    for (const field of METRIC_KEYS) {
      const key = metricDraftKey(item.id, field);
      drafts[key] = deriveMetricDraft(item, field, metricInputs[key]);
    }
  }

  return drafts;
}
