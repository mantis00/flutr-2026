jest.mock("@/lib/guides-access", () => ({ canReadGuides: jest.fn() }));

import { canReadGuides } from "@/lib/guides-access";
import ShipmentsGuidePage from "@/app/[institution]/guides/shipments/page";

const canReadGuidesMock = canReadGuides as unknown as jest.Mock;

function textOf(node: unknown): string {
  return JSON.stringify(node, (_key, value) =>
    typeof value === "function" ? value.name || "fn" : value,
  );
}

beforeEach(() => {
  canReadGuidesMock.mockReset();
  canReadGuidesMock.mockResolvedValue(true);
});

describe("ShipmentsGuidePage correction guidance", () => {
  it("documents numeric Released correction, Unknown, and stale-value recovery truthfully", async () => {
    const tree = await ShipmentsGuidePage({
      params: Promise.resolve({ institution: "reiman-gardens" }),
    });
    const text = textOf(tree).toLowerCase();

    expect(text).toMatch(/correct.*released.*directly/);
    expect(text).toContain("unknown");
    expect(text).toContain("read-only");
    expect(text).toContain("can intentionally differ");
    expect(text).toContain("current values are loaded");
    expect(text).toContain("your edit or removal is not applied");
    expect(text).toContain("release-associated loss cannot be removed");
    expect(text).not.toContain("reduction below a quantity you have already released is rejected");
  });
});
