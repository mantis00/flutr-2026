/**
 * Read queries and the FK-ordered bulk delete in `lib/queries/shipments.ts`.
 * Uses the mockDb/mockTx harness: ordered canned responses, matching the
 * convention the other query tests in this codebase follow.
 */

jest.mock("@/lib/db", () => ({
  db: { select: jest.fn(), delete: jest.fn(), transaction: jest.fn() },
}));

import { and, eq } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";

import { createThenableQuery } from "@/__test__/api/_utils/mockDb";
import { createChainable, createMockTx, type MockTx } from "@/__test__/api/_utils/mockTx";
import { db } from "@/lib/db";
import {
  bulkDeleteShipmentsForTenant,
  deleteShipmentsForInstitution,
  getShipmentCompletionMap,
  getShipmentSummaryList,
  getShipmentWithItems,
  listShipments,
} from "@/lib/queries/shipments";
import {
  in_flight,
  release_event_losses,
  release_events,
  shipment_items,
  shipments,
} from "@/lib/schema";

const INSTITUTION_ID = 7;

const dialect = new PgDialect();

/** Renders a Drizzle condition so a test can assert on its SQL text and bound params. */
function toQuery(condition: unknown) {
  return dialect.sqlToQuery(condition as Parameters<PgDialect["sqlToQuery"]>[0]);
}

const mockSelect = db.select as jest.Mock;
const mockDelete = db.delete as jest.Mock;
const mockTransaction = db.transaction as jest.Mock;

/** Stubs `db.select` to resolve each entry in order. */
function selectSequence(...resultSets: unknown[][]) {
  const builders = resultSets.map((rows) => createThenableQuery(rows));
  for (const builder of builders) mockSelect.mockReturnValueOnce(builder);
  return builders;
}

