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

jest.mock("@/lib/queries/users", () => ({
  listUsersForTenant: jest.fn(),
  createUser: jest.fn(),
  updateUserForTenant: jest.fn(),
  deleteUserForTenant: jest.fn(),
  getUserByIdForTenant: jest.fn(),
  countUsersForTenant: jest.fn(),
}));

jest.mock("@/lib/queries/institution", () => ({
  updateInstitutionById: jest.fn(),
  getTenantInstitution: jest.fn(),
  updateTenantInstitution: jest.fn(),
}));

jest.mock("@/lib/queries/news", () => ({
  listNewsForTenant: jest.fn(),
  getNewsEntryById: jest.fn(),
  createNewsEntry: jest.fn(),
  updateNewsEntry: jest.fn(),
  deleteNewsEntry: jest.fn(),
}));

jest.mock("@/lib/queries/species", () => ({
  listSpeciesForTenant: jest.fn(),
  getSpeciesById: jest.fn(),
  upsertSpeciesOverride: jest.fn(),
}));

jest.mock("@/lib/queries/releases", () => ({
  RELEASE_ERRORS: { INSUFFICIENT_QUANTITY: "INSUFFICIENT_QUANTITY" },
  listInstitutionReleases: jest.fn(),
  getReleaseEventWithItems: jest.fn(),
  updateReleaseEventItems: jest.fn(),
  deleteReleaseEvent: jest.fn(),
  createInFlightForRelease: jest.fn(),
  updateInFlightQuantity: jest.fn(),
  deleteInFlightRow: jest.fn(),
}));

jest.mock("@/lib/wingspan/client", () => ({
  attachImagesCamel: jest.fn(),
}));

import { auth } from "@/auth";
import type { UserRole } from "@/lib/authz";
import * as institutionQueries from "@/lib/queries/institution";
import * as newsQueries from "@/lib/queries/news";
import * as releaseQueries from "@/lib/queries/releases";
import * as speciesQueries from "@/lib/queries/species";
import * as userQueries from "@/lib/queries/users";
import {
  viewTenantInstitutionService,
  updateTenantInstitutionService,
} from "@/lib/services/tenant-institution";
import {
  getTenantNews,
  createTenantNews,
  updateTenantNewsEntry,
  deleteTenantNewsEntry,
} from "@/lib/services/tenant-news";
import {
  getTenantReleases,
  getTenantReleaseById,
  updateTenantRelease,
  deleteTenantRelease,
  createTenantReleaseInFlight,
  updateTenantInFlight,
  deleteTenantInFlight,
} from "@/lib/services/tenant-releases";
import { getTenantSpecies, updateTenantSpeciesOverride } from "@/lib/services/tenant-species";
import {
  getTenantUsers,
  getTenantUserById,
  createTenantUser,
  updateTenantUser,
  deleteTenantUser,
} from "@/lib/services/tenant-users";
import { resolveTenantBySlug, TENANT_ERRORS } from "@/lib/tenant";
import { attachImagesCamel } from "@/lib/wingspan/client";

const mockAuth = auth as jest.Mock;
const mockResolveTenantBySlug = resolveTenantBySlug as jest.Mock;

const SLUG = "butterfly-house";
const TENANT_ID = 7;

