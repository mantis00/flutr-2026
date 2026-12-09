/** PostgreSQL `integer` (`int4`) upper bound used by shipment quantity columns. */
export const POSTGRES_INTEGER_MAX = 2_147_483_647;

export type QuantityParseResult = { ok: true; value: number } | { ok: false; error: string };

/**
 * Parse direct quantity input without coercing, truncating, clamping, or
 * interpreting an empty value. The returned error is suitable for visible
 * field guidance and an `aria-describedby` relationship.
 *
 * `minimum` covers fields with a floor above zero — a shipment item's Received
 * cannot fall below its released total plus recorded losses.
 */
export function parseNonNegativeQuantityInput(
  raw: string,
  maximum = POSTGRES_INTEGER_MAX,
  minimum = 0,
): QuantityParseResult {
  if (raw.trim() === "") {
    return { ok: false, error: "Enter a whole number. The field cannot be blank." };
  }

  if (!/^\d+$/.test(raw)) {
    return { ok: false, error: "Enter a non-negative whole number." };
  }

  const value = Number(raw);
  if (!Number.isSafeInteger(value)) {
    return { ok: false, error: "Enter a whole number within the supported range." };
  }

  if (value > maximum) {
    return { ok: false, error: `Enter a value no greater than ${maximum}.` };
  }

  if (value < minimum) {
    return { ok: false, error: `Enter a value no less than ${minimum}.` };
  }

  return { ok: true, value };
}
