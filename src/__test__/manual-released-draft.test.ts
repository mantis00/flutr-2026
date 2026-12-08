import {
  buildExpectedShipmentItemSnapshot,
  buildShipmentItemDeletion,
  deriveManualReleasedDraft,
  deriveManualReleasedDrafts,
} from "@/components/tenant/shipments/manual-released-draft";
import type { ShipmentItemRow } from "@/components/tenant/shipments/types";
import { POSTGRES_INTEGER_MAX } from "@/lib/quantity";

function item(overrides: Partial<ShipmentItemRow> = {}): ShipmentItemRow {
  return {
    id: 7,
    butterflySpeciesId: 12,
    scientificName: "Danaus plexippus",
    commonName: "Monarch",
    images: [],
    numberReceived: 10,
    emergedInTransit: 0,
    damagedInTransit: 1,
    diseasedInTransit: 0,
    parasite: 0,
    nonEmergence: 0,
    poorEmergence: 1,
    inFlightQuantity: 4,
    goodEmergence: 5,
    ...overrides,
  };
}

const LOSS_FIELDS = [
  "emergedInTransit",
  "damagedInTransit",
  "diseasedInTransit",
  "parasite",
  "nonEmergence",
  "poorEmergence",
] as const;

describe("manual Released draft accounting", () => {
  it("reproduces the reviewer case: attempted 50 becomes valid after Received rises from 40 to 100", () => {
    const original = item({
      numberReceived: 40,
      damagedInTransit: 0,
      poorEmergence: 0,
      goodEmergence: 10,
    });
    expect(deriveManualReleasedDraft(original, "50")).toMatchObject({
      raw: "50",
      maximum: 40,
      value: null,
      changed: false,
      remaining: null,
    });

    const increasedReceived = { ...original, numberReceived: 100 };
    expect(deriveManualReleasedDraft(increasedReceived, "50")).toEqual({
      raw: "50",
      maximum: 100,
      value: 50,
      error: undefined,
      changed: true,
      remaining: 50,
    });
  });

  it("re-derives an invalid raw value as a changed valid payload after Received changes", () => {
    const originalDraft = deriveManualReleasedDraft(item(), "9");
    expect(originalDraft).toMatchObject({
      maximum: 8,
      value: null,
      changed: false,
      remaining: null,
    });
    expect(originalDraft?.error).toBeTruthy();

    const correctedDraft = deriveManualReleasedDraft(item({ numberReceived: 11 }), "9");
    expect(correctedDraft).toEqual({
      raw: "9",
      maximum: 9,
      value: 9,
      error: undefined,
      changed: true,
      remaining: 0,
    });
  });

  it("re-derives a previously valid raw value as invalid after a loss increases", () => {
    expect(deriveManualReleasedDraft(item(), "8")).toMatchObject({
      maximum: 8,
      value: 8,
      changed: true,
      remaining: 0,
    });

    expect(deriveManualReleasedDraft(item({ damagedInTransit: 2 }), "8")).toMatchObject({
      maximum: 7,
      value: null,
      changed: false,
      remaining: null,
    });
  });

  it.each(LOSS_FIELDS)("re-derives validity when %s changes", (field) => {
    const base = item({
      numberReceived: 60,
      emergedInTransit: 0,
      damagedInTransit: 0,
      diseasedInTransit: 0,
      parasite: 0,
      nonEmergence: 0,
      poorEmergence: 0,
      [field]: 20,
    });

    expect(deriveManualReleasedDraft(base, "50")).toMatchObject({
      maximum: 40,
      value: null,
      remaining: null,
    });
    expect(deriveManualReleasedDraft({ ...base, [field]: 0 }, "50")).toMatchObject({
      maximum: 60,
      value: 50,
      changed: true,
      remaining: 10,
    });
  });

  it.each(["", "abc", "1.5", "-1", String(POSTGRES_INTEGER_MAX + 1)])(
    "keeps invalid raw input visible without substituting a stale number: %j",
    (raw) => {
      expect(deriveManualReleasedDraft(item(), raw)).toMatchObject({
        raw,
        value: null,
        changed: false,
        remaining: null,
      });
    },
  );

  it("treats zero and an unchanged value exactly", () => {
    expect(deriveManualReleasedDraft(item(), "0")).toMatchObject({
      value: 0,
      changed: true,
      remaining: 8,
    });
    expect(deriveManualReleasedDraft(item(), "5")).toMatchObject({
      value: 5,
      changed: false,
      remaining: 3,
    });
  });

  it("does not create an editable Released draft for new or historical unknown rows", () => {
    expect(deriveManualReleasedDraft(item({ id: -1 }), "3")).toBeNull();
    expect(deriveManualReleasedDraft(item({ goodEmergence: null }), "3")).toBeNull();
    expect(
      deriveManualReleasedDrafts([item(), item({ id: 8, goodEmergence: null }), item({ id: -1 })], {
        7: "4",
        8: "2",
      }),
    ).toEqual({
      7: expect.objectContaining({ value: 4, changed: true }),
    });
  });

  it("builds the complete original accounting snapshot including NULL Released", () => {
    expect(buildExpectedShipmentItemSnapshot(item({ goodEmergence: null }))).toEqual({
      number_received: 10,
      emerged_in_transit: 0,
      damaged_in_transit: 1,
      diseased_in_transit: 0,
      parasite: 0,
      non_emergence: 0,
      poor_emergence: 1,
      good_emergence: null,
    });
  });

  it("builds a persisted deletion from the originally loaded item snapshot", () => {
    const original = item({
      numberReceived: 40,
      damagedInTransit: 2,
      goodEmergence: null,
    });
    const editedDraft = { ...original, numberReceived: 100, damagedInTransit: 0 };

    expect(buildShipmentItemDeletion(original)).toEqual({
      id: 7,
      expected_item: {
        number_received: 40,
        emerged_in_transit: 0,
        damaged_in_transit: 2,
        diseased_in_transit: 0,
        parasite: 0,
        non_emergence: 0,
        poor_emergence: 1,
        good_emergence: null,
      },
    });
    expect(buildShipmentItemDeletion(original)).not.toEqual(buildShipmentItemDeletion(editedDraft));
  });
});
