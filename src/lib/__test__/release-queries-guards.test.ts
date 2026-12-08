/**
 * Input validation and optimistic-locking refusals in `lib/queries/releases.ts`.
 * The happy paths and the accounting arithmetic inside the transactions are
 * covered by `releases-dual-write.test.ts`; this file pins the guards that
 * refuse bad input or a stale client snapshot.
 */

jest.mock("@/lib/db", () => ({
  db: { select: jest.fn(), transaction: jest.fn() },
}));

import { createThenableQuery } from "@/__test__/api/_utils/mockDb";
import { createChainable, createMockTx, type MockTx } from "@/__test__/api/_utils/mockTx";
import { db } from "@/lib/db";
import {
  RELEASE_ERRORS,
  createInFlightForRelease,
  createReleaseFromShipment,
  getReleaseEventWithItems,
  updateInFlightQuantity,
  updateReleaseEventItems,
} from "@/lib/queries/releases";

const INSTITUTION_ID = 7;
const RELEASE_EVENT_ID = 500;

const mockSelect = db.select as jest.Mock;
const mockTransaction = db.transaction as jest.Mock;

function setupTx(): MockTx {
  const tx = createMockTx();
  mockTransaction.mockImplementation((cb: (tx: MockTx) => unknown) => cb(tx));
  return tx;
}

const emptyLosses = { loss_updates: [] };

beforeEach(() => {
  jest.clearAllMocks();
});

