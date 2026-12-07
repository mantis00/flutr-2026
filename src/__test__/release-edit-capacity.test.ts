import {
  computeReleaseEditBounds,
  computeReleaseEditLossFieldCap,
  computeSignedReleaseBaseline,
  ZERO_RELEASE_EDIT_LOSSES,
} from "@/components/tenant/releases/release-edit-capacity";
import type { ShipmentItemRow } from "@/components/tenant/shipments/types";
import { POSTGRES_INTEGER_MAX } from "@/lib/quantity";

function item(overrides: Partial<ShipmentItemRow> = {}): ShipmentItemRow {
  return {
    id: 1,
    butterflySpeciesId: 2,
    scientificName: "Danaus plexippus",
    commonName: "Monarch",
    images: [],
    numberReceived: 100,
    emergedInTransit: 0,
    damagedInTransit: 0,
    diseasedInTransit: 0,
    parasite: 0,
    nonEmergence: 0,
    poorEmergence: 0,
    inFlightQuantity: 80,
    goodEmergence: 10,
    ...overrides,
  };
}

describe("release-edit capacity after aggregate clamping", () => {
  it("retains the signed baseline helper for adjustment previews", () => {
    expect(computeSignedReleaseBaseline(10, 15)).toBe(-5);
  });

  it("allows any non-negative int4 event quantity for tracked rows", () => {
    expect(
      computeReleaseEditBounds({
        item: item(),
        desiredLosses: ZERO_RELEASE_EDIT_LOSSES,
        originalLosses: ZERO_RELEASE_EDIT_LOSSES,
        originalRelease: 90,
      }),
    ).toEqual({ min: 0, max: POSTGRES_INTEGER_MAX, isFeasible: true });
  });

  it("pins historical Unknown rows to their original event quantity", () => {
    expect(
      computeReleaseEditBounds({
        item: item({ goodEmergence: null }),
        desiredLosses: ZERO_RELEASE_EDIT_LOSSES,
        originalLosses: ZERO_RELEASE_EDIT_LOSSES,
        originalRelease: 9,
      }),
    ).toEqual({ min: 9, max: 9, isFeasible: true });
  });

  it("does not use divergent event totals as a loss-field floor", () => {
    expect(
      computeReleaseEditLossFieldCap({
        item: item({ inFlightQuantity: 95, goodEmergence: 5 }),
        field: "poorEmergence",
        desiredRelease: 200,
        desiredLosses: ZERO_RELEASE_EDIT_LOSSES,
        originalLosses: ZERO_RELEASE_EDIT_LOSSES,
        originalRelease: 5,
      }),
    ).toBe(100);
  });

  it("limits event loss replacement to Received minus losses outside the event", () => {
    expect(
      computeReleaseEditLossFieldCap({
        item: item({ damagedInTransit: 12, diseasedInTransit: 4 }),
        field: "poorEmergence",
        desiredRelease: 1000,
        desiredLosses: { ...ZERO_RELEASE_EDIT_LOSSES, diseasedInTransit: 3 },
        originalLosses: { ...ZERO_RELEASE_EDIT_LOSSES, damagedInTransit: 2 },
        originalRelease: 5,
      }),
    ).toBe(83);
  });
});
