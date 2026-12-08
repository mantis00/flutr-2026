import { getRegionKeyForCountry } from "@/lib/maps/country-region";

describe("getRegionKeyForCountry", () => {
  it("maps a numeric country id to its region", () => {
    expect(getRegionKeyForCountry(840, undefined)).toBe("north-america");
    expect(getRegionKeyForCountry("250", undefined)).toBe("europe");
    expect(getRegionKeyForCountry(392, undefined)).toBe("asia");
    expect(getRegionKeyForCountry(404, undefined)).toBe("africa");
    expect(getRegionKeyForCountry(36, undefined)).toBe("australia");
  });

  it("accepts the zero-padded ccn3 form world-atlas uses", () => {
    expect(getRegionKeyForCountry("076", undefined)).toBe("central-south-america");
    expect(getRegionKeyForCountry("036", undefined)).toBe("australia");
  });

  it("maps a country name, ignoring case and surrounding space", () => {
    expect(getRegionKeyForCountry(undefined, "Brazil")).toBe("central-south-america");
    expect(getRegionKeyForCountry(undefined, "  kenya ")).toBe("africa");
    expect(getRegionKeyForCountry(undefined, "FRANCE")).toBe("europe");
  });

  it("matches a country's official name as well as its common one", () => {
    expect(getRegionKeyForCountry(undefined, "Republic of Costa Rica")).toBe(
      "central-south-america",
    );
  });

  it("treats Mexico as Central/South America by both id and name", () => {
    expect(getRegionKeyForCountry(484, undefined)).toBe("central-south-america");
    expect(getRegionKeyForCountry(undefined, "Mexico")).toBe("central-south-america");
  });

  it("groups the Caribbean and Central America with South America", () => {
    expect(getRegionKeyForCountry(undefined, "Jamaica")).toBe("central-south-america");
    expect(getRegionKeyForCountry(undefined, "Panama")).toBe("central-south-america");
    expect(getRegionKeyForCountry(undefined, "Argentina")).toBe("central-south-america");
  });

  it("resolves the abbreviated names world-atlas ships", () => {
    expect(getRegionKeyForCountry(undefined, "Dem. Rep. Congo")).toBe("africa");
    expect(getRegionKeyForCountry(undefined, "W. Sahara")).toBe("africa");
    expect(getRegionKeyForCountry(undefined, "Dominican Rep.")).toBe("central-south-america");
    expect(getRegionKeyForCountry(undefined, "Bosnia and Herz.")).toBe("europe");
    expect(getRegionKeyForCountry(undefined, "Central African Rep.")).toBe("africa");
    expect(getRegionKeyForCountry(undefined, "Eq. Guinea")).toBe("africa");
    expect(getRegionKeyForCountry(undefined, "Solomon Is.")).toBe("australia");
    expect(getRegionKeyForCountry(undefined, "Falkland Is.")).toBe("central-south-america");
  });

  it("prefers the id, falling back to the name when the id is unknown", () => {
    expect(getRegionKeyForCountry(840, "Brazil")).toBe("north-america");
    expect(getRegionKeyForCountry(999_999, "Brazil")).toBe("central-south-america");
  });

  it("returns null when neither input resolves", () => {
    expect(getRegionKeyForCountry(undefined, undefined)).toBeNull();
    expect(getRegionKeyForCountry(999_999, undefined)).toBeNull();
    expect(getRegionKeyForCountry(undefined, "Atlantis")).toBeNull();
    expect(getRegionKeyForCountry(undefined, "")).toBeNull();
  });

  it("returns null for Antarctica, which belongs to no heat-map region", () => {
    expect(getRegionKeyForCountry(10, "Antarctica")).toBeNull();
  });
});
