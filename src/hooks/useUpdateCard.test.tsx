import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const handlers = new Map<string, ((e: { payload: unknown }) => void)[]>();
const showOverlay = vi.fn((..._args: unknown[]) => Promise.resolve());
const hideOverlayIf = vi.fn((..._args: unknown[]) => Promise.resolve());

vi.mock("../lib/events", () => ({
  listen: (name: string, fn: (e: { payload: unknown }) => void) => {
    handlers.set(name, [...(handlers.get(name) ?? []), fn]);
    return Promise.resolve(() => handlers.set(name, (handlers.get(name) ?? []).filter((f) => f !== fn)));
  },
}));
vi.mock("../lib/ipcApi", () => ({
  getUpdateState: () => Promise.resolve({ kind: "idle" }),
  showOverlay: (...args: unknown[]) => showOverlay(...args),
  hideOverlayIf: (...args: unknown[]) => hideOverlayIf(...args),
}));

const { useUpdateCard } = await import("./useUpdateCard");

function emit(name: string, payload: unknown = null) {
  act(() => handlers.get(name)?.forEach((fn) => fn({ payload })));
  act(() => void vi.advanceTimersByTime(1000));
}
const ready = { kind: "ready", version: "9.0.0", postponed: false };

async function start(blocked = false) {
  const hook = renderHook((p: { right: number; top: number; blocked: boolean }) => useUpdateCard(p), {
    initialProps: { right: 1200, top: 90, blocked },
  });
  await act(async () => {});
  return hook;
}

beforeEach(() => {
  vi.useFakeTimers();
  handlers.clear();
  showOverlay.mockClear();
  hideOverlayIf.mockClear();
});
afterEach(() => vi.useRealTimers());

it("shows the card in the top right corner once an update is ready", async () => {
  await start();
  expect(showOverlay).not.toHaveBeenCalled();
  emit("update-state", ready);
  expect(showOverlay).toHaveBeenCalledTimes(1);
  const [kind, rect, payload] = showOverlay.mock.calls[0] as [string, { left: number; top: number; width: number }, unknown];
  expect(kind).toBe("update-ready");
  expect(rect.left + rect.width).toBeLessThanOrEqual(1200);
  expect(rect.left).toBeGreaterThan(700);
  expect(rect.top).toBeGreaterThanOrEqual(90);
  expect(payload).toEqual({ version: "9.0.0", installing: false });
});

it("waits for an open menu and comes back after it closes", async () => {
  await start();
  emit("overlay-opened", { kind: "media" });
  emit("update-state", ready);
  expect(showOverlay).not.toHaveBeenCalled();
  emit("overlay-closed");
  expect(showOverlay).toHaveBeenCalledTimes(1);
});

it("goes away in every window when the update is put off", async () => {
  await start();
  emit("update-state", ready);
  emit("overlay-opened", { kind: "update-ready" });
  emit("update-state", { ...ready, postponed: true });
  expect(hideOverlayIf).toHaveBeenCalledWith("update-ready");
  showOverlay.mockClear();
  emit("overlay-closed");
  expect(showOverlay).not.toHaveBeenCalled();
});

it("keeps out of the way of a full-screen video or a dialog", async () => {
  const hook = await start(true);
  emit("update-state", ready);
  expect(showOverlay).not.toHaveBeenCalled();
  hook.rerender({ right: 1200, top: 90, blocked: false });
  act(() => void vi.advanceTimersByTime(1000));
  expect(showOverlay).toHaveBeenCalledTimes(1);
  hook.rerender({ right: 1200, top: 90, blocked: true });
  expect(hideOverlayIf).toHaveBeenCalledWith("update-ready");
});

it("follows the window when its size changes", async () => {
  const hook = await start();
  emit("update-state", ready);
  emit("overlay-opened", { kind: "update-ready" });
  showOverlay.mockClear();
  hook.rerender({ right: 900, top: 90, blocked: false });
  act(() => void vi.advanceTimersByTime(1000));
  const rect = showOverlay.mock.calls[0][1] as { left: number; width: number };
  expect(rect.left + rect.width).toBeLessThanOrEqual(900);
});

it("says Drift is restarting even if the card had been put off", async () => {
  await start();
  emit("update-state", { ...ready, postponed: true });
  emit("update-state", { kind: "installing", version: "9.0.0" });
  expect(showOverlay.mock.calls[0][2]).toEqual({ version: "9.0.0", installing: true });
});
