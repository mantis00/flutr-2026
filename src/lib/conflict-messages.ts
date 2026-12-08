/**
 * Conflict (HTTP 409) message text shared by the API layer and the editors'
 * conflict-recovery copy.
 *
 * Client-safe: no server-only imports, so the shipment and release editors can
 * recognize which conflict the server reported and describe it in their own
 * action-specific words instead of echoing the server text.
 *
 * The messages state what happened; they never tell the caller to reload,
 * because the editors reload current values automatically after a conflict.
 */

/** A release's event rows or its shipment items no longer match the loaded snapshot. */
export const RELEASE_STALE_STATE_MESSAGE = "Release data changed after it was loaded";

/** The submitted clamp confirmations no longer match the adjustments the server requires. */
export const RELEASE_CLAMP_CONFIRMATION_REQUIRED_MESSAGE =
  "Confirm the exact Released adjustment before changing this release";

/**
 * A shipment item named in update_items/delete_items no longer matches its
 * loaded snapshot or is no longer in this shipment. Deliberately one message
 * for every cause (changed, deleted, never in this shipment, another
 * institution's ID) so it reveals nothing about where an ID lives.
 */
export const SHIPMENT_ITEMS_CHANGED_MESSAGE =
  "Shipment items changed or were removed after this shipment was loaded";

/** A deletion targets an item referenced by release history (in-flight or release-attributed loss). */
export const SHIPMENT_ITEM_REFERENCED_MESSAGE =
  "Cannot delete a shipment item that is referenced by a release or release-associated loss";
