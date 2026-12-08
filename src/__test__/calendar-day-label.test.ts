import { DateLib, type Modifiers } from "react-day-picker";
import { de, enGB, enUS, es, fr } from "date-fns/locale";

import { calendarDayLabel } from "@/lib/calendar-day-label";

const none: Modifiers = {};
const dec1 = new Date(2026, 11, 1); // a Tuesday

/** Mirrors the axe `label-content-name-mismatch` intent: the visible text is a whole word of the name. */
function containsWholeWord(text: string, word: string) {
  return new RegExp(`(^|[^\\p{L}\\p{N}])${word}([^\\p{L}\\p{N}]|$)`, "u").test(text);
}

describe("calendarDayLabel", () => {
  it("names the day without an ordinal suffix in en-US (the default locale)", () => {
    expect(calendarDayLabel(dec1, none)).toBe("Tuesday, December 1, 2026");
  });

  it("uses the DateLib passed by react-day-picker", () => {
    expect(calendarDayLabel(dec1, none, undefined, new DateLib({ locale: enUS }))).toBe(
      "Tuesday, December 1, 2026",
    );
  });

  it("prefixes today and suffixes selected, like the library default", () => {
    expect(calendarDayLabel(dec1, { today: true })).toBe("Today, Tuesday, December 1, 2026");
    expect(calendarDayLabel(dec1, { selected: true })).toBe("Tuesday, December 1, 2026, selected");
    expect(calendarDayLabel(dec1, { today: true, selected: true })).toBe(
      "Today, Tuesday, December 1, 2026, selected",
    );
  });

  it("ignores other modifiers", () => {
    expect(calendarDayLabel(dec1, { disabled: true, outside: true, focused: true })).toBe(
      "Tuesday, December 1, 2026",
    );
  });

  it.each([
    ["2026-12-02", "Wednesday, December 2, 2026"],
    ["2026-12-03", "Thursday, December 3, 2026"],
    ["2026-12-11", "Friday, December 11, 2026"],
    ["2026-12-22", "Tuesday, December 22, 2026"],
    ["2026-12-31", "Thursday, December 31, 2026"],
    ["2028-02-29", "Tuesday, February 29, 2028"],
  ])("labels %s as %s", (iso, expected) => {
    const [y, m, d] = iso.split("-").map(Number);
    expect(calendarDayLabel(new Date(y, m - 1, d), none)).toBe(expected);
  });

  it("contains the visible day number as a whole word for every day of a year", () => {
    const lib = new DateLib({ locale: enUS });
    for (let d = new Date(2026, 0, 1); d.getFullYear() === 2026; d.setDate(d.getDate() + 1)) {
      const label = calendarDayLabel(new Date(d), none, undefined, lib);
      expect(containsWholeWord(label, lib.format(d, "d"))).toBe(true);
      expect(label).toBe(lib.format(d, "EEEE, MMMM d, y"));
    }
  });

  it("keeps the library's localized label where it already contains the day as a whole word", () => {
    for (const locale of [enGB, de, fr, es]) {
      const lib = new DateLib({ locale });
      expect(calendarDayLabel(dec1, none, undefined, lib)).toBe(lib.format(dec1, "PPPP"));
    }
    expect(calendarDayLabel(dec1, none, undefined, new DateLib({ locale: enGB }))).toBe(
      "Tuesday, 1 December 2026",
    );
    expect(calendarDayLabel(dec1, none, undefined, new DateLib({ locale: de }))).toBe(
      "Dienstag, 1. Dezember 2026",
    );
    expect(calendarDayLabel(dec1, none, undefined, new DateLib({ locale: fr }))).toBe(
      "mardi 1 décembre 2026",
    );
    expect(calendarDayLabel(dec1, none, undefined, new DateLib({ locale: es }))).toBe(
      "martes, 1 de diciembre de 2026",
    );
  });

  it("differs from the library default only by the ordinal in en-US", () => {
    const lib = new DateLib({ locale: enUS });
    expect(lib.format(dec1, "PPPP")).toBe("Tuesday, December 1st, 2026");
    expect(calendarDayLabel(dec1, none, undefined, lib)).toBe("Tuesday, December 1, 2026");
  });

  it("only rewrites the ordinal token, not quoted literal text", () => {
    const locale = {
      ...enUS,
      formatLong: { ...enUS.formatLong, date: () => "EEEE, 'do' MMMM do, y" },
    };
    const lib = new DateLib({ locale });
    expect(lib.format(dec1, "PPPP")).toBe("Tuesday, do December 1st, 2026");
    expect(calendarDayLabel(dec1, none, undefined, lib)).toBe("Tuesday, do December 1, 2026");
  });
});
