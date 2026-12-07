import type { ShipmentItemRow } from "@/components/tenant/shipments/types";
import { POSTGRES_INTEGER_MAX } from "@/lib/quantity";

export type ReleaseEditLossField =
  | "damagedInTransit"
  | "diseasedInTransit"
  | "parasite"
  | "nonEmergence"
  | "poorEmergence";

export type ReleaseEditLossValues = Record<ReleaseEditLossField, number>;

export interface ReleaseEditBounds {
  min: number;
  max: number;
  isFeasible: boolean;
}

export const ZERO_RELEASE_EDIT_LOSSES: ReleaseEditLossValues = {
  damagedInTransit: 0,
  diseasedInTransit: 0,
  parasite: 0,
  nonEmergence: 0,
  poorEmergence: 0,
};

export function sumReleaseEditLosses(values: ReleaseEditLossValues): number {
  return (
    values.damagedInTransit +
    values.diseasedInTransit +
    values.parasite +
    values.nonEmergence +
    values.poorEmergence
  );
}

/**
 * Aggregate Released that belongs outside the event being edited. This must
 * remain signed: a manual aggregate adjustment can legitimately make the
 * event's existing quantity larger than the stored aggregate.
 */
export function computeSignedReleaseBaseline(
  goodEmergence: number,
  originalRelease: number,
): number {
  return goodEmergence - originalRelease;
}

function computeShipmentLossesOutsideEvent(
  item: ShipmentItemRow,
  originalLosses: ReleaseEditLossValues,
): number {
  const currentShipmentLossTotal =
    item.emergedInTransit +
    item.damagedInTransit +
    item.diseasedInTransit +
    item.parasite +
    item.nonEmergence +
    item.poorEmergence;

  return Math.max(0, currentShipmentLossTotal - sumReleaseEditLosses(originalLosses));
}

/**
 * Event history is supplementary and may diverge from the shipment
 * aggregate, so numeric event quantities use the database integer range.
 * Any aggregate under/overflow is previewed and explicitly confirmed.
 *
 * A `null` aggregate Released pins the control at its original quantity:
 * the event's release quantity cannot be changed while the aggregate
 * remains unknown, but the range stays feasible so loss-only corrections
 * are not blocked.
 */
export function computeReleaseEditBounds(params: {
  item: ShipmentItemRow;
  desiredLosses: ReleaseEditLossValues;
  originalLosses: ReleaseEditLossValues;
  originalRelease: number;
}): ReleaseEditBounds {
  const { item, originalRelease } = params;

  if (item.goodEmergence === null) {
    return { min: originalRelease, max: originalRelease, isFeasible: true };
  }

  return { min: 0, max: POSTGRES_INTEGER_MAX, isFeasible: true };
}

/**
 * Per-loss-field maximum while replacing one event. Loss totals themselves
 * may not exceed Received; Released is clamped separately after replacement.
 */
export function computeReleaseEditLossFieldCap(params: {
  item: ShipmentItemRow;
  field: ReleaseEditLossField;
  desiredRelease: number;
  desiredLosses: ReleaseEditLossValues;
  originalLosses: ReleaseEditLossValues;
  originalRelease: number;
}): number {
  const { item, field, desiredLosses, originalLosses } = params;
  const shipmentLossesOutsideEvent = computeShipmentLossesOutsideEvent(item, originalLosses);
  const desiredLossesExcludingField = sumReleaseEditLosses(desiredLosses) - desiredLosses[field];
  const max = item.numberReceived - shipmentLossesOutsideEvent - desiredLossesExcludingField;

  return Math.max(0, max);
}
