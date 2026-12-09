import { POSTGRES_INTEGER_MAX, parseNonNegativeQuantityInput } from "@/lib/quantity";
import {
  buildReleaseClampConfirmation,
  computeMaximumReleased,
  computeReleaseAggregateAdjustment,
  releaseClampConfirmationMatches,
  ZERO_RELEASE_LOSSES,
} from "@/lib/release-accounting";

const shipment = {
  shipment_item_id: 101,
  good_emergence: 40,
  number_received: 100,
  emerged_in_transit: 0,
  damaged_in_transit: 0,
  diseased_in_transit: 0,
  parasite: 0,
  non_emergence: 0,
  poor_emergence: 0,
};

describe("parseNonNegativeQuantityInput", () => {
  it.each(["0", "1", String(POSTGRES_INTEGER_MAX)])(
    "accepts an exact integer string: %s",
    (raw) => {
      expect(parseNonNegativeQuantityInput(raw)).toEqual({ ok: true, value: Number(raw) });
    },
  );

  it.each(["", " ", "-1", "1.5", "1e2", "NaN", "1,000"])(
    "rejects without coercing or normalizing: %j",
    (raw) => {
      expect(parseNonNegativeQuantityInput(raw).ok).toBe(false);
    },
  );

  it("rejects PostgreSQL integer overflow", () => {
    expect(parseNonNegativeQuantityInput(String(POSTGRES_INTEGER_MAX + 1)).ok).toBe(false);
  });

  it("uses an accounting maximum without clamping the typed value", () => {
    expect(parseNonNegativeQuantityInput("11", 10)).toEqual({
      ok: false,
      error: "Enter a value no greater than 10.",
    });
  });

  it("uses an accounting minimum without snapping the typed value up", () => {
    expect(parseNonNegativeQuantityInput("3", 100, 7)).toEqual({
      ok: false,
      error: "Enter a value no less than 7.",
    });
    expect(parseNonNegativeQuantityInput("7", 100, 7)).toEqual({ ok: true, value: 7 });
  });

  it("defaults the minimum to zero, so existing callers are unaffected", () => {
    expect(parseNonNegativeQuantityInput("0", 10)).toEqual({ ok: true, value: 0 });
    expect(parseNonNegativeQuantityInput("0", 10, 0)).toEqual({ ok: true, value: 0 });
  });
});

describe("release aggregate adjustment", () => {
  it("subtracts all six shipment losses from maximum Released", () => {
    expect(
      computeMaximumReleased({
        ...shipment,
        emerged_in_transit: 1,
        damaged_in_transit: 2,
        diseased_in_transit: 3,
        parasite: 4,
        non_emergence: 5,
        poor_emergence: 6,
      }),
    ).toBe(79);
  });

  it.each([
    {
      name: "complete lower-bound clamp",
      good_emergence: 0,
      previous: 90,
      requested: 70,
      proposed: -20,
      resulting: 0,
    },
    {
      name: "partial lower-bound clamp",
      good_emergence: 10,
      previous: 90,
      requested: 70,
      proposed: -10,
      resulting: 0,
    },
    {
      name: "complete upper-bound clamp",
      good_emergence: 100,
      previous: 10,
      requested: 30,
      proposed: 120,
      resulting: 100,
    },
    {
      name: "partial upper-bound clamp",
      good_emergence: 90,
      previous: 10,
      requested: 30,
      proposed: 110,
      resulting: 100,
    },
  ])("computes $name", ({ good_emergence, previous, requested, proposed, resulting }) => {
    const adjustment = computeReleaseAggregateAdjustment({
      shipment: { ...shipment, good_emergence },
      previousEventQuantity: previous,
      requestedEventQuantity: requested,
    });

    expect(adjustment).toEqual(
      expect.objectContaining({
        maximum_released: 100,
        proposed_good_emergence: proposed,
        resulting_good_emergence: resulting,
        requires_confirmation: true,
        accounting_valid: true,
      }),
    );
  });

  it("applies an ordinary signed delta without confirmation", () => {
    const adjustment = computeReleaseAggregateAdjustment({
      shipment,
      previousEventQuantity: 20,
      requestedEventQuantity: 30,
    });

    expect(adjustment.proposed_good_emergence).toBe(50);
    expect(adjustment.resulting_good_emergence).toBe(50);
    expect(adjustment.requires_confirmation).toBe(false);
  });

  it("uses final event-loss values before applying the aggregate bound", () => {
    const adjustment = computeReleaseAggregateAdjustment({
      shipment: { ...shipment, good_emergence: 90, damaged_in_transit: 5 },
      previousEventQuantity: 10,
      requestedEventQuantity: 20,
      previousEventLosses: { ...ZERO_RELEASE_LOSSES, damaged_in_transit: 5 },
      requestedEventLosses: { ...ZERO_RELEASE_LOSSES, damaged_in_transit: 20 },
    });

    expect(adjustment.maximum_released).toBe(80);
    expect(adjustment.proposed_good_emergence).toBe(100);
    expect(adjustment.resulting_good_emergence).toBe(80);
    expect(adjustment.requires_confirmation).toBe(true);
  });

  it("marks shipment loss totals above Received invalid", () => {
    const adjustment = computeReleaseAggregateAdjustment({
      shipment: { ...shipment, damaged_in_transit: 110 },
      previousEventQuantity: 20,
      requestedEventQuantity: 20,
    });

    expect(adjustment.accounting_valid).toBe(false);
    expect(adjustment.requires_confirmation).toBe(false);
  });

  it("binds confirmation to every reviewed value", () => {
    const adjustment = computeReleaseAggregateAdjustment({
      shipment: { ...shipment, good_emergence: 100 },
      previousEventQuantity: 10,
      requestedEventQuantity: 30,
    });
    const confirmation = buildReleaseClampConfirmation(adjustment);

    expect(releaseClampConfirmationMatches(confirmation, adjustment)).toBe(true);
    expect(
      releaseClampConfirmationMatches(
        { ...confirmation, requested_event_quantity: 31 },
        adjustment,
      ),
    ).toBe(false);
    expect(
      releaseClampConfirmationMatches({ ...confirmation, number_received: 101 }, adjustment),
    ).toBe(false);
    expect(
      releaseClampConfirmationMatches({ ...confirmation, good_emergence: 99 }, adjustment),
    ).toBe(false);
  });
});
