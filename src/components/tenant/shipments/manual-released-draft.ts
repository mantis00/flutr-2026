import { parseNonNegativeQuantityInput } from "@/lib/quantity";

import { computeItemMaximumReleased, type ShipmentItemRow } from "./types";

export type ManualReleasedDraft = {
  raw: string;
  maximum: number;
  value: number | null;
  error?: string;
  changed: boolean;
  remaining: number | null;
};

export type ExpectedShipmentItemSnapshot = {
  number_received: number;
  emerged_in_transit: number;
  damaged_in_transit: number;
  diseased_in_transit: number;
  parasite: number;
  non_emergence: number;
  poor_emergence: number;
  good_emergence: number | null;
};

/**
 * Derive every dependent manual-Released value from one source: the raw
 * Released input plus the current Received/loss draft. Persisted historical
 * rows with unknown Released remain intentionally non-editable.
 */
export function deriveManualReleasedDraft(
  item: ShipmentItemRow,
  rawInput?: string,
): ManualReleasedDraft | null {
  if (item.id <= 0 || item.goodEmergence === null) return null;

  const raw = rawInput ?? String(item.goodEmergence);
  const maximum = Math.max(0, computeItemMaximumReleased(item));
  const parsed = parseNonNegativeQuantityInput(raw, maximum);

  if (!parsed.ok) {
    return {
      raw,
      maximum,
      value: null,
      error: parsed.error,
      changed: false,
      remaining: null,
    };
  }

  return {
    raw,
    maximum,
    value: parsed.value,
    changed: parsed.value !== item.goodEmergence,
    remaining: Math.max(0, maximum - parsed.value),
  };
}

export function deriveManualReleasedDrafts(
  items: readonly ShipmentItemRow[],
  releasedInputs: Readonly<Record<number, string>>,
): Record<number, ManualReleasedDraft> {
  const drafts: Record<number, ManualReleasedDraft> = {};

  for (const item of items) {
    const draft = deriveManualReleasedDraft(item, releasedInputs[item.id]);
    if (draft) drafts[item.id] = draft;
  }

  return drafts;
}

export function buildExpectedShipmentItemSnapshot(
  item: ShipmentItemRow,
): ExpectedShipmentItemSnapshot {
  return {
    number_received: item.numberReceived,
    emerged_in_transit: item.emergedInTransit,
    damaged_in_transit: item.damagedInTransit,
    diseased_in_transit: item.diseasedInTransit,
    parasite: item.parasite,
    non_emergence: item.nonEmergence,
    poor_emergence: item.poorEmergence,
    good_emergence: item.goodEmergence,
  };
}

export function buildShipmentItemDeletion(item: ShipmentItemRow) {
  return {
    id: item.id,
    expected_item: buildExpectedShipmentItemSnapshot(item),
  };
}
