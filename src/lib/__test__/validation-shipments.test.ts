import { POSTGRES_INTEGER_MAX } from "@/lib/quantity";
import { updateShipmentBodySchema } from "@/lib/validation/shipments";

function expectedItem(overrides: Record<string, unknown> = {}) {
  return {
    number_received: 100,
    emerged_in_transit: 0,
    damaged_in_transit: 0,
    diseased_in_transit: 0,
    parasite: 0,
    non_emergence: 0,
    poor_emergence: 0,
    good_emergence: 90,
    ...overrides,
  };
}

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
    expected_item: expectedItem(),
    ...overrides,
  };
}

function deleteItem(overrides: Record<string, unknown> = {}) {
  return {
    id: 1,
    expected_item: expectedItem(),
    ...overrides,
  };
}

describe("manual Released shipment validation", () => {
  it("accepts a numeric Released value with a complete expected item snapshot", () => {
    expect(
      updateShipmentBodySchema.safeParse({
        update_items: [updateItem({ good_emergence: 0 })],
      }).success,
    ).toBe(true);
  });

  it("requires a complete expected item snapshot for every persisted update", () => {
    const withoutExpected: Record<string, unknown> = updateItem();
    delete withoutExpected.expected_item;
    expect(updateShipmentBodySchema.safeParse({ update_items: [withoutExpected] }).success).toBe(
      false,
    );

    expect(
      updateShipmentBodySchema.safeParse({
        update_items: [
          updateItem({
            expected_item: {
              number_received: 100,
              emerged_in_transit: 0,
            },
          }),
        ],
      }).success,
    ).toBe(false);
  });

  it("rejects the superseded expected_good_emergence field", () => {
    expect(
      updateShipmentBodySchema.safeParse({
        update_items: [updateItem({ expected_good_emergence: 90 })],
      }).success,
    ).toBe(false);
  });

  it("keeps unknown Released read-only while allowing it in metric-edit snapshots", () => {
    expect(
      updateShipmentBodySchema.safeParse({
        update_items: [
          updateItem({
            number_received: 101,
            expected_item: expectedItem({ good_emergence: null }),
          }),
        ],
      }).success,
    ).toBe(true);

    expect(
      updateShipmentBodySchema.safeParse({
        update_items: [
          updateItem({
            good_emergence: 1,
            expected_item: expectedItem({ good_emergence: null }),
          }),
        ],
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
          }),
        ],
      }).success,
    ).toBe(true);
    expect(
      updateShipmentBodySchema.safeParse({
        update_items: [updateItem({ good_emergence: 0 })],
      }).success,
    ).toBe(true);
  });

  it("rejects PostgreSQL integer overflow in new manual and expected fields", () => {
    expect(
      updateShipmentBodySchema.safeParse({
        update_items: [
          updateItem({
            number_received: POSTGRES_INTEGER_MAX,
            good_emergence: POSTGRES_INTEGER_MAX + 1,
          }),
        ],
      }).success,
    ).toBe(false);

    expect(
      updateShipmentBodySchema.safeParse({
        update_items: [
          updateItem({
            expected_item: expectedItem({ number_received: POSTGRES_INTEGER_MAX + 1 }),
          }),
        ],
      }).success,
    ).toBe(false);
  });

  it("rejects unknown expected snapshot fields", () => {
    expect(
      updateShipmentBodySchema.safeParse({
        update_items: [
          updateItem({
            expected_item: expectedItem({ updated_at: "2026-12-07" }),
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

  it("accepts a persisted deletion with a complete numeric or NULL snapshot", () => {
    expect(updateShipmentBodySchema.safeParse({ delete_items: [deleteItem()] }).success).toBe(true);
    expect(
      updateShipmentBodySchema.safeParse({
        delete_items: [deleteItem({ expected_item: expectedItem({ good_emergence: null }) })],
      }).success,
    ).toBe(true);
  });

  it.each([
    ["legacy ID-only", [1]],
    ["missing snapshot", [{ id: 1 }]],
    ["partial snapshot", [deleteItem({ expected_item: { number_received: 100 } })]],
    [
      "unknown snapshot field",
      [deleteItem({ expected_item: expectedItem({ updated_at: "2026-12-08" }) })],
    ],
    ["malformed ID", [deleteItem({ id: 0 })]],
    [
      "snapshot integer overflow",
      [deleteItem({ expected_item: expectedItem({ poor_emergence: POSTGRES_INTEGER_MAX + 1 }) })],
    ],
  ])("rejects a %s deletion request", (_label, delete_items) => {
    expect(updateShipmentBodySchema.safeParse({ delete_items }).success).toBe(false);
  });

  it("rejects duplicate deletion IDs", () => {
    expect(
      updateShipmentBodySchema.safeParse({
        delete_items: [deleteItem(), deleteItem()],
      }).success,
    ).toBe(false);
  });

  it("rejects an ID appearing in both update and deletion collections", () => {
    expect(
      updateShipmentBodySchema.safeParse({
        update_items: [updateItem()],
        delete_items: [deleteItem()],
      }).success,
    ).toBe(false);
  });
});
