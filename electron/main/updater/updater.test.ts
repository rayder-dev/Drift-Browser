import { EventEmitter } from "node:events";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const updater = Object.assign(new EventEmitter(), {
  quitAndInstall: vi.fn(),
  checkForUpdates: vi.fn(() => Promise.resolve()),
});
const showMessageBox = vi.fn(() => Promise.resolve({ response: 1 }));

vi.mock("electron", () => ({ app: { isPackaged: true }, dialog: { showMessageBox } }));
vi.mock("electron-updater", () => ({ autoUpdater: updater }));

let mod: typeof import("./updater");

beforeEach(async () => {
  vi.useFakeTimers();
  vi.resetModules();
  updater.removeAllListeners();
  updater.quitAndInstall.mockReset();
  showMessageBox.mockClear();
  mod = await import("./updater");
  mod.startUpdater({ enabled: () => true });
});

afterEach(() => vi.useRealTimers());

it("announces a downloaded update without a system dialog", () => {
  updater.emit("update-downloaded", { version: "9.0.0" });
  expect(mod.updateState()).toEqual({ kind: "ready", version: "9.0.0", postponed: false });
  expect(showMessageBox).not.toHaveBeenCalled();
});

it("stays quiet about a version that was put off, and speaks up about the next one", () => {
  updater.emit("update-downloaded", { version: "9.0.0" });
  mod.postponeUpdate();
  updater.emit("update-downloaded", { version: "9.0.0" });
  expect(mod.updateState()).toMatchObject({ kind: "ready", postponed: true });
  updater.emit("update-downloaded", { version: "9.0.1" });
  expect(mod.updateState()).toMatchObject({ version: "9.0.1", postponed: false });
});

it("says it is restarting, then installs once without a window and opens Drift again", () => {
  updater.emit("update-downloaded", { version: "9.0.0" });
  mod.installUpdateNow();
  mod.installUpdateNow();
  expect(mod.updateState()).toEqual({ kind: "installing", version: "9.0.0" });
  expect(updater.quitAndInstall).not.toHaveBeenCalled();
  vi.advanceTimersByTime(5000);
  expect(updater.quitAndInstall).toHaveBeenCalledTimes(1);
  expect(updater.quitAndInstall).toHaveBeenCalledWith(true, true);
});

it("offers the update again when the installer could not be started", () => {
  updater.emit("update-downloaded", { version: "9.0.0" });
  mod.installUpdateNow();
  updater.emit("error", new Error("no installer"));
  expect(mod.updateState()).toEqual({ kind: "ready", version: "9.0.0", postponed: false });
});

it("installs nothing before an update is ready", () => {
  mod.installUpdateNow();
  vi.advanceTimersByTime(5000);
  expect(updater.quitAndInstall).not.toHaveBeenCalled();
});
