import {
  RELEASE_CLAMP_CONFIRMATION_REQUIRED_MESSAGE,
  RELEASE_STALE_STATE_MESSAGE,
  SHIPMENT_ITEM_REFERENCED_MESSAGE,
  SHIPMENT_ITEMS_CHANGED_MESSAGE,
} from "@/lib/conflict-messages";

/**
 * Pure copy builders for the shipment and release editors' controlled
 * conflict recovery. Messages are composed here, not by concatenating server
 * text with a client suffix, so they never contradict what the page already
 * did (e.g. "reload" after values were reloaded) and always name the action
 * that did not happen.
 */

export type ConflictEntity = "shipment" | "release";
export type ConflictAction = "save" | "delete";

/**
 * - `recovered`: current values were reloaded after the conflict.
 * - `reload-failed`: reloading current values failed (network/server error);
 *   the page offers an explicit retry.
 */
export type ConflictRecoveryOutcome = "recovered" | "reload-failed";

/** Context kept while recovery is pending so an explicit retry can finish it. */
export interface ConflictRecoveryContext {
  action: ConflictAction;
  serverMessage?: string;
}

const STALE_MESSAGES: ReadonlySet<string> = new Set([
  RELEASE_STALE_STATE_MESSAGE,
  RELEASE_CLAMP_CONFIRMATION_REQUIRED_MESSAGE,
  SHIPMENT_ITEMS_CHANGED_MESSAGE,
]);

function asSentence(text: string): string {
  const trimmed = text.trim();
  return /[.!?]$/.test(trimmed) ? trimmed : `${trimmed}.`;
}

/** First sentence: why the action was rejected. */
export function describeConflictReason(entity: ConflictEntity, serverMessage?: string): string {
  const message = serverMessage?.trim();
  if (!message || STALE_MESSAGES.has(message)) {
    return `This ${entity} changed after you opened it.`;
  }
  if (message === SHIPMENT_ITEM_REFERENCED_MESSAGE) {
    return "A species you removed is part of a release's history, so it can't be removed.";
  }
  // Any other conflict is a business rule the server enforced against
  // current values; its own text is the most specific explanation.
  return asSentence(message);
}

function describeNotApplied(entity: ConflictEntity, action: ConflictAction): string {
  return action === "delete" ? `The ${entity} was not deleted.` : "Your changes were not saved.";
}

export function buildConflictRecoveryMessage({
  entity,
  action,
  outcome,
  serverMessage,
}: {
  entity: ConflictEntity;
  action: ConflictAction;
  outcome: ConflictRecoveryOutcome;
  serverMessage?: string;
}): string {
  const reason = describeConflictReason(entity, serverMessage);
  const notApplied = describeNotApplied(entity, action);
  const next =
    outcome === "recovered"
      ? action === "delete"
        ? "The latest values are now shown. Review them before deleting again."
        : "The latest values are now shown. Review them and save again if needed."
      : "The latest values could not be loaded. Check your connection, then retry loading current values.";
  return `${reason} ${notApplied} ${next}`;
}

/**
 * Terminal message when the resource itself is gone (404 on the mutation's
 * recovery reload). No retry is offered: retrying cannot succeed.
 */
export function buildMissingResourceMessage({
  entity,
  action,
}: {
  entity: ConflictEntity;
  action?: ConflictAction;
}): string {
  const base = `This ${entity} no longer exists. It may have been deleted by someone else.`;
  return action ? `${base} ${describeNotApplied(entity, action)}` : base;
}