function signIn(role: UserRole, institutionId: number | null = TENANT_ID, name?: string) {
  mockAuth.mockResolvedValue({
    user: { id: "11", role, institutionId, name },
    expires: new Date(Date.now() + 60_000).toISOString(),
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockResolveTenantBySlug.mockResolvedValue(TENANT_ID);
});

describe("tenant users service", () => {
  it("rejects EMPLOYEE on every entry point (no MANAGE_USERS permission)", async () => {
    signIn("EMPLOYEE");

    await expect(getTenantUsers({ slug: SLUG })).rejects.toThrow("FORBIDDEN");
    await expect(getTenantUserById({ slug: SLUG, userId: 2 })).rejects.toThrow("FORBIDDEN");
    await expect(
      createTenantUser({ slug: SLUG, name: "A", email: "a@b.c", password: "pw" }),
    ).rejects.toThrow("FORBIDDEN");
    await expect(updateTenantUser({ slug: SLUG, userId: 2, name: "A" })).rejects.toThrow(
      "FORBIDDEN",
    );
    await expect(deleteTenantUser({ slug: SLUG, userId: 2 })).rejects.toThrow("FORBIDDEN");

    expect(mockResolveTenantBySlug).not.toHaveBeenCalled();
  });

  it("rejects an unauthenticated caller before touching the tenant", async () => {
    mockAuth.mockResolvedValue(null);

    await expect(getTenantUsers({ slug: SLUG })).rejects.toThrow("UNAUTHORIZED");
    expect(mockResolveTenantBySlug).not.toHaveBeenCalled();
  });

  it("lists users scoped to the resolved tenant", async () => {
    signIn("ADMIN");
    const rows = [{ id: 1 }];
    (userQueries.listUsersForTenant as jest.Mock).mockResolvedValue(rows);

    await expect(getTenantUsers({ slug: SLUG })).resolves.toBe(rows);
    expect(mockResolveTenantBySlug).toHaveBeenCalledWith(
      expect.objectContaining({ role: "ADMIN" }),
      SLUG,
    );
    expect(userQueries.listUsersForTenant).toHaveBeenCalledWith(
      TENANT_ID,
      expect.objectContaining({ id: "11" }),
    );
  });

  it("returns null (not FORBIDDEN) when the target user is outside the tenant", async () => {
    signIn("ADMIN");
    (userQueries.getUserByIdForTenant as jest.Mock).mockResolvedValue(null);

    await expect(getTenantUserById({ slug: SLUG, userId: 2 })).resolves.toBeNull();
    await expect(updateTenantUser({ slug: SLUG, userId: 2, name: "A" })).resolves.toBeNull();
    await expect(deleteTenantUser({ slug: SLUG, userId: 2 })).resolves.toBeNull();
  });

  it("refuses to read, modify or delete a user ranked above the actor", async () => {
    signIn("ADMIN");
    (userQueries.getUserByIdForTenant as jest.Mock).mockResolvedValue({
      id: 2,
      role: "SUPERUSER",
      institutionId: TENANT_ID,
    });

    await expect(getTenantUserById({ slug: SLUG, userId: 2 })).rejects.toThrow("FORBIDDEN");
    await expect(updateTenantUser({ slug: SLUG, userId: 2, name: "A" })).rejects.toThrow(
      "FORBIDDEN",
    );
    await expect(deleteTenantUser({ slug: SLUG, userId: 2 })).rejects.toThrow("FORBIDDEN");
    expect(userQueries.updateUserForTenant).not.toHaveBeenCalled();
    expect(userQueries.deleteUserForTenant).not.toHaveBeenCalled();
  });

  it("refuses to delete a peer of equal rank (canDeleteUser needs strictly higher)", async () => {
    signIn("ADMIN");
    (userQueries.getUserByIdForTenant as jest.Mock).mockResolvedValue({
      id: 2,
      role: "ADMIN",
      institutionId: TENANT_ID,
    });

    await expect(deleteTenantUser({ slug: SLUG, userId: 2 })).rejects.toThrow("FORBIDDEN");
    // ...but an equal-rank peer can still be edited.
    (userQueries.updateUserForTenant as jest.Mock).mockResolvedValue({ id: 2 });
    await expect(updateTenantUser({ slug: SLUG, userId: 2, name: "A" })).resolves.toEqual({
      id: 2,
    });
  });

  it("passes only the update payload through, dropping slug and userId", async () => {
    signIn("ADMIN");
    (userQueries.getUserByIdForTenant as jest.Mock).mockResolvedValue({
      id: 2,
      role: "EMPLOYEE",
      institutionId: TENANT_ID,
    });
    (userQueries.updateUserForTenant as jest.Mock).mockResolvedValue({ id: 2 });

    await updateTenantUser({ slug: SLUG, userId: 2, name: "New", role: "EMPLOYEE" });

    expect(userQueries.updateUserForTenant).toHaveBeenCalledWith(
      2,
      TENANT_ID,
      expect.objectContaining({ id: "11" }),
      { name: "New", role: "EMPLOYEE" },
    );
  });

  it("deletes through the tenant-scoped query", async () => {
    signIn("ADMIN");
    (userQueries.getUserByIdForTenant as jest.Mock).mockResolvedValue({
      id: 2,
      role: "EMPLOYEE",
      institutionId: TENANT_ID,
    });
    (userQueries.deleteUserForTenant as jest.Mock).mockResolvedValue(true);

    await expect(deleteTenantUser({ slug: SLUG, userId: 2 })).resolves.toBe(true);
    expect(userQueries.deleteUserForTenant).toHaveBeenCalledWith(
      2,
      TENANT_ID,
      expect.objectContaining({ id: "11" }),
    );
  });

  describe("createTenantUser", () => {
    beforeEach(() => {
      (userQueries.createUser as jest.Mock).mockResolvedValue({ id: 3 });
      (userQueries.countUsersForTenant as jest.Mock).mockResolvedValue(5);
    });

    it("defaults the role to EMPLOYEE and strips the slug", async () => {
      signIn("ADMIN");

      await expect(
        createTenantUser({ slug: SLUG, name: "A", email: "a@b.c", password: "pw" }),
      ).resolves.toEqual({ id: 3 });

      expect(userQueries.createUser).toHaveBeenCalledWith(TENANT_ID, {
        name: "A",
        email: "a@b.c",
        password: "pw",
      });
    });

    it("refuses a role above the actor", async () => {
      signIn("ADMIN");

      await expect(
        createTenantUser({
          slug: SLUG,
          name: "A",
          email: "a@b.c",
          password: "pw",
          role: "SUPERUSER",
        }),
      ).rejects.toThrow("FORBIDDEN");
      expect(userQueries.createUser).not.toHaveBeenCalled();
    });

    it("activates the institution's public site when it gains its first user", async () => {
      signIn("SUPERUSER", null);
      (userQueries.countUsersForTenant as jest.Mock).mockResolvedValue(1);

      await createTenantUser({ slug: SLUG, name: "A", email: "a@b.c", password: "pw" });

      expect(institutionQueries.updateInstitutionById).toHaveBeenCalledWith(TENANT_ID, {
        stats_active: true,
      });
    });

    it("leaves stats_active alone when the institution already has users", async () => {
      signIn("ADMIN");

      await createTenantUser({ slug: SLUG, name: "A", email: "a@b.c", password: "pw" });

      expect(institutionQueries.updateInstitutionById).not.toHaveBeenCalled();
    });
  });
});

describe("tenant news service", () => {
  it("rejects EMPLOYEE (news is part of the institution profile)", async () => {
    signIn("EMPLOYEE");

    await expect(getTenantNews({ slug: SLUG })).rejects.toThrow("FORBIDDEN");
    await expect(createTenantNews({ slug: SLUG, title: "T", content: "C" })).rejects.toThrow(
      "FORBIDDEN",
    );
    await expect(updateTenantNewsEntry({ slug: SLUG, id: 1, title: "T" })).rejects.toThrow(
      "FORBIDDEN",
    );
    await expect(deleteTenantNewsEntry({ slug: SLUG, id: 1 })).rejects.toThrow("FORBIDDEN");
    expect(mockResolveTenantBySlug).not.toHaveBeenCalled();
  });

  it("lists and creates against the resolved tenant", async () => {
    signIn("ADMIN");
    (newsQueries.listNewsForTenant as jest.Mock).mockResolvedValue([{ id: 1 }]);
    (newsQueries.createNewsEntry as jest.Mock).mockResolvedValue({ id: 2 });

    await expect(getTenantNews({ slug: SLUG })).resolves.toEqual([{ id: 1 }]);
    expect(newsQueries.listNewsForTenant).toHaveBeenCalledWith(TENANT_ID);

    await expect(createTenantNews({ slug: SLUG, title: "T", content: "C" })).resolves.toEqual({
      id: 2,
    });
    expect(newsQueries.createNewsEntry).toHaveBeenCalledWith(TENANT_ID, {
      title: "T",
      content: "C",
    });
  });

  it("throws NOT_FOUND when the entry does not belong to the tenant", async () => {
    signIn("ADMIN");
    (newsQueries.getNewsEntryById as jest.Mock).mockResolvedValue(null);

    await expect(updateTenantNewsEntry({ slug: SLUG, id: 1, title: "T" })).rejects.toThrow(
      "NOT_FOUND",
    );
    await expect(deleteTenantNewsEntry({ slug: SLUG, id: 1 })).rejects.toThrow("NOT_FOUND");
    expect(newsQueries.updateNewsEntry).not.toHaveBeenCalled();
    expect(newsQueries.deleteNewsEntry).not.toHaveBeenCalled();
  });

  it("throws NOT_FOUND when the write itself matches no row", async () => {
    signIn("ADMIN");
    (newsQueries.getNewsEntryById as jest.Mock).mockResolvedValue({ id: 1 });
    (newsQueries.updateNewsEntry as jest.Mock).mockResolvedValue(null);
    (newsQueries.deleteNewsEntry as jest.Mock).mockResolvedValue(null);

    await expect(updateTenantNewsEntry({ slug: SLUG, id: 1, title: "T" })).rejects.toThrow(
      "NOT_FOUND",
    );
    await expect(deleteTenantNewsEntry({ slug: SLUG, id: 1 })).rejects.toThrow("NOT_FOUND");
  });

  it("updates and deletes an existing entry", async () => {
    signIn("ADMIN");
    (newsQueries.getNewsEntryById as jest.Mock).mockResolvedValue({ id: 1 });
    (newsQueries.updateNewsEntry as jest.Mock).mockResolvedValue({ id: 1, title: "T" });
    (newsQueries.deleteNewsEntry as jest.Mock).mockResolvedValue({ id: 1 });

    await expect(updateTenantNewsEntry({ slug: SLUG, id: 1, title: "T" })).resolves.toEqual({
      id: 1,
      title: "T",
    });
    expect(newsQueries.updateNewsEntry).toHaveBeenCalledWith(TENANT_ID, 1, { title: "T" });

    await expect(deleteTenantNewsEntry({ slug: SLUG, id: 1 })).resolves.toEqual({ id: 1 });
    expect(newsQueries.deleteNewsEntry).toHaveBeenCalledWith(TENANT_ID, 1);
  });
});

describe("tenant species service", () => {
  it("lets any role read the carried species, with imagery attached", async () => {
    signIn("EMPLOYEE");
    const rows = [{ id: 1, scientificName: "Danaus plexippus" }];
    const withImages = [{ ...rows[0], images: [] }];
    (speciesQueries.listSpeciesForTenant as jest.Mock).mockResolvedValue(rows);
    (attachImagesCamel as jest.Mock).mockResolvedValue(withImages);

    await expect(getTenantSpecies({ slug: SLUG })).resolves.toBe(withImages);
    expect(speciesQueries.listSpeciesForTenant).toHaveBeenCalledWith(TENANT_ID);
    expect(attachImagesCamel).toHaveBeenCalledWith(rows);
  });

  it("upserts an override for a species that exists", async () => {
    signIn("EMPLOYEE");
    (speciesQueries.getSpeciesById as jest.Mock).mockResolvedValue({ id: 4 });
    (speciesQueries.upsertSpeciesOverride as jest.Mock).mockResolvedValue({ id: 9 });

    await expect(
      updateTenantSpeciesOverride({ slug: SLUG, speciesId: 4, common_name_override: "Monarch" }),
    ).resolves.toEqual({ id: 9 });

    expect(speciesQueries.upsertSpeciesOverride).toHaveBeenCalledWith(TENANT_ID, 4, {
      common_name_override: "Monarch",
    });
  });

  it("throws NOT_FOUND for a species missing from the global catalog", async () => {
    signIn("ADMIN");
    (speciesQueries.getSpeciesById as jest.Mock).mockResolvedValue(null);

    await expect(
      updateTenantSpeciesOverride({ slug: SLUG, speciesId: 4, lifespan_override: 10 }),
    ).rejects.toThrow("NOT_FOUND");
    expect(speciesQueries.upsertSpeciesOverride).not.toHaveBeenCalled();
  });

  it("rejects an unauthenticated caller", async () => {
    mockAuth.mockResolvedValue(null);

    await expect(getTenantSpecies({ slug: SLUG })).rejects.toThrow("UNAUTHORIZED");
    await expect(
      updateTenantSpeciesOverride({ slug: SLUG, speciesId: 4, lifespan_override: 10 }),
    ).rejects.toThrow("UNAUTHORIZED");
  });
});

describe("tenant institution service", () => {
  it("lets any authenticated role read the profile", async () => {
    signIn("EMPLOYEE");
    (institutionQueries.getTenantInstitution as jest.Mock).mockResolvedValue({ id: TENANT_ID });

    await expect(viewTenantInstitutionService(SLUG)).resolves.toEqual({ id: TENANT_ID });
    expect(mockAuth).toHaveBeenCalledTimes(1);
  });

  it("skips the auth round-trip when the caller is already resolved", async () => {
    (institutionQueries.getTenantInstitution as jest.Mock).mockResolvedValue({ id: TENANT_ID });
    const caller = { id: "11", role: "EMPLOYEE" as const, institutionId: TENANT_ID };

    await expect(viewTenantInstitutionService(SLUG, caller)).resolves.toEqual({ id: TENANT_ID });
    expect(mockAuth).not.toHaveBeenCalled();
    expect(mockResolveTenantBySlug).toHaveBeenCalledWith(caller, SLUG);
  });

  it("throws INSTITUTION_NOT_FOUND when the read comes back empty", async () => {
    signIn("ADMIN");
    (institutionQueries.getTenantInstitution as jest.Mock).mockResolvedValue(null);

    await expect(viewTenantInstitutionService(SLUG)).rejects.toThrow(
      TENANT_ERRORS.INSTITUTION_NOT_FOUND,
    );
  });

  it("rejects an EMPLOYEE write but allows an ADMIN one", async () => {
    signIn("EMPLOYEE");
    await expect(updateTenantInstitutionService(SLUG, { name: "X" })).rejects.toThrow(
      TENANT_ERRORS.FORBIDDEN_CROSS_TENANT_ACCESS,
    );
    expect(institutionQueries.updateTenantInstitution).not.toHaveBeenCalled();

    signIn("ADMIN");
    (institutionQueries.updateTenantInstitution as jest.Mock).mockResolvedValue({ id: TENANT_ID });
    await expect(updateTenantInstitutionService(SLUG, { name: "X" })).resolves.toEqual({
      id: TENANT_ID,
    });
    expect(institutionQueries.updateTenantInstitution).toHaveBeenCalledWith(TENANT_ID, {
      name: "X",
    });
  });

  it("throws INSTITUTION_NOT_FOUND when the write matches no row", async () => {
    signIn("ADMIN");
    (institutionQueries.updateTenantInstitution as jest.Mock).mockResolvedValue(null);

    await expect(updateTenantInstitutionService(SLUG, { name: "X" })).rejects.toThrow(
      TENANT_ERRORS.INSTITUTION_NOT_FOUND,
    );
  });
});

describe("tenant releases service", () => {
  it("defaults list pagination to page 1 / 50 per page", async () => {
    signIn("EMPLOYEE");
    (releaseQueries.listInstitutionReleases as jest.Mock).mockResolvedValue([]);

    await getTenantReleases({ slug: SLUG });
    expect(releaseQueries.listInstitutionReleases).toHaveBeenCalledWith(TENANT_ID, 1, 50);

    await getTenantReleases({ slug: SLUG, page: 3, limit: 10 });
    expect(releaseQueries.listInstitutionReleases).toHaveBeenLastCalledWith(TENANT_ID, 3, 10);
  });

  it("reads a single release event through the tenant", async () => {
    signIn("EMPLOYEE");
    (releaseQueries.getReleaseEventWithItems as jest.Mock).mockResolvedValue({ id: 5 });

    await expect(getTenantReleaseById({ slug: SLUG, releaseId: 5 })).resolves.toEqual({ id: 5 });
    expect(releaseQueries.getReleaseEventWithItems).toHaveBeenCalledWith(TENANT_ID, 5);
  });

  it("strips slug and id from every mutation payload", async () => {
    signIn("EMPLOYEE");

    await updateTenantRelease({ slug: SLUG, releaseId: 5, items: [] });
    expect(releaseQueries.updateReleaseEventItems).toHaveBeenCalledWith(TENANT_ID, 5, {
      items: [],
    });

    await deleteTenantRelease({
      slug: SLUG,
      releaseId: 5,
      expected_items: [],
      expected_losses: [],
      clamp_confirmations: [],
    });
    expect(releaseQueries.deleteReleaseEvent).toHaveBeenCalledWith(TENANT_ID, 5, {
      expected_items: [],
      expected_losses: [],
      clamp_confirmations: [],
    });

    await createTenantReleaseInFlight({
      slug: SLUG,
      releaseId: 5,
      shipment_item_id: 2,
      quantity: 4,
    });
    expect(releaseQueries.createInFlightForRelease).toHaveBeenCalledWith(TENANT_ID, 5, {
      shipment_item_id: 2,
      quantity: 4,
    });

    await updateTenantInFlight({ slug: SLUG, inFlightId: 8, quantity: 2 });
    expect(releaseQueries.updateInFlightQuantity).toHaveBeenCalledWith(TENANT_ID, 8, {
      quantity: 2,
    });

    await deleteTenantInFlight({
      slug: SLUG,
      inFlightId: 8,
      expected_quantity: 2,
      expected_good_emergence: 4,
    });
    expect(releaseQueries.deleteInFlightRow).toHaveBeenCalledWith(TENANT_ID, 8, {
      expected_quantity: 2,
      expected_good_emergence: 4,
    });
  });

  it("rejects an unauthenticated caller on reads and writes alike", async () => {
    mockAuth.mockResolvedValue(null);

    await expect(getTenantReleases({ slug: SLUG })).rejects.toThrow("UNAUTHORIZED");
    await expect(getTenantReleaseById({ slug: SLUG, releaseId: 5 })).rejects.toThrow(
      "UNAUTHORIZED",
    );
    await expect(updateTenantRelease({ slug: SLUG, releaseId: 5, items: [] })).rejects.toThrow(
      "UNAUTHORIZED",
    );
    await expect(
      deleteTenantRelease({
        slug: SLUG,
        releaseId: 5,
        expected_items: [],
        expected_losses: [],
        clamp_confirmations: [],
      }),
    ).rejects.toThrow("UNAUTHORIZED");
    await expect(
      createTenantReleaseInFlight({ slug: SLUG, releaseId: 5, shipment_item_id: 1, quantity: 1 }),
    ).rejects.toThrow("UNAUTHORIZED");
    await expect(updateTenantInFlight({ slug: SLUG, inFlightId: 8, quantity: 1 })).rejects.toThrow(
      "UNAUTHORIZED",
    );
    await expect(
      deleteTenantInFlight({
        slug: SLUG,
        inFlightId: 8,
        expected_quantity: 1,
        expected_good_emergence: 1,
      }),
    ).rejects.toThrow("UNAUTHORIZED");

    expect(mockResolveTenantBySlug).not.toHaveBeenCalled();
  });

  it("propagates a cross-tenant refusal from slug resolution", async () => {
    signIn("ADMIN", 99);
    mockResolveTenantBySlug.mockRejectedValue(
      new Error(TENANT_ERRORS.FORBIDDEN_CROSS_TENANT_ACCESS),
    );

    await expect(getTenantReleases({ slug: SLUG })).rejects.toThrow(
      TENANT_ERRORS.FORBIDDEN_CROSS_TENANT_ACCESS,
    );
    expect(releaseQueries.listInstitutionReleases).not.toHaveBeenCalled();
  });
});
