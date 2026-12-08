import { z } from "zod";
import { dateOnlyToUtcDate, extractDateOnly } from "@/lib/date-only";
import { POSTGRES_INTEGER_MAX } from "@/lib/quantity";
import { paginatedQuerySchema } from "./pagination";

/**
 * ---------------------------
 * Query: List Shipments
 * GET /tenant/shipments
 * ---------------------------
 */

export const listShipmentsQuerySchema = paginatedQuerySchema;

export type ListShipmentsQuery = z.infer<typeof listShipmentsQuerySchema>;

/**
 * ---------------------------
 * Params: Shipment ID
 * /tenant/shipments/[id]
 * ---------------------------
 */

export const shipmentIdParamsSchema = z
  .object({
    id: z.coerce.number().int().positive(),
  })
  .strict();

export type ShipmentIdParams = z.infer<typeof shipmentIdParamsSchema>;

/**
 * ---------------------------
 * Shipment Item (Create)
 * ---------------------------
 */

type ShipmentItemAccountingInput = {
  number_received: number;
  emerged_in_transit: number;
  damaged_in_transit: number;
  diseased_in_transit: number;
  parasite: number;
  non_emergence: number;
  poor_emergence: number;
};

function validateLossesWithinReceived(
  item: ShipmentItemAccountingInput,
  ctx: z.RefinementCtx,
): void {
  const totalLosses =
    item.emerged_in_transit +
    item.damaged_in_transit +
    item.diseased_in_transit +
    item.parasite +
    item.non_emergence +
    item.poor_emergence;

  if (totalLosses > item.number_received) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Total losses cannot exceed number received",
      path: [],
    });
  }
}

// Deliberately has no `good_emergence` field: new manual rows start tracked at 0. Numeric Released
// corrections are accepted only on persisted update rows, where the service applies the separate
// semantic EDIT_RELEASED permission and the query checks the expected locked value. Historical
// import carries the field through `createShipment()`'s wider internal payload instead.
const shipmentItemCreateSchema = z
  .object({
    butterfly_species_id: z.number({ message: "Butterfly species is required" }).int().positive(),
    number_received: z.number({ message: "Number received is required" }).int().min(0),
    emerged_in_transit: z.number().int().min(0).default(0),
    damaged_in_transit: z.number().int().min(0).default(0),
    diseased_in_transit: z.number().int().min(0).default(0),
    parasite: z.number().int().min(0).default(0),
    non_emergence: z.number().int().min(0).default(0),
    poor_emergence: z.number().int().min(0).default(0),
  })
  .strict()
  .superRefine(validateLossesWithinReceived);

const shipmentDateOnlySchema = z
  .string()
  .transform((value) => extractDateOnly(value.trim()))
  .refine((value): value is string => value !== null, {
    message: "Expected a valid date in YYYY-MM-DD format",
  })
  .transform((value) => dateOnlyToUtcDate(value));

/**
 * ---------------------------
 * Create Shipment
 * POST /tenant/shipments
 * ---------------------------
 */

export const createShipmentBodySchema = z
  .object({
    supplier_code: z.string({ message: "Supplier code is required" }).min(1).max(30),
    shipment_date: shipmentDateOnlySchema,
    arrival_date: shipmentDateOnlySchema,
    items: z.array(shipmentItemCreateSchema).min(1, "At least one shipment item is required"),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.arrival_date < data.shipment_date) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Arrival date must be on or after shipment date",
        path: ["arrival_date"],
      });
    }

    const seen = new Set<number>();

    for (const item of data.items) {
      if (seen.has(item.butterfly_species_id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Butterfly species must be unique per shipment",
          path: ["items"],
        });
        break;
      }

      seen.add(item.butterfly_species_id);
    }
  });

export type CreateShipmentBody = z.infer<typeof createShipmentBodySchema>;

/**
 * ---------------------------
 * Shipment Item (Update)
 * ---------------------------
 */

