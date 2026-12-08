"use client";

import * as React from "react";

type FocusHandler = (event: Event) => void;

/** The parts of a DOM element the restore decision reads. */
interface FocusableLike {
  isConnected: boolean;
  focus(): void;
}

/**
 * The element to remember as a dialog's opener: whatever held focus when the dialog mounted, or
 * `null` when nothing did (focus was on `<body>`).
 */
export function openerFrom<T>(activeElement: T | null, body: T | null): T | null {
  return activeElement && activeElement !== body ? activeElement : null;
}

/**
 * The element to return focus to for an opener. A menu item closes along with its menu, so for
 * one inside an ARIA `menu` this is the menu's button: the element the menu names in
 * `aria-labelledby` (the menu-button pattern; Radix's `DropdownMenuContent` sets it to its
 * trigger). Anything else, or a menu without that attribute, is returned unchanged.
 */
function returnTargetFor(opener: HTMLElement): HTMLElement {
  const labelledBy = opener.closest('[role="menu"]')?.getAttribute("aria-labelledby");
  const menuButton = labelledBy ? document.getElementById(labelledBy) : null;
  return menuButton ?? opener;
}

/**
 * Where focus should go when a dialog closes, or `null` to leave Radix's default in place.
 *
 * Restores only when every one of these holds: no caller handler prevented the default (the
 * caller then owns focus), the opener is still in the document (a table row the dialog's action
 * removed, or a button it swapped out, is not), and focus has actually been lost to `<body>`
 * (anything that already holds focus is left alone).
 */
export function focusRestoreTarget<T extends FocusableLike>(args: {
  opener: T | null;
  activeElement: unknown;
  body: unknown;
  defaultPrevented: boolean;
}): T | null {
  const { opener, activeElement, body, defaultPrevented } = args;
  if (defaultPrevented || !opener?.isConnected) return null;
  if (activeElement && activeElement !== body) return null;
  return opener;
}

/**
 * Returns focus to the element that opened a dialog once it closes (WCAG 2.4.3).
 *
 * Radix returns focus to a `DialogTrigger`, but a dialog opened through `open` state (a button's
 * `onClick`, a menu item) has no trigger, so focus drops to `<body>` and keyboard users restart
 * from the top of the page. This remembers whatever held focus when the dialog opened (for a menu
 * item, the menu's button) and puts focus back there on close. Caller-provided handlers run first;
 * a caller that calls `event.preventDefault()` in `onCloseAutoFocus` decides focus itself.
 *
 * Used by the shared `DialogContent` and `AlertDialogContent`, so every dialog gets it.
 */
export function useDialogFocusRestore(
  onOpenAutoFocus?: FocusHandler,
  onCloseAutoFocus?: FocusHandler,
): { onOpenAutoFocus: FocusHandler; onCloseAutoFocus: FocusHandler } {
  const openerRef = React.useRef<HTMLElement | null>(null);

  const handleOpenAutoFocus = React.useCallback(
    (event: Event) => {
      // Radix dispatches this before moving focus into the dialog, so the opener still has it.
      const active = document.activeElement;
      const opener = active instanceof HTMLElement ? openerFrom(active, document.body) : null;
      openerRef.current = opener ? returnTargetFor(opener) : null;
      onOpenAutoFocus?.(event);
    },
    [onOpenAutoFocus],
  );

  const handleCloseAutoFocus = React.useCallback(
    (event: Event) => {
      onCloseAutoFocus?.(event);
      const target = focusRestoreTarget({
        opener: openerRef.current,
        activeElement: document.activeElement,
        body: document.body,
        defaultPrevented: event.defaultPrevented,
      });
      openerRef.current = null;
      if (!target) return;
      event.preventDefault();
      target.focus();
    },
    [onCloseAutoFocus],
  );

  return { onOpenAutoFocus: handleOpenAutoFocus, onCloseAutoFocus: handleCloseAutoFocus };
}
