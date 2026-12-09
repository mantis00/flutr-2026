const mockSelect = jest.fn();
const mockReturning = jest.fn();
const mockValues = jest.fn((_payload: Record<string, unknown>) => ({
  returning: mockReturning,
}));
const mockInsert = jest.fn(() => ({ values: mockValues }));
const mockUpdateWhere = jest.fn(() => ({ returning: mockReturning }));
const mockSet = jest.fn((_payload: Record<string, unknown>) => ({ where: mockUpdateWhere }));
const mockUpdate = jest.fn(() => ({ set: mockSet }));
const mockDeleteWhere = jest.fn(() => ({ returning: mockReturning }));
const mockDelete = jest.fn(() => ({ where: mockDeleteWhere }));

jest.mock("@/lib/db", () => ({
  db: {
    select: mockSelect,
    insert: mockInsert,
    update: mockUpdate,
    delete: mockDelete,
  },
}));

import { and, eq } from "drizzle-orm";

import { createThenableQuery } from "@/__test__/api/_utils/mockDb";
import {
  createNewsEntry,
  deleteNewsEntry,
  getNewsEntryById,
  listNewsForTenant,
  updateNewsEntry,
} from "@/lib/queries/news";
import { institution_news } from "@/lib/schema";

const TENANT_ID = 7;
const tenantAndId = and(eq(institution_news.institution_id, TENANT_ID), eq(institution_news.id, 3));

function nextRows<T>(rows: T[]) {
  const builder = createThenableQuery(rows);
  mockSelect.mockReturnValueOnce(builder);
  return builder;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockReturning.mockResolvedValue([]);
});

describe("listNewsForTenant", () => {
  it("reads only the tenant's entries, newest first", async () => {
    const builder = nextRows([{ id: 1 }]);

    await expect(listNewsForTenant(TENANT_ID)).resolves.toEqual([{ id: 1 }]);
    expect(builder.from).toHaveBeenCalledWith(institution_news);
    expect(builder.where).toHaveBeenCalledWith(eq(institution_news.institution_id, TENANT_ID));
    expect(builder.orderBy).toHaveBeenCalled();
  });
});

describe("getNewsEntryById", () => {
  it("matches on tenant and id together", async () => {
    const builder = nextRows([{ id: 3 }]);

    await expect(getNewsEntryById(TENANT_ID, 3)).resolves.toEqual({ id: 3 });
    expect(builder.where).toHaveBeenCalledWith(tenantAndId);
    expect(builder.limit).toHaveBeenCalledWith(1);
  });

  it("returns null rather than undefined when nothing matches", async () => {
    nextRows([]);
    await expect(getNewsEntryById(TENANT_ID, 3)).resolves.toBeNull();
  });
});

describe("createNewsEntry", () => {
  it("stamps the tenant and defaults the entry to active", async () => {
    mockReturning.mockResolvedValue([{ id: 4 }]);

    await expect(createNewsEntry(TENANT_ID, { title: "T", content: "C" })).resolves.toEqual({
      id: 4,
    });

    const written = mockValues.mock.calls[0][0];
    expect(written).toMatchObject({
      institution_id: TENANT_ID,
      title: "T",
      content: "C",
      is_active: true,
    });
    expect(written.created_at).toBeInstanceOf(Date);
    expect(written.updated_at).toBeInstanceOf(Date);
  });

  it("keeps an explicit is_active: false", async () => {
    mockReturning.mockResolvedValue([{ id: 4 }]);

    await createNewsEntry(TENANT_ID, { title: "T", content: "C", is_active: false });

    expect(mockValues.mock.calls[0][0]).toMatchObject({ is_active: false });
  });

  it("returns null when the insert yields no row", async () => {
    mockReturning.mockResolvedValue([]);
    await expect(createNewsEntry(TENANT_ID, { title: "T", content: "C" })).resolves.toBeNull();
  });
});

describe("updateNewsEntry", () => {
  it("writes the given fields, bumps updated_at and stays tenant-scoped", async () => {
    mockReturning.mockResolvedValue([{ id: 3 }]);

    await expect(updateNewsEntry(TENANT_ID, 3, { title: "New" })).resolves.toEqual({ id: 3 });

    const payload = mockSet.mock.calls[0][0];
    expect(payload.title).toBe("New");
    expect(payload.updated_at).toBeInstanceOf(Date);
    expect(mockUpdateWhere).toHaveBeenCalledWith(tenantAndId);
  });

  it("writes an explicit null image_url through, so a cleared image is cleared", async () => {
    mockReturning.mockResolvedValue([{ id: 3 }]);

    await updateNewsEntry(TENANT_ID, 3, { image_url: null });

    expect(mockSet).toHaveBeenCalledWith(expect.objectContaining({ image_url: null }));
  });

  it("returns null when no row in the tenant matched", async () => {
    mockReturning.mockResolvedValue([]);
    await expect(updateNewsEntry(TENANT_ID, 3, { title: "New" })).resolves.toBeNull();
  });
});

describe("deleteNewsEntry", () => {
  it("deletes within the tenant and returns the removed row", async () => {
    mockReturning.mockResolvedValue([{ id: 3 }]);

    await expect(deleteNewsEntry(TENANT_ID, 3)).resolves.toEqual({ id: 3 });
    expect(mockDeleteWhere).toHaveBeenCalledWith(tenantAndId);
  });

  it("returns null when nothing was deleted", async () => {
    mockReturning.mockResolvedValue([]);
    await expect(deleteNewsEntry(TENANT_ID, 3)).resolves.toBeNull();
  });
});
