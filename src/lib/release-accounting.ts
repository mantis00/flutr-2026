export const RELEASE_LOSS_FIELDS = [
  "damaged_in_transit",
  "diseased_in_transit",
  "parasite",
  "non_emergence",
  "poor_emergence",
] as const;

export type ReleaseLossField = (typeof RELEASE_LOSS_FIELDS)[number];
export type ReleaseLossSnapshot = Record<ReleaseLossField, number>;

export interface ShipmentAccountingSnapshot extends ReleaseLossSnapshot {
  shipment_item_id: number;
  good_emergence: number;
  number_received: number;
  emerged_in_transit: number;
}

export interface ReleaseAggregateAdjustment {
  shipment: ShipmentAccountingSnapshot;
  previous_event_quantity: number;
  requested_event_quantity: number;
  maximum_released: number;
  proposed_good_emergence: number;
  resulting_good_emergence: number;
  requires_confirmation: boolean;
  accounting_valid: boolean;
}

export interface ReleaseClampConfirmation extends ShipmentAccountingSnapshot {
  previous_event_quantity: number;
  requested_event_quantity: number;
  maximum_released: number;
  resulting_good_emergence: number;
}

export const ZERO_RELEASE_LOSSES: ReleaseLossSnapshot = {
  damaged_in_transit: 0,
  diseased_in_transit: 0,
  parasite: 0,
  non_emergence: 0,
  poor_emergence: 0,
};

export function sumReleaseLosses(losses: ReleaseLossSnapshot): number {
  return RELEASE_LOSS_FIELDS.reduce((total, field) => total + losses[field], 0);
}

export function computeMaximumReleased(
  shipment: Pick<
    ShipmentAccountingSnapshot,
    | "number_received"
    | "emerged_in_transit"
    | "damaged_in_transit"
    | "diseased_in_transit"
    | "parasite"
    | "non_emergence"
    | "poor_emergence"
  >,
): number {
  return (
    shipment.number_received -
    shipment.emerged_in_transit -
    shipment.damaged_in_transit -
    shipment.diseased_in_transit -
    shipment.parasite -
    shipment.non_emergence -
    shipment.poor_emergence
  );
}

/**
 * Apply an existing release event's requested quantity and event-level loss
 * replacement to the current authoritative shipment aggregate. The event
 * quantity is never clamped here; only Good Emergence is bounded.
 */
export function computeReleaseAggregateAdjustment(params: {
  shipment: ShipmentAccountingSnapshot;
  previousEventQuantity: number;
  requestedEventQuantity: number;
  previousEventLosses?: ReleaseLossSnapshot;
  requestedEventLosses?: ReleaseLossSnapshot;
}): ReleaseAggregateAdjustment {
  const {
    shipment,
    previousEventQuantity,
    requestedEventQuantity,
    previousEventLosses = ZERO_RELEASE_LOSSES,
    requestedEventLosses = previousEventLosses,
  } = params;

  const finalShipment: ShipmentAccountingSnapshot = { ...shipment };
  for (const field of RELEASE_LOSS_FIELDS) {
    finalShipment[field] =
      shipment[field] - previousEventLosses[field] + requestedEventLosses[field];
  }

  const maximumReleased = computeMaximumReleased(finalShipment);
  const proposedGoodEmergence =
    shipment.good_emergence + requestedEventQuantity - previousEventQuantity;
  const accountingValid =
    maximumReleased >= 0 && RELEASE_LOSS_FIELDS.every((field) => finalShipment[field] >= 0);
  const resultingGoodEmergence = accountingValid
    ? Math.min(maximumReleased, Math.max(0, proposedGoodEmergence))
    : 0;

  return {
    shipment,
    previous_event_quantity: previousEventQuantity,
    requested_event_quantity: requestedEventQuantity,
    maximum_released: maximumReleased,
    proposed_good_emergence: proposedGoodEmergence,
    resulting_good_emergence: resultingGoodEmergence,
    requires_confirmation: accountingValid && proposedGoodEmergence !== resultingGoodEmergence,
    accounting_valid: accountingValid,
  };
}

export function buildReleaseClampConfirmation(
  adjustment: ReleaseAggregateAdjustment,
): ReleaseClampConfirmation {
  return {
    ...adjustment.shipment,
    previous_event_quantity: adjustment.previous_event_quantity,
    requested_event_quantity: adjustment.requested_event_quantity,
    maximum_released: adjustment.maximum_released,
    resulting_good_emergence: adjustment.resulting_good_emergence,
  };
}

export function releaseClampConfirmationMatches(
  confirmation: ReleaseClampConfirmation,
  adjustment: ReleaseAggregateAdjustment,
): boolean {
  const expected = buildReleaseClampConfirmation(adjustment);
  return (Object.keys(expected) as Array<keyof ReleaseClampConfirmation>).every(
    (key) => confirmation[key] === expected[key],
  );
}
