import { DateLib, type DateLibOptions, type Modifiers } from "react-day-picker";

/** True when `word` appears in `text` with no letter or digit directly on either side. */
function containsWholeWord(text: string, word: string): boolean {
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}([^\\p{L}\\p{N}]|$)`, "u").test(text);
}

/** Swaps date-fns' ordinal day token (`do`, "1st") for the plain day (`d`), outside quoted text. */
function withoutOrdinalDay(pattern: string): string {
  return pattern
    .split("'")
    .map((part, index) => (index % 2 === 0 ? part.replace(/do/g, "d") : part))
    .join("'");
}

/**
 * Accessible name for a calendar day button, e.g. "Tuesday, December 1, 2026".
 *
 * react-day-picker's default (`labelDayButton`) uses the locale's full date, which in en-US reads
 * "December 1st": the button's visible "1" is then not a whole word of its name (WCAG 2.5.3, label
 * in name). This keeps that default wherever it already contains the visible day number, and
 * otherwise drops the ordinal from the locale's own full-date pattern, so word order and names stay
 * localized. The "Today" and "selected" additions match the library's.
 */
export function calendarDayLabel(
  date: Date,
  modifiers: Modifiers,
  options?: DateLibOptions,
  dateLib?: DateLib,
): string {
  const lib = dateLib ?? new DateLib(options);
  // The same call react-day-picker's default `formatDay` makes for the button's visible text.
  const visibleDay = lib.format(date, "d");
  let label = lib.format(date, "PPPP");
  if (!containsWholeWord(label, visibleDay)) {
    const fullDatePattern = lib.options.locale?.formatLong?.date({ width: "full" });
    if (fullDatePattern) label = lib.format(date, withoutOrdinalDay(fullDatePattern));
  }
  if (modifiers.today) label = `Today, ${label}`;
  if (modifiers.selected) label = `${label}, selected`;
  return label;
}
