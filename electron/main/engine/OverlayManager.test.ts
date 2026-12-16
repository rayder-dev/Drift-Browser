import { expect, it, vi } from "vitest";

vi.mock("electron", () => ({ WebContentsView: class {} }));
vi.mock("../security", () => ({ lockUiNavigation: () => {} }));

const { OverlayManager } = await import("./OverlayManager");

function showing(kind: string) {
  const win = { overlayKind: kind as string | null, overlay: null, sendToBoth: vi.fn(), visibleViews: () => [] };
  const overlays = new OverlayManager({} as never, "", () => {});
  return { win, overlays };
}

it("keeps the update card when a page is clicked or the toolbar closes its menus", () => {
  const { win, overlays } = showing("update-ready");
  overlays.dismissOnPageClick(win as never);
  overlays.closeMenus(win as never);
  expect(win.overlayKind).toBe("update-ready");
});

it("still closes an ordinary menu both ways", () => {
  const one = showing("media");
  one.overlays.dismissOnPageClick(one.win as never);
  expect(one.win.overlayKind).toBeNull();
  const two = showing("media");
  two.overlays.closeMenus(two.win as never);
  expect(two.win.overlayKind).toBeNull();
});
