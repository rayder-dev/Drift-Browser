import { act, render, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { setUiLanguage } from "../i18n";
import { PluginFrame } from "./PluginFrame";

vi.mock("../lib/events", () => ({ listen: () => Promise.resolve(() => {}) }));
vi.mock("../lib/ipcApi", () => ({
  pluginFileUrl: () => "about:blank",
  pluginPageInfo: () => Promise.resolve({ id: "p", name: "Plugin", names: { ru: "Расширение" }, page: "page.html", icon: null }),
  pluginPageSend: vi.fn(),
  pluginPageStorageGet: vi.fn(),
}));

afterEach(() => setUiLanguage("en"));

it("tells an open extension page, and the tab's title, about a new language", async () => {
  setUiLanguage("en");
  const { container } = render(<PluginFrame pluginId="p" themeKey="dark" />);
  await waitFor(() => expect(container.querySelector("iframe")).not.toBeNull());
  await waitFor(() => expect(document.title).toBe("Plugin"));
  const post = vi.spyOn(container.querySelector("iframe")!.contentWindow!, "postMessage");

  act(() => setUiLanguage("ru"));

  await waitFor(() => expect(post).toHaveBeenCalledWith(expect.objectContaining({ kind: "drift-init", lang: "ru" }), "*"));
  expect(document.title).toBe("Расширение");
});
