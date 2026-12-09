import { cn, dayIndex, downloadBlob, seededDayIndex, splitName } from "@/lib/utils";

describe("cn", () => {
  it("merges class names", () => {
    expect(cn("foo", "bar")).toBe("foo bar");
  });

  it("handles conditional classes", () => {
    expect(cn("foo", false && "bar", "baz")).toBe("foo baz");
  });

  it("deduplicates tailwind classes", () => {
    expect(cn("p-4", "p-2")).toBe("p-2");
  });

  it("handles conflicting tailwind utilities", () => {
    expect(cn("text-red-500", "text-blue-500")).toBe("text-blue-500");
  });

  it("handles empty inputs", () => {
    expect(cn()).toBe("");
  });

  it("handles undefined and null", () => {
    expect(cn("foo", undefined, null, "bar")).toBe("foo bar");
  });

  it("handles array inputs via clsx", () => {
    expect(cn(["foo", "bar"])).toBe("foo bar");
  });

  it("handles object inputs via clsx", () => {
    expect(cn({ foo: true, bar: false, baz: true })).toBe("foo baz");
  });
});

describe("dayIndex / seededDayIndex", () => {
  it("returns 0 for an empty or negative length instead of dividing by zero", () => {
    expect(dayIndex(0)).toBe(0);
    expect(dayIndex(-1)).toBe(0);
    expect(seededDayIndex(0, "butterfly-house")).toBe(0);
    expect(seededDayIndex(-5, 7)).toBe(0);
  });

  it("gives different institutions different picks from the same list on the same day", () => {
    const picks = new Set(
      ["a", "b", "c", "d", "e", "f", "g", "h"].map((seed) => seededDayIndex(50, seed)),
    );
    expect(picks.size).toBeGreaterThan(1);
  });
});

describe("splitName", () => {
  it("returns a short name as a single line", () => {
    expect(splitName("Monarch", 20)).toEqual(["Monarch"]);
    expect(splitName("12345", 5)).toEqual(["12345"]);
  });

  it("breaks at the last space that fits", () => {
    expect(splitName("Danaus plexippus", 10)).toEqual(["Danaus", "plexippus"]);
  });

  it("truncates an over-long second line with an ellipsis", () => {
    expect(splitName("Big enormouslylongsecondword", 8)).toEqual(["Big", "enormou…"]);
  });

  it("hard-cuts a single unbreakable word", () => {
    expect(splitName("Enormouslylongword", 8)).toEqual(["Enormou…"]);
  });
});

describe("downloadBlob", () => {
  const click = jest.fn();
  const appendChild = jest.fn();
  const removeChild = jest.fn();
  const createObjectURL = jest.fn(() => "blob:fake");
  const revokeObjectURL = jest.fn();
  const link: Record<string, unknown> = {};

  beforeEach(() => {
    jest.clearAllMocks();
    for (const key of Object.keys(link)) delete link[key];
    link.click = click;
    // The node test environment has no DOM; stub only what downloadBlob touches.
    (globalThis as { document?: unknown }).document = {
      createElement: jest.fn(() => link),
      body: { appendChild, removeChild },
    };
    URL.createObjectURL = createObjectURL as unknown as typeof URL.createObjectURL;
    URL.revokeObjectURL = revokeObjectURL as unknown as typeof URL.revokeObjectURL;
  });

  afterAll(() => {
    delete (globalThis as { document?: unknown }).document;
  });

  it("names the file, clicks the link, and releases the object URL", () => {
    const blob = new Blob(["a,b"], { type: "text/csv" });

    downloadBlob(blob, "shipments.csv");

    expect(createObjectURL).toHaveBeenCalledWith(blob);
    expect(link.href).toBe("blob:fake");
    expect(link.download).toBe("shipments.csv");
    expect(appendChild).toHaveBeenCalledWith(link);
    expect(click).toHaveBeenCalledTimes(1);
    expect(removeChild).toHaveBeenCalledWith(link);
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:fake");
  });
});
