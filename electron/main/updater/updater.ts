import { app } from "electron";
import { autoUpdater } from "electron-updater";

const FIRST_CHECK_MS = 30_000;
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;
const READ_BEFORE_RESTART_MS = 1500;

interface UpdaterDeps {
  enabled: () => boolean;
}

export type UpdateState =
  | { kind: "unavailable" }
  | { kind: "off" }
  | { kind: "idle" }
  | { kind: "checking" }
  | { kind: "up-to-date" }
  | { kind: "downloading"; version: string; percent: number }
  | { kind: "ready"; version: string; postponed: boolean }
  | { kind: "installing"; version: string }
  | { kind: "error"; message: string };

let state: UpdateState = { kind: "unavailable" };
const listeners: ((s: UpdateState) => void)[] = [];

function setState(next: UpdateState): void {
  state = next;
  for (const fn of listeners) {
    try {
      fn(state);
    } catch (e) {
      console.error("an update state listener failed:", e);
    }
  }
}

export function updateState(): UpdateState {
  return state;
}

export function onUpdateState(fn: (s: UpdateState) => void): void {
  listeners.push(fn);
}

let checkNow: (() => void) | null = null;

export function checkForUpdatesNow(): void {
  checkNow?.();
}

export function updatesPossible(): boolean {
  return app.isPackaged && process.env.DRIFT_SMOKE !== "1" && process.env.DRIFT_NO_UPDATE !== "1";
}

let restart: ReturnType<typeof setTimeout> | undefined;

export function installUpdateNow(): void {
  if (state.kind !== "ready") return;
  setState({ kind: "installing", version: state.version });
  restart = setTimeout(() => autoUpdater.quitAndInstall(true, true), READ_BEFORE_RESTART_MS);
}

export function postponeUpdate(): void {
  if (state.kind === "ready") setState({ ...state, postponed: true });
}

function settled(): boolean {
  return state.kind === "ready" || state.kind === "installing";
}

export function startUpdater(deps: UpdaterDeps): void {
  if (!updatesPossible()) return;
  setState(deps.enabled() ? { kind: "idle" } : { kind: "off" });
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.allowPrerelease = false;
  autoUpdater.on("error", (e) => {
    console.warn("update check failed:", e == null ? "unknown" : e.message);
    if (state.kind === "installing") {
      clearTimeout(restart);
      setState({ kind: "ready", version: state.version, postponed: false });
    } else if (state.kind !== "ready") {
      setState({ kind: "error", message: e == null ? "unknown" : e.message });
    }
  });
  autoUpdater.on("checking-for-update", () => {
    if (!settled() && state.kind !== "downloading") setState({ kind: "checking" });
  });
  autoUpdater.on("update-not-available", () => {
    if (!settled()) setState({ kind: "up-to-date" });
  });
  autoUpdater.on("update-available", (info) => {
    if (!settled()) setState({ kind: "downloading", version: info.version, percent: 0 });
  });
  autoUpdater.on("download-progress", (p) => {
    if (state.kind === "downloading") setState({ kind: "downloading", version: state.version, percent: Math.max(0, Math.min(100, Math.floor(p.percent))) });
  });
  autoUpdater.on("update-downloaded", (info) => {
    if (state.kind === "installing") return;
    const known = state.kind === "ready" && state.version === info.version;
    if (!known) setState({ kind: "ready", version: info.version, postponed: false });
  });
  const check = (asked = false): void => {
    if (!asked && !deps.enabled()) {
      if (!settled()) setState({ kind: "off" });
      return;
    }
    if (state.kind === "checking" || state.kind === "downloading" || settled()) return;
    autoUpdater.checkForUpdates().catch((e: Error) => console.warn("update check failed:", e.message));
  };
  checkNow = () => check(true);
  setTimeout(() => check(), FIRST_CHECK_MS).unref();
  setInterval(() => check(), CHECK_EVERY_MS).unref();
}
