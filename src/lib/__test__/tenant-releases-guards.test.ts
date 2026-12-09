// Every current role holds VIEW_SHIPMENTS and CREATE_RELEASE, so the release service's
// permission refusals are only reachable with the authz checks stubbed. They are the
// backstop for the tenant release flow: if the matrix ever narrows, these must still refuse.
jest.mock("@/auth", () => ({
  auth: jest.fn(),
}));

jest.mock("@/lib/db", () => ({
  db: {},
}));

jest.mock("@/lib/tenant", () => {
  const actual = jest.requireActual("@/lib/tenant");
  return { ...actual, resolveTenantBySlug: jest.fn() };
});

jest.mock("@/lib/authz", () => {
  const actual = jest.requireActual("@/lib/authz");
  return {
    ...actual,
    canReadShipment: jest.fn(() => false),
    canCreateRelease: jest.fn(() => false),
  };
});

jest.mock("@/lib/queries/releases", () => ({
  RELEASE_ERRORS: {},
  listInstitutionReleases: jest.fn(),
  getReleaseEventWithItems: jest.fn(),
  updateReleaseEventItems: jest.fn(),
  deleteReleaseEvent: jest.fn(),
  createInFlightForRelease: jest.fn(),
  updateInFlightQuantity: jest.fn(),
  deleteInFlightRow: jest.fn(),
}));

import { auth } from "@/auth";
import * as releaseQueries from "@/lib/queries/releases";
import {
  createTenantReleaseInFlight,
  deleteTenantInFlight,
  deleteTenantRelease,
  getTenantReleaseById,
  getTenantReleases,
  updateTenantInFlight,
  updateTenantRelease,
} from "@/lib/services/tenant-releases";
import { resolveTenantBySlug } from "@/lib/tenant";

const SLUG = "butterfly-house";

beforeEach(() => {
  jest.clearAllMocks();
  (auth as jest.Mock).mockResolvedValue({
    user: { id: "11", role: "EMPLOYEE", institutionId: 7 },
    expires: new Date(Date.now() + 60_000).toISOString(),
  });
});

describe("tenant release service permission refusals", () => {
  it("refuses both reads without VIEW_SHIPMENTS", async () => {
    await expect(getTenantReleases({ slug: SLUG })).rejects.toThrow("FORBIDDEN");
    await expect(getTenantReleaseById({ slug: SLUG, releaseId: 5 })).rejects.toThrow("FORBIDDEN");

    expect(releaseQueries.listInstitutionReleases).not.toHaveBeenCalled();
    expect(releaseQueries.getReleaseEventWithItems).not.toHaveBeenCalled();
  });

  it("refuses every mutation without CREATE_RELEASE, before resolving the tenant", async () => {
    await expect(updateTenantRelease({ slug: SLUG, releaseId: 5, items: [] })).rejects.toThrow(
      "FORBIDDEN",
    );
    await expect(
      deleteTenantRelease({
        slug: SLUG,
        releaseId: 5,
        expected_items: [],
        expected_losses: [],
        clamp_confirmations: [],
      }),
    ).rejects.toThrow("FORBIDDEN");
    await expect(
      createTenantReleaseInFlight({
        slug: SLUG,
        releaseId: 5,
        shipment_item_id: 1,
        quantity: 1,
      }),
    ).rejects.toThrow("FORBIDDEN");
    await expect(updateTenantInFlight({ slug: SLUG, inFlightId: 8, quantity: 1 })).rejects.toThrow(
      "FORBIDDEN",
    );
    await expect(
      deleteTenantInFlight({
        slug: SLUG,
        inFlightId: 8,
        expected_quantity: 1,
        expected_good_emergence: 1,
      }),
    ).rejects.toThrow("FORBIDDEN");

    expect(resolveTenantBySlug).not.toHaveBeenCalled();
    expect(releaseQueries.updateReleaseEventItems).not.toHaveBeenCalled();
    expect(releaseQueries.deleteReleaseEvent).not.toHaveBeenCalled();
    expect(releaseQueries.createInFlightForRelease).not.toHaveBeenCalled();
    expect(releaseQueries.updateInFlightQuantity).not.toHaveBeenCalled();
    expect(releaseQueries.deleteInFlightRow).not.toHaveBeenCalled();
  });
});
