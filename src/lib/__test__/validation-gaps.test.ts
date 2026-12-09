import { NextRequest } from "next/server";

import { deleteReleaseEventSchema } from "@/lib/validation/releases";
import { requireValidBody } from "@/lib/validation/request";
import { parseJsonBody } from "@/lib/validation/shared";
import { createShipmentBodySchema, updateShipmentBodySchema } from "@/lib/validation/shipments";
import { updateSpeciesBodySchema } from "@/lib/validation/species";
import { createSupplierBodySchema } from "@/lib/validation/suppliers";
import { z } from "zod";

function messages(error: z.ZodError) {
  return error.issues.map((issue) => issue.message);
}

function jsonRequest(body: string) {
  return new NextRequest("http://localhost/api/tenant/shipments", {
    method: "POST",
    body,
    headers: { "content-type": "application/json" },
  });
}

describe("supplier website validation", () => {
  it("accepts a bare domain and a full URL", () => {
    for (const website_url of ["example.com", "https://example.com/path"]) {
      expect(
        createSupplierBodySchema.safeParse({
          name: "N",
          code: "C",
          country: "CR",
          website_url,
        }).success,
      ).toBe(true);
    }
  });

  it("trims a padded value before validating it", () => {
    const result = createSupplierBodySchema.safeParse({
      name: "N",
      code: "C",
      country: "CR",
      website_url: "  example.com  ",
    });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.website_url).toBe("example.com");
  });

  it("rejects an empty value or one containing inner whitespace", () => {
    for (const website_url of ["", "exa mple.com"]) {
      const result = createSupplierBodySchema.safeParse({
        name: "N",
        code: "C",
        country: "CR",
        website_url,
      });
      expect(result.success).toBe(false);
    }
  });

  it("rejects a value that is not a URL at all, and a hostname with no dot", () => {
    for (const website_url of ["http://", "localhost", "https://localhost"]) {
      const result = createSupplierBodySchema.safeParse({
        name: "N",
        code: "C",
        country: "CR",
        website_url,
      });
      expect(result.success).toBe(false);
      if (!result.success) expect(messages(result.error)).toContain("Enter a valid website");
    }
  });
});

describe("species update validation", () => {
  it("strips HTML from the free-text fields", () => {
    const result = updateSpeciesBodySchema.safeParse({
      description: "<b>Bold</b> wings",
      host_plant: "<i>Asclepias</i>",
      habitat: "<script>alert(1)</script>Meadow",
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.description).not.toContain("<");
      expect(result.data.host_plant).not.toContain("<");
      expect(result.data.habitat).not.toContain("<");
    }
  });

  it("rejects an empty patch body", () => {
    expect(updateSpeciesBodySchema.safeParse({}).success).toBe(false);
  });
});

describe("shipment create validation", () => {
  const base = {
    supplier_code: "EBN",
    shipment_date: "2024-05-01",
    arrival_date: "2024-05-03",
  };

  const item = (butterfly_species_id: number) => ({
    butterfly_species_id,
    number_received: 10,
  });

  it("rejects the same species twice in one shipment", () => {
    const result = createShipmentBodySchema.safeParse({
      ...base,
      items: [item(4), item(4)],
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(messages(result.error)).toContain("Butterfly species must be unique per shipment");
    }
  });

  it("accepts distinct species", () => {
    expect(createShipmentBodySchema.safeParse({ ...base, items: [item(4), item(5)] }).success).toBe(
      true,
    );
  });
});

describe("shipment update validation", () => {
  it("rejects an arrival date before the shipment date", () => {
    const result = updateShipmentBodySchema.safeParse({
      shipment_date: "2024-05-03",
      arrival_date: "2024-05-01",
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(messages(result.error)).toContain("Arrival date must be on or after shipment date");
    }
  });

  it("accepts equal dates and a later arrival", () => {
    expect(
      updateShipmentBodySchema.safeParse({
        shipment_date: "2024-05-01",
        arrival_date: "2024-05-01",
      }).success,
    ).toBe(true);
    expect(
      updateShipmentBodySchema.safeParse({
        shipment_date: "2024-05-01",
        arrival_date: "2024-05-02",
      }).success,
    ).toBe(true);
  });

  it("does not compare dates when only one of them is supplied", () => {
    expect(updateShipmentBodySchema.safeParse({ arrival_date: "2024-01-01" }).success).toBe(true);
  });
});

describe("release concurrency guards", () => {
  const lossRow = (shipment_item_id: number) => ({
    shipment_item_id,
    damaged_in_transit: 0,
    diseased_in_transit: 0,
    parasite: 0,
    non_emergence: 0,
    poor_emergence: 0,
  });

  it("rejects a duplicated shipment item in expected_items, naming its index", () => {
    const result = deleteReleaseEventSchema.safeParse({
      expected_items: [
        { shipment_item_id: 1, quantity: 2 },
        { shipment_item_id: 1, quantity: 3 },
      ],
      expected_losses: [],
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(messages(result.error)).toContain("Shipment items must be unique in expected_items");
      expect(result.error.issues[0].path).toEqual(["expected_items", 1, "shipment_item_id"]);
    }
  });

  it("rejects a duplicated shipment item in expected_losses", () => {
    const result = deleteReleaseEventSchema.safeParse({
      expected_items: [],
      expected_losses: [lossRow(1), lossRow(1)],
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(messages(result.error)).toContain("Shipment items must be unique in expected_losses");
    }
  });

  it("accepts distinct shipment items", () => {
    expect(
      deleteReleaseEventSchema.safeParse({
        expected_items: [
          { shipment_item_id: 1, quantity: 2 },
          { shipment_item_id: 2, quantity: 3 },
        ],
        expected_losses: [lossRow(1), lossRow(2)],
      }).success,
    ).toBe(true);
  });
});

describe("request body parsing", () => {
  const schema = z.object({ name: z.string() }).strict();

  it("reports malformed JSON separately from a validation failure", async () => {
    await expect(parseJsonBody(jsonRequest("{not json"), schema)).resolves.toEqual({
      success: false,
      type: "invalid_json",
    });

    const invalid = await parseJsonBody(jsonRequest('{"name":1}'), schema);
    expect(invalid).toMatchObject({ success: false, type: "validation_error" });
  });

  it("returns the parsed data on success", async () => {
    await expect(parseJsonBody(jsonRequest('{"name":"Ada"}'), schema)).resolves.toEqual({
      success: true,
      data: { name: "Ada" },
    });
  });

  it("maps malformed JSON to a 400 with a distinct message", async () => {
    const result = await requireValidBody(jsonRequest("{not json"), schema);

    expect(result.error?.status).toBe(400);
    await expect(result.error?.json()).resolves.toEqual({
      error: { code: "INVALID_REQUEST", message: "Malformed JSON body" },
    });
  });

  it("maps a schema failure to a 400 carrying the field details", async () => {
    const result = await requireValidBody(jsonRequest('{"name":1}'), schema);

    expect(result.error?.status).toBe(400);
    const body = (await result.error?.json()) as {
      error: { message: string; details: { path: string }[] };
    };
    expect(body.error.message).toBe("Invalid request body");
    expect(body.error.details[0].path).toBe("name");
  });

  it("passes a valid body through", async () => {
    const result = await requireValidBody(jsonRequest('{"name":"Ada"}'), schema);

    expect(result.error).toBeUndefined();
    expect(result.data).toEqual({ name: "Ada" });
  });
});
