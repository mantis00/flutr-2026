import { POSTGRES_INTEGER_MAX } from "@/lib/quantity";
import { updateShipmentBodySchema } from "@/lib/validation/shipments";

function updateItem(overrides: Record<string, unknown> = {}) {
  return {
    id: 1,
    number_received: 100,
    emerged_in_transit: 0,
    damaged_in_transit: 0,
    diseased_in_transit: 0,
    parasite: 0,
    non_emergence: 0,
    poor_emergence: 0,
    ...overrides,
  };
}

describe("manual Released shipment validation", () => {
  it("accepts paired current and expected numeric Released values", () => {
    expect(
      updateShipmentBodySchema.safeParse({
        update_items: [updateItem({ good_emergence: 0, expected_good_emergence: 90 })],
      }).success,
    ).toBe(true);
  });

  it.each([{ good_emergence: 1 }, { expected_good_emergence: 1 }])(
    "rejects an unpaired Released field: %j",
    (fields) => {
      expect(
        updateShipmentBodySchema.safeParse({ update_items: [updateItem(fields)] }).success,
      ).toBe(false);
    },
  );

  it("rejects NULL transitions", () => {
    expect(
      updateShipmentBodySchema.safeParse({
        update_items: [updateItem({ good_emergence: null, expected_good_emergence: 1 })],
      }).success,
    ).toBe(false);
  });

  it("rejects Released above the final Received-minus-loss maximum", () => {
    expect(
      updateShipmentBodySchema.safeParse({
        update_items: [
          updateItem({
            number_received: 10,
            damaged_in_transit: 2,
            good_emergence: 9,
            expected_good_emergence: 0,
          }),
        ],
      }).success,
    ).toBe(false);
  });

  it("accepts the exact final maximum and explicit zero", () => {
    expect(
      updateShipmentBodySchema.safeParse({
        update_items: [
          updateItem({
            number_received: 10,
            damaged_in_transit: 2,
            good_emergence: 8,
            expected_good_emergence: 0,
          }),
        ],
      }).success,
    ).toBe(true);
    expect(
      updateShipmentBodySchema.safeParse({
        update_items: [updateItem({ good_emergence: 0, expected_good_emergence: 8 })],
      }).success,
    ).toBe(true);
  });

  it("rejects PostgreSQL integer overflow", () => {
    expect(
      updateShipmentBodySchema.safeParse({
        update_items: [
          updateItem({
            number_received: POSTGRES_INTEGER_MAX,
            good_emergence: POSTGRES_INTEGER_MAX + 1,
            expected_good_emergence: 0,
          }),
        ],
      }).success,
    ).toBe(false);
  });

  it("rejects duplicate update item IDs", () => {
    expect(
      updateShipmentBodySchema.safeParse({
        update_items: [updateItem(), updateItem({ number_received: 50 })],
      }).success,
    ).toBe(false);
  });
});
