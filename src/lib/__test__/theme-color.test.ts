import {
  accentTextColor,
  contrastRatio,
  institutionAccentText,
  readableAccentOnDark,
  readableForeground,
  relativeLuminance,
} from "@/lib/theme-color";

const ratio = (a: string, b: string) => contrastRatio(relativeLuminance(a)!, relativeLuminance(b)!);

describe("relativeLuminance", () => {
  it("returns 0 for black and 1 for white", () => {
    expect(relativeLuminance("#000000")).toBeCloseTo(0, 5);
    expect(relativeLuminance("#ffffff")).toBeCloseTo(1, 5);
  });

  it("rejects values that are not #rrggbb", () => {
    expect(relativeLuminance("#fff")).toBeNull();
    expect(relativeLuminance("teal")).toBeNull();
    expect(relativeLuminance("")).toBeNull();
  });
});

describe("readableForeground", () => {
  it("pairs dark theme colors with white text", () => {
    expect(readableForeground("#4f46e5")).toBe("#ffffff"); // Indigo preset
    expect(readableForeground("#475569")).toBe("#ffffff"); // Slate preset
    expect(readableForeground("#000000")).toBe("#ffffff");
  });

  it("pairs light theme colors with black text", () => {
    // Mid-tone teal reads better against black than against white (5.61:1 vs 3.74:1), which is
    // why the comparison is by contrast, not hue.
    expect(readableForeground("#0d9488")).toBe("#000000");
    expect(readableForeground("#fde047")).toBe("#000000");
    expect(readableForeground("#ffffff")).toBe("#000000");
  });

  it("reaches 4.5:1 where #111111 could not (A11Y-4 worst cases)", () => {
    // With #111111 these peaked at 4.35:1: neither candidate reached 4.5:1.
    for (const hex of ["#9966aa", "#9560cd", "#777777"]) {
      expect(ratio(readableForeground(hex)!, hex)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("always reaches at least 4.5:1, for a sampled grid of colours", () => {
    let worst = Infinity;
    for (let r = 0; r < 256; r += 15) {
      for (let g = 0; g < 256; g += 15) {
        for (let b = 0; b < 256; b += 15) {
          const hex = `#${[r, g, b].map((c) => c.toString(16).padStart(2, "0")).join("")}`;
          worst = Math.min(worst, ratio(readableForeground(hex)!, hex));
        }
      }
    }
    expect(worst).toBeGreaterThanOrEqual(4.58);
  });

  it("returns null for an unparseable color so callers can skip the override", () => {
    expect(readableForeground("not-a-color")).toBeNull();
  });
});

describe("readableAccentOnDark", () => {
  it("keeps theme colors that clear 3:1 against black", () => {
    expect(readableAccentOnDark("#0d9488")).toBe("#0d9488");
    expect(readableAccentOnDark("#fde047")).toBe("#fde047");
  });

  it("falls back to white for colors too dark to read on the hero", () => {
    expect(readableAccentOnDark("#000000")).toBe("#ffffff");
    expect(readableAccentOnDark("#1a1a2e")).toBe("#ffffff");
    expect(readableAccentOnDark("not-a-color")).toBe("#ffffff");
  });
});

describe("accentTextColor", () => {
  it("keeps the colour only when it reaches the ratio on every surface", () => {
    expect(accentTextColor("#1f5f46", ["#ffffff"])).toBe("#1f5f46"); // 7.54:1
    expect(accentTextColor("#1f5f46", ["#131313"])).toBeNull(); // 2.46:1
    expect(accentTextColor("#c2410c", ["#131313"])).toBeNull(); // 3.58:1, the dark-nav failure
    expect(accentTextColor("#ffff00", ["#ffffff"])).toBeNull(); // 1.07:1
    expect(accentTextColor("#ffff00", ["#131313"])).toBe("#ffff00"); // 17.3:1
    // #0d9488 passes on #131313 (4.96:1) but not on #1e1e1e (4.45:1).
    expect(accentTextColor("#0d9488", ["#131313"])).toBe("#0d9488");
    expect(accentTextColor("#0d9488", ["#131313", "#1e1e1e"])).toBeNull();
  });

  it("honours a custom threshold", () => {
    expect(accentTextColor("#c2410c", ["#131313"], 3)).toBe("#c2410c");
  });

  it("rejects unparseable colours and surfaces", () => {
    expect(accentTextColor("teal", ["#ffffff"])).toBeNull();
    expect(accentTextColor("#1f5f46", ["white"])).toBeNull();
  });
});

describe("institutionAccentText", () => {
  it.each([
    // [colour, light, dark]
    ["#1f5f46", "#1f5f46", null], // Prairie: brand in light mode, foreground in dark
    ["#c2410c", "#c2410c", null], // Coastal: 4.96:1 on #fafafa; 3.22:1 on #1e1e1e
    ["#6d28d9", "#6d28d9", null], // Northfield
    ["#000000", "#000000", null],
    ["#ffffff", null, "#ffffff"],
    ["#ffff00", null, "#ffff00"],
    ["#a78bfa", null, "#a78bfa"], // the hero's default
    ["#0d9488", null, null], // 4.96:1 on #131313 but 4.45:1 on #1e1e1e
    ["#9966aa", null, null], // mid-tone: below 4.5:1 in both modes
  ])("%s → light %s, dark %s", (hex, light, dark) => {
    expect(institutionAccentText(hex)).toEqual({ light, dark });
  });

  it("only ever returns a colour that reaches 4.5:1 on every surface of its mode", () => {
    const surfaces = { light: ["#ffffff", "#fafafa"], dark: ["#131313", "#1d1d1d", "#1e1e1e"] };
    let kept = 0;
    for (let r = 0; r < 256; r += 17) {
      for (let g = 0; g < 256; g += 17) {
        for (let b = 0; b < 256; b += 17) {
          const hex = `#${[r, g, b].map((c) => c.toString(16).padStart(2, "0")).join("")}`;
          const result = institutionAccentText(hex);
          for (const mode of ["light", "dark"] as const) {
            if (result[mode] === null) continue;
            kept++;
            expect(result[mode]).toBe(hex);
            for (const s of surfaces[mode]) expect(ratio(hex, s)).toBeGreaterThanOrEqual(4.5);
          }
        }
      }
    }
    expect(kept).toBeGreaterThan(0);
  });

  it("returns nothing for an unparseable colour", () => {
    expect(institutionAccentText("not-a-color")).toEqual({ light: null, dark: null });
  });
});
