import {
  CANONICAL_SHIPMENT_IMPORT_HEADERS,
  buildCanonicalXlsxTemplateBlob,
  detectSourceKind,
  extractYear,
  filterRowsByDateRange,
  formatShipmentDate,
  readUploadFileAsText,
  rowsToTabDelimitedText,
  suggestCorrectionForIssue,
} from "@/lib/shipment-import-utils";
import type { ShipmentImportIssue } from "@/lib/shipment-import-parser";

describe("detectSourceKind", () => {
  it.each([
    ["shipments.xlsx", "xlsx"],
    ["shipments.xls", "xls"],
    ["shipments.csv", "csv"],
    ["shipments.tsv", "tsv"],
    ["shipments.txt", "txt"],
  ] as const)("reads %s as %s", (fileName, expected) => {
    expect(detectSourceKind(fileName)).toBe(expected);
  });

  it("ignores case and surrounding whitespace", () => {
    expect(detectSourceKind("  Shipments.XLSX ")).toBe("xlsx");
    expect(detectSourceKind("SHIPMENTS.CSV")).toBe("csv");
  });

  it("falls back to txt for an unknown or absent extension", () => {
    expect(detectSourceKind("shipments")).toBe("txt");
    expect(detectSourceKind("shipments.pdf")).toBe("txt");
    expect(detectSourceKind("")).toBe("txt");
  });

  it("matches only the trailing extension, not one in the middle of the name", () => {
    expect(detectSourceKind("archive.csv.bak")).toBe("txt");
    expect(detectSourceKind("2024.xls.xlsx")).toBe("xlsx");
  });
});

describe("rowsToTabDelimitedText", () => {
  it("joins cells with tabs and rows with newlines", () => {
    expect(
      rowsToTabDelimitedText([
        ["Species", "No. rec"],
        ["Danaus plexippus", 100],
      ]),
    ).toBe("Species\tNo. rec\nDanaus plexippus\t100");
  });

  it("renders a blank for null and undefined cells, and trims the rest", () => {
    expect(rowsToTabDelimitedText([[null, "  padded  ", false, 0]])).toBe("\tpadded\tfalse\t0");
  });

  it("returns an empty string for no rows", () => {
    expect(rowsToTabDelimitedText([])).toBe("");
  });
});

describe("readUploadFileAsText", () => {
  it("returns a text upload unchanged", async () => {
    const file = new File(["Species\tNo. rec\nDanaus plexippus\t100"], "shipments.tsv", {
      type: "text/tab-separated-values",
    });

    await expect(readUploadFileAsText(file, "tsv")).resolves.toBe(
      "Species\tNo. rec\nDanaus plexippus\t100",
    );
  });

  it("flattens a real workbook's first sheet to tab-delimited text", async () => {
    const blob = await buildCanonicalXlsxTemplateBlob();
    const file = new File([await blob.arrayBuffer()], "template.xlsx");

    await expect(readUploadFileAsText(file, "xlsx")).resolves.toBe(
      CANONICAL_SHIPMENT_IMPORT_HEADERS.join("\t"),
    );
  });
});

describe("formatShipmentDate", () => {
  it("formats a date-only string without shifting it across a timezone", () => {
    expect(formatShipmentDate("2024-01-01")).toBe("Jan 1, 2024");
    expect(formatShipmentDate("2024-12-31")).toBe("Dec 31, 2024");
  });

  it("formats a full ISO timestamp in UTC", () => {
    expect(formatShipmentDate("2024-07-04T23:30:00.000Z")).toBe("Jul 4, 2024");
  });

  it("returns the input untouched when it is not a date", () => {
    expect(formatShipmentDate("not a date")).toBe("not a date");
    expect(formatShipmentDate("")).toBe("");
  });
});

describe("extractYear", () => {
  it("reads the UTC year from a date-only string or an ISO timestamp", () => {
    expect(extractYear("2024-01-01")).toBe(2024);
    expect(extractYear("2023-12-31T23:59:59.000Z")).toBe(2023);
  });

  it("returns NaN for an unparseable value, so callers must guard", () => {
    expect(Number.isNaN(extractYear("nonsense"))).toBe(true);
  });
});

describe("filterRowsByDateRange", () => {
  const rows = [
    { shipmentDate: "2023-06-15" },
    { shipmentDate: "2024-01-01T00:00:00.000Z" },
    { shipmentDate: "2024-12-31" },
  ];

  it("keeps every row when both bounds are blank", () => {
    expect(filterRowsByDateRange(rows, "", "")).toEqual(rows);
  });

  it("treats both bounds as inclusive", () => {
    expect(filterRowsByDateRange(rows, "2024-01-01", "2024-12-31")).toEqual([rows[1], rows[2]]);
  });

  it("applies one bound at a time", () => {
    expect(filterRowsByDateRange(rows, "2024-01-01", "")).toEqual([rows[1], rows[2]]);
    expect(filterRowsByDateRange(rows, "", "2023-12-31")).toEqual([rows[0]]);
  });

  it("compares only the calendar day of an ISO timestamp", () => {
    expect(filterRowsByDateRange(rows, "2024-01-01", "2024-01-01")).toEqual([rows[1]]);
  });

  it("returns nothing for a reversed range", () => {
    expect(filterRowsByDateRange(rows, "2024-12-31", "2024-01-01")).toEqual([]);
  });
});

describe("suggestCorrectionForIssue — per-field guidance", () => {
  const issue = (field: string, message = "Invalid value"): ShipmentImportIssue =>
    ({ field, message }) as ShipmentImportIssue;

  it.each([
    ["Species", "Enter the species' scientific name."],
    ["Supplier", "Enter a supplier code."],
    ["Ship date", "Enter a valid calendar date."],
    ["Arrival date", "Enter a valid calendar date."],
    ["No. rec", "Enter a non-negative whole number."],
    ["Emerg. in transit", "Enter a non-negative whole number, or leave blank for 0."],
    ["Damag in transit", "Enter a non-negative whole number, or leave blank for 0."],
    ["No. disea", "Enter a non-negative whole number, or leave blank for 0."],
    ["No. parasit", "Enter a non-negative whole number, or leave blank for 0."],
    ["No emerg", "Enter a non-negative whole number, or leave blank for 0."],
    ["Poor emerg", "Enter a non-negative whole number, or leave blank for 0."],
  ])("guides a %s issue", (field, expected) => {
    expect(suggestCorrectionForIssue(issue(field))).toBe(expected);
  });

  it("points a row-level total-losses issue at the loss columns", () => {
    expect(
      suggestCorrectionForIssue(issue("", "Total losses (120) cannot exceed No. rec (100)")),
    ).toBe("Reduce the loss columns so their total does not exceed No. rec.");
  });
});
