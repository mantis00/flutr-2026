import {
  buildConflictRecoveryMessage,
  buildMissingResourceMessage,
  describeConflictReason,
} from "@/components/tenant/shipments/conflict-recovery-message";
import {
  RELEASE_CLAMP_CONFIRMATION_REQUIRED_MESSAGE,
  RELEASE_STALE_STATE_MESSAGE,
  SHIPMENT_ITEM_REFERENCED_MESSAGE,
  SHIPMENT_ITEMS_CHANGED_MESSAGE,
} from "@/lib/conflict-messages";
import { RELEASE_ERRORS } from "@/lib/queries/releases";

jest.mock("@/lib/db", () => ({ db: {} }));

describe("shared conflict message text", () => {
  it("is the text the release queries throw, so the editors can recognize it", () => {
    expect(RELEASE_ERRORS.STALE_RELEASE_STATE).toBe(RELEASE_STALE_STATE_MESSAGE);
    expect(RELEASE_ERRORS.CLAMP_CONFIRMATION_REQUIRED).toBe(
      RELEASE_CLAMP_CONFIRMATION_REQUIRED_MESSAGE,
    );
  });

  it.each([
    RELEASE_STALE_STATE_MESSAGE,
    RELEASE_CLAMP_CONFIRMATION_REQUIRED_MESSAGE,
    SHIPMENT_ITEMS_CHANGED_MESSAGE,
    SHIPMENT_ITEM_REFERENCED_MESSAGE,
  ])("never instructs the caller to reload: %s", (message) => {
    expect(message).not.toMatch(/reload/i);
  });
});

describe("describeConflictReason", () => {
  it.each([
    ["release", RELEASE_STALE_STATE_MESSAGE],
    ["release", RELEASE_CLAMP_CONFIRMATION_REQUIRED_MESSAGE],
    ["shipment", SHIPMENT_ITEMS_CHANGED_MESSAGE],
    ["release", undefined],
    ["shipment", "   "],
  ] as const)("treats %s conflict %p as a concurrent change", (entity, message) => {
    expect(describeConflictReason(entity, message)).toBe(
      `This ${entity} changed after you opened it.`,
    );
  });

  it("explains a release-history reference in plain words", () => {
    expect(describeConflictReason("shipment", SHIPMENT_ITEM_REFERENCED_MESSAGE)).toBe(
      "A species you removed is part of a release's history, so it can't be removed.",
    );
  });

  it("passes other business-rule conflicts through as one sentence", () => {
    expect(
      describeConflictReason(
        "shipment",
        "Released cannot exceed number received minus total losses",
      ),
    ).toBe("Released cannot exceed number received minus total losses.");
    expect(describeConflictReason("release", "Already a sentence.")).toBe("Already a sentence.");
  });
});

describe("buildConflictRecoveryMessage", () => {
  it("release save, recovered", () => {
    expect(
      buildConflictRecoveryMessage({
        entity: "release",
        action: "save",
        outcome: "recovered",
        serverMessage: RELEASE_STALE_STATE_MESSAGE,
      }),
    ).toBe(
      "This release changed after you opened it. Your changes were not saved. The latest values are now shown. Review them and save again if needed.",
    );
  });

  it("release delete, recovered — names the delete, not a save", () => {
    const message = buildConflictRecoveryMessage({
      entity: "release",
      action: "delete",
      outcome: "recovered",
      serverMessage: RELEASE_CLAMP_CONFIRMATION_REQUIRED_MESSAGE,
    });
    expect(message).toBe(
      "This release changed after you opened it. The release was not deleted. The latest values are now shown. Review them before deleting again.",
    );
    expect(message).not.toMatch(/save/i);
  });

  it("shipment save, recovered after an item changed or was removed", () => {
    expect(
      buildConflictRecoveryMessage({
        entity: "shipment",
        action: "save",
        outcome: "recovered",
        serverMessage: SHIPMENT_ITEMS_CHANGED_MESSAGE,
      }),
    ).toBe(
      "This shipment changed after you opened it. Your changes were not saved. The latest values are now shown. Review them and save again if needed.",
    );
  });

  it("shipment save blocked by a release reference", () => {
    expect(
      buildConflictRecoveryMessage({
        entity: "shipment",
        action: "save",
        outcome: "recovered",
        serverMessage: SHIPMENT_ITEM_REFERENCED_MESSAGE,
      }),
    ).toBe(
      "A species you removed is part of a release's history, so it can't be removed. Your changes were not saved. The latest values are now shown. Review them and save again if needed.",
    );
  });

  it.each(["save", "delete"] as const)(
    "%s with a failed reload asks for an explicit retry, not a reload",
    (action) => {
      const message = buildConflictRecoveryMessage({
        entity: "release",
        action,
        outcome: "reload-failed",
        serverMessage: RELEASE_STALE_STATE_MESSAGE,
      });
      expect(message).toContain("The latest values could not be loaded.");
      expect(message).toContain("retry loading current values");
      expect(message).not.toContain("are now shown");
    },
  );

  it.each([
    ["release", "save"],
    ["release", "delete"],
    ["shipment", "save"],
  ] as const)("%s %s, recovered: never says to reload", (entity, action) => {
    const message = buildConflictRecoveryMessage({
      entity,
      action,
      outcome: "recovered",
      serverMessage: entity === "release" ? RELEASE_STALE_STATE_MESSAGE : undefined,
    });
    expect(message).not.toMatch(/reload/i);
    expect(message).toContain("The latest values are now shown.");
  });
});

describe("buildMissingResourceMessage", () => {
  it("states the resource is gone and what did not happen", () => {
    expect(buildMissingResourceMessage({ entity: "release", action: "delete" })).toBe(
      "This release no longer exists. It may have been deleted by someone else. The release was not deleted.",
    );
    expect(buildMissingResourceMessage({ entity: "shipment", action: "save" })).toBe(
      "This shipment no longer exists. It may have been deleted by someone else. Your changes were not saved.",
    );
  });

  it("offers nothing to retry", () => {
    expect(buildMissingResourceMessage({ entity: "shipment" })).not.toMatch(/retry|reload/i);
  });
});
