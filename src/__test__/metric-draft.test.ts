import {
  commitParsedMetrics,
  deriveMetricDraft,
  deriveMetricDrafts,
  hasRawQuantityEdits,
  metricDraftKey,
  metricMaximumFor,
  metricMinimumFor,
} from "@/components/tenant/shipments/metric-draft";
import type { ShipmentItemRow } from "@/components/tenant/shipments/types";
import { POSTGRES_INTEGER_MAX } from "@/lib/quantity";

function item(overrides: Partial<ShipmentItemRow> = {}): ShipmentItemRow {
  return {
    id: 7,
    butterflySpeciesId: 12,
    scientificName: "Danaus plexippus",
    commonName: "Monarch",
    images: [],
    numberReceived: 20,
    emergedInTransit: 0,
    damagedInTransit: 1,
    diseasedInTransit: 0,
    parasite: 0,
    nonEmergence: 0,
    poorEmergence: 1,
    inFlightQuantity: 4,
    goodEmergence: 5,
    ...overrides,
  };
}

describe("metric bounds", () => {
  it("caps a loss column at Received minus the Released reserve and the other losses", () => {
    // 20 received - 5 released - (1 damaged + 1 poor - 1 own) = 14
    expect(metricMaximumFor(item(), "damagedInTransit")).toBe(14);
    expect(metricMinimumFor(item(), "damagedInTransit")).toBe(0);
  });

  it("leaves Received uncapped but floors it at the Released reserve plus all losses", () => {
    expect(metricMaximumFor(item(), "numberReceived")).toBeUndefined();
    expect(metricMinimumFor(item(), "numberReceived")).toBe(7);
  });

  it("treats an unknown historical Released total as a reserve of zero", () => {
    expect(metricMinimumFor(item({ goodEmergence: null }), "numberReceived")).toBe(2);
  });

  it("never reports a negative cap when the losses already exceed Received", () => {
    const over = item({ numberReceived: 2, damagedInTransit: 5, goodEmergence: 0 });
    expect(metricMaximumFor(over, "poorEmergence")).toBe(0);
  });
});

describe("deriveMetricDraft", () => {
  it("reads the committed number when the box is untouched", () => {
    expect(deriveMetricDraft(item(), "damagedInTransit")).toEqual({
      raw: "1",
      minimum: 0,
      maximum: 14,
      value: 1,
    });
  });

  it("keeps an over-maximum entry on screen instead of clamping it", () => {
    const draft = deriveMetricDraft(item(), "damagedInTransit", "500");
    expect(draft.raw).toBe("500");
    expect(draft.value).toBeNull();
    expect(draft.error).toBe("Enter a value no greater than 14.");
  });

  it("reports a Received entry below its floor instead of snapping it up", () => {
    const draft = deriveMetricDraft(item(), "numberReceived", "3");
    expect(draft.raw).toBe("3");
    expect(draft.value).toBeNull();
    expect(draft.error).toBe("Enter a value no less than 7.");
  });

  it("reports a blank box rather than reading it as zero", () => {
    const draft = deriveMetricDraft(item(), "parasite", "");
    expect(draft.value).toBeNull();
    expect(draft.error).toBe("Enter a whole number. The field cannot be blank.");
  });

  it.each(["abc", "-1", "1.5", " 2"])("rejects %p without coercing it", (raw) => {
    const draft = deriveMetricDraft(item(), "parasite", raw);
    expect(draft.raw).toBe(raw);
    expect(draft.value).toBeNull();
    expect(draft.error).toBeDefined();
  });

  it("accepts a value exactly on each bound", () => {
    expect(deriveMetricDraft(item(), "damagedInTransit", "14").value).toBe(14);
    expect(deriveMetricDraft(item(), "damagedInTransit", "0").value).toBe(0);
    expect(deriveMetricDraft(item(), "numberReceived", "7").value).toBe(7);
  });

  it("still holds Received to the column's int4 bound", () => {
    expect(deriveMetricDraft(item(), "numberReceived", String(POSTGRES_INTEGER_MAX)).value).toBe(
      POSTGRES_INTEGER_MAX,
    );
    expect(
      deriveMetricDraft(item(), "numberReceived", String(POSTGRES_INTEGER_MAX + 1)).value,
    ).toBeNull();
  });

  it("widens a loss cap once Received rises, so a refused entry becomes valid", () => {
    const refused = deriveMetricDraft(item(), "damagedInTransit", "30");
    expect(refused.value).toBeNull();

    const roomier = deriveMetricDraft(item({ numberReceived: 100 }), "damagedInTransit", "30");
    expect(roomier.value).toBe(30);
    expect(roomier.error).toBeUndefined();
  });
});

