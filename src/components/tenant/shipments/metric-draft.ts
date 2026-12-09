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
