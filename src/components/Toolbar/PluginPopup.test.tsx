// @vitest-environment jsdom
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ipc = vi.hoisted(() => ({
  openPluginPopup: vi.fn(() => Promise.resolve()),
  closePluginPopup: vi.fn(() => Promise.resolve()),
  runPluginCommand: vi.fn(() => Promise.resolve()),
  setChromeRaised: vi.fn((_raised: boolean) => Promise.resolve()),
  hideOverlay: vi.fn(() => Promise.resolve()),
  pluginFileUrl: () => "",
}));
const overlay = vi.hoisted(() => ({ setChromeOverlayOpen: vi.fn() }));
vi.mock("../../lib/chromeOverlay", () => overlay);
vi.mock("../../lib/ipcApi", () => ipc);
vi.mock("../../plugin-page/PluginFrame", () => ({ PluginFrame: () => <div data-testid="frame" /> }));
vi.mock("../../lib/overlayState", () => ({ useAnyOverlayOpen: () => false }));
vi.mock("./PluginView", () => ({ PluginViewButton: () => null }));
vi.mock("../../state/useTabSystem", () => ({
  useTabSystem: () => ({ settings: { tabLayout: "horizontal", showBookmarksBar: true, compactUi: false, sidebarCollapsed: false } }),
}));

import { PluginToolButton } from "./PluginPopup";
import { ToolShelf } from "./ToolShelf";
import type { PluginButtonView } from "../../lib/ipcApi";

const button = (action: string) =>
  ({ command: "open-settings", placement: "toolbar", action, icon: null, title: "CleanTube", titles: {}, disabled: false, hidden: false }) as unknown as PluginButtonView;

let root: Root;
let host: HTMLDivElement;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.clearAllMocks();
});

const click = async (el: Element | null) => {
  await act(async () => {
    el!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await new Promise((r) => setTimeout(r, 20));
  });
};

describe("an extension's button on the toolbar", () => {
  it("opens its page in a panel under the button when it asks for a popup", async () => {
    act(() => root.render(<PluginToolButton pluginId="cleantube" button={button("popup")} />));
    await click(host.querySelector("button"));
    expect(ipc.openPluginPopup).toHaveBeenCalledWith("cleantube");
    expect(ipc.runPluginCommand).not.toHaveBeenCalled();
    expect(document.querySelector('[role="dialog"] [data-testid="frame"]')).not.toBeNull();
  });

  it("lies over the page instead of pushing it down, and lets the page back up when closed", async () => {
    act(() => root.render(<PluginToolButton pluginId="cleantube" button={button("popup")} />));
    await click(host.querySelector("button"));
    expect(overlay.setChromeOverlayOpen).not.toHaveBeenCalled();
    expect(ipc.setChromeRaised.mock.calls).toEqual([[true]]);
    await click(host.querySelector("button"));
    expect(ipc.setChromeRaised.mock.calls).toEqual([[true], [false]]);
  });

  it("closing it in the shelf leaves the shelf over the page", async () => {
    act(() => root.render(<ToolShelf items={["plugin:cleantube:open-settings"]} renderTool={() => <PluginToolButton pluginId="cleantube" button={button("popup")} />} renderPluginGlyph={() => null} active={false} />));
    await click(host.querySelector("button"));
    const tool = document.querySelector('[role="group"] button');
    await click(tool);
    await click(tool);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(ipc.setChromeRaised.mock.calls).toEqual([[true]]);
    await click(host.querySelector("button"));
    expect(ipc.setChromeRaised.mock.calls).toEqual([[true], [false]]);
  });

  it("still runs its command when it does not", async () => {
    act(() => root.render(<PluginToolButton pluginId="stash" button={button("command")} />));
    await click(host.querySelector("button"));
    expect(ipc.runPluginCommand).toHaveBeenCalledWith("stash", "open-settings");
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it("keeps the shelf open under its popup, and other tools still close the shelf", async () => {
    act(() =>
      root.render(
        <ToolShelf
          items={["plugin:cleantube:open-settings", "plugin:stash:open-settings"]}
          renderTool={(id) => <PluginToolButton pluginId={id.split(":")[1]} button={button(id.includes("cleantube") ? "popup" : "command")} />}
          renderPluginGlyph={() => null}
          active={false}
        />,
      ),
    );
    await click(host.querySelector("button"));
    const tools = () => document.querySelectorAll('[role="group"] button');
    expect(tools()).toHaveLength(2);
    await click(tools()[0]);
    expect(document.querySelector('[role="dialog"] [data-testid="frame"]')).not.toBeNull();
    await click(tools()[1]);
    expect(tools()).toHaveLength(0);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });
});