describe("deriveMetricDrafts", () => {
  it("covers every metric of every item and prefers the raw input when present", () => {
    const rows = [item(), item({ id: 8, commonName: "Blue Morpho" })];
    const drafts = deriveMetricDrafts(rows, { [metricDraftKey(8, "parasite")]: "999" });

    expect(Object.keys(drafts)).toHaveLength(14);
    expect(drafts[metricDraftKey(7, "parasite")].value).toBe(0);
    expect(drafts[metricDraftKey(8, "parasite")]).toMatchObject({ raw: "999", value: null });
  });

  it("keys unsaved additions by their negative id without colliding", () => {
    const drafts = deriveMetricDrafts([item({ id: -1 }), item({ id: -2 })], {});
    expect(drafts[metricDraftKey(-1, "numberReceived")]).toBeDefined();
    expect(drafts[metricDraftKey(-2, "numberReceived")]).toBeDefined();
  });
});

describe("commitParsedMetrics", () => {
  it("commits an entry that a sibling's edit has just made valid", () => {
    // Received 20, Damaged 1, Poor 1, Released 5 => Damaged caps at 14.
    const typedTwelve = commitParsedMetrics(item(), {
      [metricDraftKey(7, "damagedInTransit")]: "12",
    });
    expect(typedTwelve.damagedInTransit).toBe(12);

    // 130 is refused at that cap, so the committed number stays 12 ...
    const refused = commitParsedMetrics(typedTwelve, {
      [metricDraftKey(7, "damagedInTransit")]: "130",
    });
    expect(refused.damagedInTransit).toBe(12);

    // ... and raising Received widens the cap, so it must commit now rather
    // than leave 12 behind for the save payload while the box reads 130.
    const roomier = commitParsedMetrics(refused, {
      [metricDraftKey(7, "numberReceived")]: "600",
      [metricDraftKey(7, "damagedInTransit")]: "130",
    });
    expect(roomier.numberReceived).toBe(600);
    expect(roomier.damagedInTransit).toBe(130);
  });

  it("commits in either direction, so a lowered loss frees room for another", () => {
    const start = item({ numberReceived: 20, damagedInTransit: 10, poorEmergence: 0 });
    const next = commitParsedMetrics(start, {
      [metricDraftKey(7, "poorEmergence")]: "5",
      [metricDraftKey(7, "damagedInTransit")]: "2",
    });
    expect(next.damagedInTransit).toBe(2);
    expect(next.poorEmergence).toBe(5);
  });

  it("leaves a still-invalid entry uncommitted", () => {
    const next = commitParsedMetrics(item(), {
      [metricDraftKey(7, "damagedInTransit")]: "9999",
      [metricDraftKey(7, "parasite")]: "",
    });
    expect(next.damagedInTransit).toBe(1);
    expect(next.parasite).toBe(0);
  });

  it("ignores raw text belonging to other items and returns the item unchanged", () => {
    const original = item();
    expect(commitParsedMetrics(original, {})).toBe(original);
    expect(commitParsedMetrics(original, { [metricDraftKey(99, "parasite")]: "3" })).toBe(original);
  });

  it("commits an earlier column's waiting entry once a later column frees room", () => {
    // Damaged caps at 20 - 5 released - 4 poor = 11, so "14" waits for the
    // Poor entry that follows it in commit order to drop the cap's other term.
    const start = item({ numberReceived: 20, damagedInTransit: 1, poorEmergence: 4 });
    const next = commitParsedMetrics(start, {
      [metricDraftKey(7, "damagedInTransit")]: "14",
      [metricDraftKey(7, "poorEmergence")]: "1",
    });
    expect(next.poorEmergence).toBe(1);
    expect(next.damagedInTransit).toBe(14);
  });

  it("keeps a committed value that its own raw text still agrees with", () => {
    const next = commitParsedMetrics(item(), { [metricDraftKey(7, "damagedInTransit")]: "1" });
    expect(next.damagedInTransit).toBe(1);
  });
});

describe("hasRawQuantityEdits", () => {
  const loaded = [item({ id: 1 }), item({ id: 2 })];

  it("sees an entry that differs from the loaded value even when it cannot parse", () => {
    expect(
      hasRawQuantityEdits(loaded, loaded, { [metricDraftKey(1, "numberReceived")]: "" }, {}),
    ).toBe(true);
    expect(hasRawQuantityEdits(loaded, loaded, { [metricDraftKey(1, "parasite")]: "-3" }, {})).toBe(
      true,
    );
    expect(hasRawQuantityEdits(loaded, loaded, {}, { 1: "9999" })).toBe(true);
  });

  it("ignores an entry that still matches the value its row loaded with", () => {
    expect(
      hasRawQuantityEdits(
        loaded,
        loaded,
        { [metricDraftKey(1, "numberReceived")]: "20", [metricDraftKey(2, "parasite")]: "0" },
        { 1: "5", 2: "5" },
      ),
    ).toBe(false);
  });

  it("ignores entries left behind by a removed row, which the delete diff covers", () => {
    const remaining = [loaded[0]];
    expect(
      hasRawQuantityEdits(loaded, remaining, { [metricDraftKey(2, "parasite")]: "7" }, { 2: "9" }),
    ).toBe(false);
  });

  it("ignores entries for rows that were never loaded", () => {
    expect(
      hasRawQuantityEdits([], loaded, { [metricDraftKey(1, "parasite")]: "7" }, { 1: "9" }),
    ).toBe(false);
  });
});
