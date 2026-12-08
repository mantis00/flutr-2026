import { focusRestoreTarget, openerFrom } from "@/hooks/use-dialog-focus-restore";

function element(isConnected = true) {
  return { isConnected, focus: jest.fn() };
}

describe("openerFrom", () => {
  const body = { tag: "body" };

  it("remembers the element that held focus when the dialog opened", () => {
    const button = { tag: "button" };
    expect(openerFrom(button, body)).toBe(button);
  });

  it("remembers nothing when focus was on <body> or nowhere", () => {
    expect(openerFrom(body, body)).toBeNull();
    expect(openerFrom(null, body)).toBeNull();
  });
});

describe("focusRestoreTarget", () => {
  const body = { tag: "body" };

  it("returns the opener when focus fell to <body> on close", () => {
    const opener = element();
    expect(focusRestoreTarget({ opener, activeElement: body, body, defaultPrevented: false })).toBe(
      opener,
    );
  });

  it("treats no active element like <body>", () => {
    const opener = element();
    expect(focusRestoreTarget({ opener, activeElement: null, body, defaultPrevented: false })).toBe(
      opener,
    );
  });

  it("defers to a caller that prevented the default", () => {
    expect(
      focusRestoreTarget({ opener: element(), activeElement: body, body, defaultPrevented: true }),
    ).toBeNull();
  });

  it("does nothing when the opener has left the document (removed row, swapped-out button)", () => {
    expect(
      focusRestoreTarget({
        opener: element(false),
        activeElement: body,
        body,
        defaultPrevented: false,
      }),
    ).toBeNull();
  });

  it("does not steal focus that something else already holds", () => {
    expect(
      focusRestoreTarget({
        opener: element(),
        activeElement: { tag: "input" },
        body,
        defaultPrevented: false,
      }),
    ).toBeNull();
  });

  it("does nothing without an opener", () => {
    expect(
      focusRestoreTarget({ opener: null, activeElement: body, body, defaultPrevented: false }),
    ).toBeNull();
  });
});
