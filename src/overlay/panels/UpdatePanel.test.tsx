import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setUiLanguage } from "../../i18n";

const api = vi.hoisted(() => ({ installUpdateNow: vi.fn(() => Promise.resolve()), postponeUpdate: vi.fn(() => Promise.resolve()), resizeOverlay: vi.fn(() => Promise.resolve()) }));
const emitTo = vi.hoisted(() => vi.fn(() => Promise.resolve()));
vi.mock("../../lib/ipcApi", () => api);
vi.mock("@ipc/event", () => ({ emitTo }));
vi.mock("../../lib/windowLabel", () => ({ windowLabel: () => "main" }));

import { UpdatePanel } from "./UpdatePanel";

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  setUiLanguage("ru");
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  setUiLanguage("en");
});

it("restarts or puts the update off, and takes no focus by itself", async () => {
  render(<UpdatePanel payload={{ version: "9.0.0", installing: false }} />);
  expect(screen.getByText("Drift 9.0.0 готов")).toBeInTheDocument();
  expect(document.body).toHaveFocus();
  await userEvent.click(screen.getByRole("button", { name: "Позже" }));
  expect(api.postponeUpdate).toHaveBeenCalledTimes(1);
  await userEvent.click(screen.getByRole("button", { name: "Перезапустить" }));
  expect(api.installUpdateNow).toHaveBeenCalledTimes(1);
});

it("opens what changed in that very version", async () => {
  render(<UpdatePanel payload={{ version: "9.0.0", installing: false }} />);
  await userEvent.click(screen.getByRole("button", { name: "Что нового" }));
  expect(emitTo).toHaveBeenCalledWith("main", "open-new-tab", { url: "https://github.com/rayder-dev/drift-browser/releases/tag/v9.0.0" });
});

it("explains the restart and offers nothing more to press", () => {
  render(<UpdatePanel payload={{ version: "9.0.0", installing: true }} />);
  expect(screen.getByText("Drift закроется и через несколько секунд откроется снова.")).toBeInTheDocument();
  expect(screen.queryByRole("button")).toBeNull();
});