describe("release item validation (before any transaction opens)", () => {
  it("rejects a non-positive or fractional quantity on create", async () => {
    for (const quantity of [0, -1, 1.5, Number.NaN, "3" as unknown as number]) {
      await expect(
        createReleaseFromShipment(INSTITUTION_ID, 55, "Ada", {
          items: [{ shipment_item_id: 1, quantity }],
          ...emptyLosses,
        }),
      ).rejects.toThrow(RELEASE_ERRORS.INVALID_QUANTITY);
    }
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it("rejects the same shipment item twice in one release", async () => {
    await expect(
      createReleaseFromShipment(INSTITUTION_ID, 55, "Ada", {
        items: [
          { shipment_item_id: 1, quantity: 2 },
          { shipment_item_id: 1, quantity: 3 },
        ],
        ...emptyLosses,
      }),
    ).rejects.toThrow(RELEASE_ERRORS.DUPLICATE_SHIPMENT_ITEM);
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it("allows zero on an edit — that is how a species is removed from an event", async () => {
    const tx = setupTx();
    tx.select.mockReturnValueOnce(createChainable([]));

    await expect(
      updateReleaseEventItems(INSTITUTION_ID, RELEASE_EVENT_ID, {
        items: [{ shipment_item_id: 1, quantity: 0 }],
      }),
    ).rejects.toThrow(RELEASE_ERRORS.RELEASE_EVENT_NOT_FOUND);
    // Reached the transaction, so the quantity itself was accepted.
    expect(mockTransaction).toHaveBeenCalled();
  });

  it("still rejects a negative or fractional quantity on an edit", async () => {
    for (const quantity of [-1, 2.5]) {
      await expect(
        updateReleaseEventItems(INSTITUTION_ID, RELEASE_EVENT_ID, {
          items: [{ shipment_item_id: 1, quantity }],
        }),
      ).rejects.toThrow(RELEASE_ERRORS.INVALID_QUANTITY);
    }
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it("rejects a duplicate shipment item on an edit", async () => {
    await expect(
      updateReleaseEventItems(INSTITUTION_ID, RELEASE_EVENT_ID, {
        items: [
          { shipment_item_id: 1, quantity: 1 },
          { shipment_item_id: 1, quantity: 2 },
        ],
      }),
    ).rejects.toThrow(RELEASE_ERRORS.DUPLICATE_SHIPMENT_ITEM);
  });

  it("rejects a non-positive quantity when adding to or editing a single in-flight row", async () => {
    await expect(
      createInFlightForRelease(INSTITUTION_ID, RELEASE_EVENT_ID, {
        shipment_item_id: 1,
        quantity: 0,
      }),
    ).rejects.toThrow(RELEASE_ERRORS.INVALID_QUANTITY);

    await expect(updateInFlightQuantity(INSTITUTION_ID, 9, { quantity: -2 })).rejects.toThrow(
      RELEASE_ERRORS.INVALID_QUANTITY,
    );

    expect(mockTransaction).not.toHaveBeenCalled();
  });
});

describe("missing-row refusals", () => {
  it("reports a missing shipment on create", async () => {
    const tx = setupTx();
    tx.select.mockReturnValueOnce(createChainable([]));

    await expect(
      createReleaseFromShipment(INSTITUTION_ID, 55, "Ada", {
        items: [{ shipment_item_id: 1, quantity: 1 }],
        ...emptyLosses,
      }),
    ).rejects.toThrow(RELEASE_ERRORS.SHIPMENT_NOT_FOUND);
  });

  it("reports a missing release event when adding an in-flight row", async () => {
    const tx = setupTx();
    tx.select.mockReturnValueOnce(createChainable([]));

    await expect(
      createInFlightForRelease(INSTITUTION_ID, RELEASE_EVENT_ID, {
        shipment_item_id: 1,
        quantity: 1,
      }),
    ).rejects.toThrow(RELEASE_ERRORS.RELEASE_EVENT_NOT_FOUND);
  });

  it("reports a missing in-flight row on a quantity edit", async () => {
    const tx = setupTx();
    tx.select.mockReturnValueOnce(createChainable([]));

    await expect(updateInFlightQuantity(INSTITUTION_ID, 9, { quantity: 2 })).rejects.toThrow(
      RELEASE_ERRORS.IN_FLIGHT_NOT_FOUND,
    );
  });
});

describe("stale-snapshot refusals", () => {
  const releaseEvent = [{ id: RELEASE_EVENT_ID, shipmentId: 55 }];

  it("refuses an edit whose expected items no longer match the stored rows", async () => {
    const tx = setupTx();
    tx.select
      .mockReturnValueOnce(createChainable(releaseEvent))
      .mockReturnValueOnce(createChainable([{ id: 1, shipmentItemId: 1, quantity: 5 }]))
      .mockReturnValueOnce(createChainable([]));

    await expect(
      updateReleaseEventItems(INSTITUTION_ID, RELEASE_EVENT_ID, {
        items: [{ shipment_item_id: 1, quantity: 3 }],
        // Client thought the stored quantity was 4; it is 5.
        expected_items: [{ shipment_item_id: 1, quantity: 4 }],
      }),
    ).rejects.toThrow(RELEASE_ERRORS.STALE_RELEASE_STATE);
  });

  it("refuses an edit whose expected item list is a different length", async () => {
    const tx = setupTx();
    tx.select
      .mockReturnValueOnce(createChainable(releaseEvent))
      .mockReturnValueOnce(
        createChainable([
          { id: 1, shipmentItemId: 1, quantity: 5 },
          { id: 2, shipmentItemId: 2, quantity: 1 },
        ]),
      )
      .mockReturnValueOnce(createChainable([]));

    await expect(
      updateReleaseEventItems(INSTITUTION_ID, RELEASE_EVENT_ID, {
        items: [{ shipment_item_id: 1, quantity: 3 }],
        expected_items: [{ shipment_item_id: 1, quantity: 5 }],
      }),
    ).rejects.toThrow(RELEASE_ERRORS.STALE_RELEASE_STATE);
  });

  it("refuses an edit whose expected losses no longer match", async () => {
    const tx = setupTx();
    tx.select
      .mockReturnValueOnce(createChainable(releaseEvent))
      .mockReturnValueOnce(createChainable([{ id: 1, shipmentItemId: 1, quantity: 5 }]))
      .mockReturnValueOnce(
        createChainable([
          {
            id: 1,
            shipmentItemId: 1,
            damaged_in_transit: 2,
            diseased_in_transit: 0,
            parasite: 0,
            non_emergence: 0,
            poor_emergence: 0,
          },
        ]),
      );

    await expect(
      updateReleaseEventItems(INSTITUTION_ID, RELEASE_EVENT_ID, {
        items: [{ shipment_item_id: 1, quantity: 5 }],
        expected_items: [{ shipment_item_id: 1, quantity: 5 }],
        expected_losses: [
          {
            shipment_item_id: 1,
            damaged_in_transit: 0,
            diseased_in_transit: 0,
            parasite: 0,
            non_emergence: 0,
            poor_emergence: 0,
          },
        ],
      }),
    ).rejects.toThrow(RELEASE_ERRORS.STALE_RELEASE_STATE);
  });

  it("refuses a single-row quantity edit against a stale expected quantity", async () => {
    const tx = setupTx();
    tx.select.mockReturnValueOnce(createChainable([{ id: 9, shipmentItemId: 1, quantity: 5 }]));

    await expect(
      updateInFlightQuantity(INSTITUTION_ID, 9, { quantity: 2, expected_quantity: 4 }),
    ).rejects.toThrow(RELEASE_ERRORS.STALE_RELEASE_STATE);
  });
});

describe("getReleaseEventWithItems", () => {
  it("returns null for an event outside the institution, without reading items", async () => {
    mockSelect.mockReturnValueOnce(createThenableQuery([]));

    await expect(getReleaseEventWithItems(INSTITUTION_ID, RELEASE_EVENT_ID)).resolves.toBeNull();
    expect(mockSelect).toHaveBeenCalledTimes(1);
  });
});