const shipmentItemExpectedSchema = z
  .object({
    number_received: z.number().int().min(0).max(POSTGRES_INTEGER_MAX),
    emerged_in_transit: z.number().int().min(0).max(POSTGRES_INTEGER_MAX),
    damaged_in_transit: z.number().int().min(0).max(POSTGRES_INTEGER_MAX),
    diseased_in_transit: z.number().int().min(0).max(POSTGRES_INTEGER_MAX),
    parasite: z.number().int().min(0).max(POSTGRES_INTEGER_MAX),
    non_emergence: z.number().int().min(0).max(POSTGRES_INTEGER_MAX),
    poor_emergence: z.number().int().min(0).max(POSTGRES_INTEGER_MAX),
    good_emergence: z.number().int().min(0).max(POSTGRES_INTEGER_MAX).nullable(),
  })
  .strict();

const shipmentItemUpdateSchema = z
  .object({
    id: z.number().int().positive(),
    number_received: z.number().int().min(0),
    emerged_in_transit: z.number().int().min(0),
    damaged_in_transit: z.number().int().min(0),
    diseased_in_transit: z.number().int().min(0),
    parasite: z.number().int().min(0),
    non_emergence: z.number().int().min(0),
    poor_emergence: z.number().int().min(0),
    good_emergence: z.number().int().min(0).max(POSTGRES_INTEGER_MAX).optional(),
    expected_item: shipmentItemExpectedSchema,
  })
  .strict()
  .superRefine((item, ctx) => {
    validateLossesWithinReceived(item, ctx);

    if (item.good_emergence !== undefined) {
      if (item.expected_item.good_emergence === null) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Released cannot be manually set when the current value is unknown",
          path: ["good_emergence"],
        });
      }
      const maximumReleased =
        item.number_received -
        item.emerged_in_transit -
        item.damaged_in_transit -
        item.diseased_in_transit -
        item.parasite -
        item.non_emergence -
        item.poor_emergence;
      if (item.good_emergence! > maximumReleased) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Released cannot exceed number received minus total losses",
          path: ["good_emergence"],
        });
      }
    }
  });

/**
 * ---------------------------
 * Shipment Item (Add)
 * ---------------------------
 */

const shipmentItemAddSchema = shipmentItemCreateSchema;

const shipmentItemDeleteSchema = z
  .object({
    id: z.number().int().positive(),
    expected_item: shipmentItemExpectedSchema,
  })
  .strict();

/**
 * ---------------------------
 * Update Shipment
 * PATCH /tenant/shipments/[id]
 * ---------------------------
 */

export const updateShipmentBodySchema = z
  .object({
    supplier_code: z.string().min(1).max(30).optional(),
    shipment_date: shipmentDateOnlySchema.optional(),
    arrival_date: shipmentDateOnlySchema.optional(),
    update_items: z.array(shipmentItemUpdateSchema).min(1).optional(),
    add_items: z.array(shipmentItemAddSchema).min(1).optional(),
    delete_items: z.array(shipmentItemDeleteSchema).min(1).optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (
      !data.supplier_code &&
      !data.shipment_date &&
      !data.arrival_date &&
      !data.update_items &&
      !data.add_items &&
      !data.delete_items
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "At least one change is required",
      });
    }

    if (data.shipment_date && data.arrival_date) {
      if (data.arrival_date < data.shipment_date) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Arrival date must be on or after shipment date",
          path: ["arrival_date"],
        });
      }
    }

    const seenUpdateIds = new Set<number>();
    for (const [index, item] of (data.update_items ?? []).entries()) {
      if (seenUpdateIds.has(item.id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Shipment item updates must have unique IDs",
          path: ["update_items", index, "id"],
        });
      }
      seenUpdateIds.add(item.id);
    }

    const seenDeleteIds = new Set<number>();
    for (const [index, item] of (data.delete_items ?? []).entries()) {
      if (seenDeleteIds.has(item.id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Shipment item deletions must have unique IDs",
          path: ["delete_items", index, "id"],
        });
      }
      if (seenUpdateIds.has(item.id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "A shipment item cannot be updated and deleted in the same request",
          path: ["delete_items", index, "id"],
        });
      }
      seenDeleteIds.add(item.id);
    }
  });

export type UpdateShipmentBody = z.infer<typeof updateShipmentBodySchema>;

/**
 * ---------------------------
 * Delete Shipment (Tenant)
 * DELETE /tenant/shipments
 * ---------------------------
 *
 * Used primarily for historical import testing.
 */

export const deleteShipmentTenantSchema = z
  .object({
    // Tenant context is supplied via x-tenant-slug header.
  })
  .strict();

export type DeleteShipmentTenantBody = z.infer<typeof deleteShipmentTenantSchema>;
