import {
  isShipmentItemRemovalBlocked,
  SHIPMENT_ITEM_REMOVAL_BLOCKED_REASON,
} from "@/components/tenant/shipments/types";

describe("isShipmentItemRemovalBlocked", () => {
  it.each([
    ["in-flight reference", { id: 1, inFlightQuantity: 4, hasReleaseReference: true }, true],
    // Loss-only: release_event_losses row but no in_flight row. The server
    // rejects this deletion, so the editor must block it before Save.
    ["loss-only reference", { id: 2, inFlightQuantity: 0, hasReleaseReference: true }, true],
    ["no reference", { id: 3, inFlightQuantity: 0, hasReleaseReference: false }, false],
    // Defensive fallback if the API flag is absent.
    ["flag absent, in-flight > 0", { id: 4, inFlightQuantity: 2 }, true],
    ["flag absent, no in-flight", { id: 5, inFlightQuantity: 0 }, false],
    // Unsaved draft rows use non-positive ids and are never persisted.
    ["unsaved draft", { id: -1, inFlightQuantity: 0, hasReleaseReference: false }, false],
  ])("%s", (_label, item, expected) => {
    expect(isShipmentItemRemovalBlocked(item)).toBe(expected);
  });
});

describe("SHIPMENT_ITEM_REMOVAL_BLOCKED_REASON", () => {
  it("covers both reference kinds without naming only in-flight releases", () => {
    expect(SHIPMENT_ITEM_REMOVAL_BLOCKED_REASON).toBe(
      "Can't remove: this species is part of a release's history.",
    );
    expect(SHIPMENT_ITEM_REMOVAL_BLOCKED_REASON).not.toMatch(/already released/i);
  });
});
