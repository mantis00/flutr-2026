/** WCAG relative luminance of a `#rrggbb` color, or `null` if it isn't one. */
export function relativeLuminance(hex: string): number | null {
  const match = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!match) return null;

  const int = Number.parseInt(match[1], 16);
  const [r, g, b] = [(int >> 16) & 255, (int >> 8) & 255, int & 255].map((channel) => {
    const srgb = channel / 255;
    return srgb <= 0.03928 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  });

  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio between two relative luminances, 1:1 to 21:1. */
export function contrastRatio(a: number, b: number): number {
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

// Pure black, so the better of black and white always reaches at least 4.58:1 (with #111111 the
// worst case was 4.35:1, below the 4.5:1 AA minimum for normal text).
const DARK_FOREGROUND = "#000000";
const DARK_LUMINANCE = relativeLuminance(DARK_FOREGROUND)!;

/**
 * Foreground color that stays legible on `hex`.
 *
 * Institution theme colors override `--primary` for a whole tenant, but
 * `--primary-foreground` is a fixed token that flips between light and dark
 * mode — so without this it can land dark-on-dark.
 */
export function readableForeground(hex: string): string | null {
  const luminance = relativeLuminance(hex);
  if (luminance === null) return null;
  return contrastRatio(luminance, DARK_LUMINANCE) >= contrastRatio(luminance, 1)
    ? DARK_FOREGROUND
    : "#ffffff";
}

/**
 * Accent color for text on a dark surface, or white when it can't be read.
 *
 * The theme color is admin-chosen with no contrast validation, so a dark one
 * would otherwise render near-invisible on the hero. 3:1 is the AA bar for
 * large text, measured against black — the worst case under the hero overlay.
 */
export function readableAccentOnDark(hex: string): string {
  const luminance = relativeLuminance(hex);
  if (luminance === null) return "#ffffff";
  return contrastRatio(luminance, 0) >= 3 ? hex : "#ffffff";
}

/**
 * `hex` if it reaches `minRatio` against every surface, otherwise `null` so the caller can fall
 * back to the regular foreground.
 */
export function accentTextColor(
  hex: string,
  surfaces: readonly string[],
  minRatio = 4.5,
): string | null {
  const color = relativeLuminance(hex);
  if (color === null) return null;
  for (const surface of surfaces) {
    const background = relativeLuminance(surface);
    if (background === null || contrastRatio(color, background) < minRatio) return null;
  }
  return hex;
}

// Backgrounds that institution accent text is drawn on, as rendered from the globals.css tokens.
// Keep in sync with globals.css: achromatic oklch(L 0 0) renders at relative luminance L³, so
// --background oklch(1) / oklch(0.185) → #ffffff / #131313, --card oklch(0.23) → #1d1d1d, and
// `bg-muted/50` over --background → #fafafa / #1e1e1e.
const LIGHT_TEXT_SURFACES = ["#ffffff", "#fafafa"] as const;
const DARK_TEXT_SURFACES = ["#131313", "#1d1d1d", "#1e1e1e"] as const;

/**
 * Institution colour to use as normal-size text (`text-primary-text dark:text-primary-text-dark`)
 * in each mode, or `null` where it would fall below 4.5:1 on any of those surfaces (the caller then
 * uses the regular foreground).
 */
export function institutionAccentText(hex: string): { light: string | null; dark: string | null } {
  return {
    light: accentTextColor(hex, LIGHT_TEXT_SURFACES),
    dark: accentTextColor(hex, DARK_TEXT_SURFACES),
  };
}