function setupTx(): MockTx {
  const tx = createMockTx();
  mockTransaction.mockImplementation((cb: (tx: MockTx) => unknown) => cb(tx));
  return tx;
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe("listShipments", () => {
  const row = (id: number) => ({
    id,
    supplierCode: "EBN",
    shipmentDate: "2024-05-01",
    arrivalDate: "2024-05-03",
    createdAt: new Date("2024-05-01T00:00:00.000Z"),
  });

  it("offsets by page, merges per-shipment completion, and reports total pages", async () => {
    const [listBuilder] = selectSequence(
      [row(1), row(2)],
      [{ total: 7 }],
      // getShipmentCompletionMap: one grouped row per shipment with items
      [{ shipmentId: 1, itemCount: 2, remaining: 5 }],
    );

    const result = await listShipments(INSTITUTION_ID, 2, 3);

    expect(listBuilder.limit).toHaveBeenCalledWith(3);
    expect(listBuilder.offset).toHaveBeenCalledWith(3);
    expect(result.pagination).toEqual({ page: 2, limit: 3, total: 7, totalPages: 3 });
    expect(result.shipments[0]).toMatchObject({ id: 1, remaining: 5, isCompleted: false });
  });

  it("marks an empty shipment shell as in progress, not completed", async () => {
    selectSequence([row(1)], [{ total: 1 }], []);

    const result = await listShipments(INSTITUTION_ID, 1, 50);

    expect(result.shipments[0]).toMatchObject({ remaining: 0, isCompleted: false });
  });

  it("reports zero pages for an institution with no shipments", async () => {
    selectSequence([], [{ total: 0 }]);

    const result = await listShipments(INSTITUTION_ID, 1, 50);

    expect(result.shipments).toEqual([]);
    expect(result.pagination).toEqual({ page: 1, limit: 50, total: 0, totalPages: 0 });
  });

  it("falls back to a zero total when the count query returns nothing", async () => {
    selectSequence([], []);

    const result = await listShipments(INSTITUTION_ID, 1, 50);

    expect(result.pagination.total).toBe(0);
  });
});

describe("getShipmentCompletionMap", () => {
  it("short-circuits on an empty id list without querying", async () => {
    await expect(getShipmentCompletionMap(INSTITUTION_ID, [])).resolves.toEqual(new Map());
    expect(mockSelect).not.toHaveBeenCalled();
  });

  it("restricts to the given ids when some are named", async () => {
    const [builder] = selectSequence([{ shipmentId: 1, itemCount: 1, remaining: 0 }]);

    const map = await getShipmentCompletionMap(INSTITUTION_ID, [1]);

    expect(builder.where).toHaveBeenCalled();
    expect(builder.groupBy).toHaveBeenCalled();
    expect(map.get(1)).toEqual({ remaining: 0, isCompleted: true });
  });

  it("covers the whole institution when no ids are given", async () => {
    selectSequence([
      { shipmentId: 1, itemCount: 1, remaining: 4 },
      { shipmentId: 2, itemCount: 3, remaining: 0 },
    ]);

    const map = await getShipmentCompletionMap(INSTITUTION_ID);

    expect(map.get(1)).toEqual({ remaining: 4, isCompleted: false });
    expect(map.get(2)).toEqual({ remaining: 0, isCompleted: true });
  });
});

describe("getShipmentWithItems", () => {
  it("returns null for a shipment outside the institution, without reading items", async () => {
    selectSequence([]);

    await expect(getShipmentWithItems(INSTITUTION_ID, 3)).resolves.toBeNull();
    expect(mockSelect).toHaveBeenCalledTimes(1);
  });

  it("returns the header and its line items as separate keys", async () => {
    selectSequence(
      [{ id: 3, supplierCode: "EBN", shipmentDate: "2024-05-01" }],
      [{ id: 101, scientificName: "Danaus plexippus" }],
    );

    await expect(getShipmentWithItems(INSTITUTION_ID, 3)).resolves.toEqual({
      shipment: { id: 3, supplierCode: "EBN", shipmentDate: "2024-05-01" },
      items: [{ id: 101, scientificName: "Danaus plexippus" }],
    });
  });
});

describe("getShipmentSummaryList", () => {
  it("returns the summary rows for the institution", async () => {
    const [builder] = selectSequence([
      { id: 1, supplierCode: "EBN", itemCount: 2, totalReceived: 100 },
    ]);

    await expect(getShipmentSummaryList(INSTITUTION_ID)).resolves.toEqual([
      { id: 1, supplierCode: "EBN", itemCount: 2, totalReceived: 100 },
    ]);
    expect(builder.from).toHaveBeenCalledWith(shipments);
  });
});

describe("bulkDeleteShipmentsForTenant", () => {
  it("deletes every shipment for the institution in one statement", async () => {
    const chain = createChainable({ rowCount: 3 });
    mockDelete.mockReturnValueOnce(chain);

    await bulkDeleteShipmentsForTenant(INSTITUTION_ID);

    expect(mockDelete).toHaveBeenCalledWith(shipments);
    expect(chain.where).toHaveBeenCalledWith(eq(shipments.institution_id, INSTITUTION_ID));
  });
});

describe("deleteShipmentsForInstitution", () => {
  /** Stubs the two tx.select calls (target shipments, then target items). */
  function stubTargets(tx: MockTx, shipmentRows: { id: number }[], itemRows: { id: number }[]) {
    const shipmentQuery = createChainable(shipmentRows);
    const itemQuery = createChainable(itemRows);
    tx.select.mockReturnValueOnce(shipmentQuery);
    tx.select.mockReturnValueOnce(itemQuery);
    return { shipmentQuery, itemQuery };
  }

  /** The condition the target-shipment lookup was filtered by. */
  function targetShipmentCondition(shipmentQuery: ReturnType<typeof createChainable>) {
    return (shipmentQuery.where.mock.calls as unknown[][])[0][0];
  }

  it("reports zero and touches nothing when no shipment matches", async () => {
    const tx = setupTx();
    tx.select.mockReturnValueOnce(createChainable([]));

    await expect(deleteShipmentsForInstitution(INSTITUTION_ID, { mode: "all" })).resolves.toEqual({
      deleted: 0,
    });

    expect(tx.select).toHaveBeenCalledTimes(1);
    expect(tx.delete).not.toHaveBeenCalled();
  });

  it("deletes children before parents, respecting the FK restrictions", async () => {
    const tx = setupTx();
    const { shipmentQuery } = stubTargets(tx, [{ id: 1 }, { id: 2 }], [{ id: 101 }]);
    tx.delete
      .mockReturnValueOnce(createChainable([])) // in_flight
      .mockReturnValueOnce(createChainable([])) // release_event_losses
      .mockReturnValueOnce(createChainable([])) // release_events
      .mockReturnValueOnce(createChainable([])) // shipment_items
      .mockReturnValueOnce(createChainable([{ id: 1 }, { id: 2 }])); // shipments

    await expect(deleteShipmentsForInstitution(INSTITUTION_ID, { mode: "all" })).resolves.toEqual({
      deleted: 2,
    });

    expect(tx.delete.mock.calls.map(([table]) => table)).toEqual([
      in_flight,
      release_event_losses,
      release_events,
      shipment_items,
      shipments,
    ]);
    expect(targetShipmentCondition(shipmentQuery)).toEqual(
      and(eq(shipments.institution_id, INSTITUTION_ID)),
    );
    // Every destructive statement stays scoped to the tenant.
    for (const { value } of tx.delete.mock.results) {
      expect(toQuery((value.where.mock.calls as unknown[][])[0][0]).params).toContain(
        INSTITUTION_ID,
      );
    }
  });

  it("skips the item-scoped deletes when the shipments carry no items", async () => {
    const tx = setupTx();
    stubTargets(tx, [{ id: 1 }], []);
    tx.delete
      .mockReturnValueOnce(createChainable([])) // release_events
      .mockReturnValueOnce(createChainable([{ id: 1 }])); // shipments

    await expect(deleteShipmentsForInstitution(INSTITUTION_ID, { mode: "all" })).resolves.toEqual({
      deleted: 1,
    });

    expect(tx.delete.mock.calls.map(([table]) => table)).toEqual([release_events, shipments]);
  });

  it("narrows by year", async () => {
    const tx = setupTx();
    const { shipmentQuery } = stubTargets(tx, [{ id: 1 }], []);
    tx.delete
      .mockReturnValueOnce(createChainable([]))
      .mockReturnValueOnce(createChainable([{ id: 1 }]));

    await expect(
      deleteShipmentsForInstitution(INSTITUTION_ID, { mode: "year", year: 2024 }),
    ).resolves.toEqual({ deleted: 1 });

    const query = toQuery(targetShipmentCondition(shipmentQuery));
    expect(query.sql).toContain("extract(year from");
    expect(query.params).toEqual([INSTITUTION_ID, 2024]);
  });

  it("narrows by an inclusive date range", async () => {
    const tx = setupTx();
    const { shipmentQuery } = stubTargets(tx, [{ id: 1 }], []);
    tx.delete
      .mockReturnValueOnce(createChainable([]))
      .mockReturnValueOnce(createChainable([{ id: 1 }]));

    await expect(
      deleteShipmentsForInstitution(INSTITUTION_ID, {
        mode: "range",
        from: "2024-01-01",
        to: "2024-12-31",
      }),
    ).resolves.toEqual({ deleted: 1 });

    // Upper bound is exclusive, so an inclusive 2024-12-31 becomes 2025-01-01.
    expect(toQuery(targetShipmentCondition(shipmentQuery)).params).toEqual([
      INSTITUTION_ID,
      "2024-01-01T00:00:00.000Z",
      "2025-01-01T00:00:00.000Z",
    ]);
  });
});
