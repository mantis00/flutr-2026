import { ROUTES } from "@/lib/routes";

describe("platform routes", () => {
  it("builds institution paths from an id of either type", () => {
    expect(ROUTES.admin.institutionById(12)).toBe("/admin/institutions/12");
    expect(ROUTES.admin.institutionById("12")).toBe("/admin/institutions/12");
    expect(ROUTES.admin.institutionShipmentsApi(12)).toBe(
      "/api/platform/institutions/12/shipments",
    );
    expect(ROUTES.admin.institutionImportPreview(12)).toBe(
      "/api/platform/institutions/12/shipments/import/preview",
    );
    expect(ROUTES.admin.institutionImportCommit(12)).toBe(
      "/api/platform/institutions/12/shipments/import/commit",
    );
  });

  it("defaults the platform export to xlsx and omits an unset range", () => {
    expect(ROUTES.admin.institutionExportApi(12)).toBe(
      "/api/platform/institutions/12/shipments/export?format=xlsx",
    );
    expect(ROUTES.admin.institutionExportApi(12, "csv")).toBe(
      "/api/platform/institutions/12/shipments/export?format=csv",
    );
    expect(ROUTES.admin.institutionExportApi(12, "csv", {})).toBe(
      "/api/platform/institutions/12/shipments/export?format=csv",
    );
  });

  it("carries only the range bounds that are set", () => {
    expect(ROUTES.admin.institutionExportApi(12, "xlsx", { from: "2024-01-01" })).toBe(
      "/api/platform/institutions/12/shipments/export?format=xlsx&from=2024-01-01",
    );
    expect(ROUTES.admin.institutionExportApi(12, "xlsx", { to: "2024-12-31" })).toBe(
      "/api/platform/institutions/12/shipments/export?format=xlsx&to=2024-12-31",
    );
    expect(
      ROUTES.admin.institutionExportApi(12, "csv", { from: "2024-01-01", to: "2024-12-31" }),
    ).toBe(
      "/api/platform/institutions/12/shipments/export?format=csv&from=2024-01-01&to=2024-12-31",
    );
  });
});

describe("tenant routes", () => {
  const slug = "butterfly-house";

  it("prefixes every tenant page with the institution slug", () => {
    expect(ROUTES.tenant.dashboard(slug)).toBe("/butterfly-house/dashboard");
    expect(ROUTES.tenant.organization(slug)).toBe("/butterfly-house/organization");
    expect(ROUTES.tenant.shipments(slug)).toBe("/butterfly-house/shipments");
    expect(ROUTES.tenant.shipmentAdd(slug)).toBe("/butterfly-house/shipments/add");
    expect(ROUTES.tenant.butterflies(slug)).toBe("/butterfly-house/butterflies");
    expect(ROUTES.tenant.news(slug)).toBe("/butterfly-house/news");
    expect(ROUTES.tenant.guides(slug)).toBe("/butterfly-house/guides");
    expect(ROUTES.tenant.guideBySlug(slug, "shipments")).toBe("/butterfly-house/guides/shipments");
  });

  it("builds the shipment and release paths", () => {
    expect(ROUTES.tenant.shipmentById(slug, 4)).toBe("/butterfly-house/shipments/4");
    expect(ROUTES.tenant.shipmentReleaseNew(slug, 4)).toBe(
      "/butterfly-house/shipments/4/release/new",
    );
    expect(ROUTES.tenant.shipmentReleaseEdit(slug, 4, 9)).toBe(
      "/butterfly-house/shipments/4/release/9/edit",
    );
  });

  it("builds the tenant API paths", () => {
    expect(ROUTES.tenant.speciesOverrideApi(5)).toBe("/api/tenant/species/5");
    expect(ROUTES.tenant.newsEntryApi("5")).toBe("/api/tenant/news/5");
  });

  it("defaults the tenant export to xlsx and carries only the bounds that are set", () => {
    expect(ROUTES.tenant.shipmentExportApi()).toBe("/api/tenant/shipments/export?format=xlsx");
    expect(ROUTES.tenant.shipmentExportApi("csv")).toBe("/api/tenant/shipments/export?format=csv");
    expect(ROUTES.tenant.shipmentExportApi("csv", { from: "2024-01-01" })).toBe(
      "/api/tenant/shipments/export?format=csv&from=2024-01-01",
    );
    expect(ROUTES.tenant.shipmentExportApi("xlsx", { from: "2024-01-01", to: "2024-12-31" })).toBe(
      "/api/tenant/shipments/export?format=xlsx&from=2024-01-01&to=2024-12-31",
    );
  });

  it("escapes a slug that would otherwise break the query string", () => {
    expect(ROUTES.tenant.shipmentExportApi("xlsx", { from: "2024 01 01" })).toBe(
      "/api/tenant/shipments/export?format=xlsx&from=2024+01+01",
    );
  });
});
