import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PluginUpdater, asksForMore } from "./autoUpdate";
import { parseManifest, type PluginManifest } from "./manifest";
import { PluginsStore } from "./store";

const raw = (over: object = {}) => ({ id: "p", name: "P", version: "1.0.0", permissions: ["storage"], background: { script: "b.js" }, contentScripts: [{ matches: ["*://a.com/*"], js: ["c.js"] }], ...over });
const make = (over: object = {}): PluginManifest => parseManifest(JSON.stringify(raw(over)));

let root: string;
let store: PluginsStore;
const folder = (m: PluginManifest): string => {
  const dir = fs.mkdtempSync(path.join(root, "src-"));
  fs.writeFileSync(path.join(dir, "plugin.json"), JSON.stringify(m));
  fs.writeFileSync(path.join(dir, "b.js"), m.version);
  return dir;
};
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "drift-auto-"));
  store = new PluginsStore(path.join(root, "profile"));
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(root, { recursive: true, force: true });
});

const code = () => fs.readFileSync(store.resolveFile("p", "b.js")!, "utf8");

function updater(offered: PluginManifest, over: { enabled?: boolean; downloaded?: PluginManifest; download?: () => Promise<void> } = {}) {
  const calls = { list: 0, download: 0, stopped: [] as string[], started: [] as string[], changed: 0 };
  const u = new PluginUpdater({
    store,
    enabled: () => over.enabled ?? true,
    list: async () => (calls.list++, [{ repo: "r", tag: "v", manifest: offered }]),
    download: async (_repo, dest) => {
      calls.download++;
      if (over.download) return over.download();
      fs.cpSync(folder(over.downloaded ?? offered), dest, { recursive: true });
    },
    stop: (id) => calls.stopped.push(id),
    start: (id) => calls.started.push(id),
    changed: () => calls.changed++,
    appVersion: "1.0.2",
  });
  return { u, calls };
}

describe("does a new version ask for more", () => {
  it("more permissions or more sites do, fewer or the same do not", () => {
    expect(asksForMore(make(), make({ version: "2.0.0" }))).toBe(false);
    expect(asksForMore(make(), make({ permissions: [] }))).toBe(false);
    expect(asksForMore(make(), make({ permissions: ["storage", "history_read"] }))).toBe(true);
    expect(asksForMore(make(), make({ contentScripts: [{ matches: ["*://a.com/*", "*://b.com/*"], js: ["c.js"] }] }))).toBe(true);
    expect(asksForMore(make(), make({ contentScripts: [] }))).toBe(false);
  });
});

describe("updating by itself", () => {
  it("installs a newer version, which stays on with its permissions and data", async () => {
    store.install(make(), folder(make()));
    store.setEnabled("p", true);
    store.storageSet("p", "k", 1);
    const { u, calls } = updater(make({ version: "1.0.1" }));
    await u.check();
    expect(code()).toBe("1.0.1");
    expect(store.get("p")).toMatchObject({ enabled: true, grantedPermissions: ["storage"] });
    expect(store.storageGet("p", "k")).toBe(1);
    expect(calls).toMatchObject({ stopped: ["p"], started: ["p"], changed: 1 });
  });

  it("one that was off stays off", async () => {
    store.install(make(), folder(make()));
    const { u, calls } = updater(make({ version: "1.0.1" }));
    await u.check();
    expect(code()).toBe("1.0.1");
    expect(store.get("p")).toMatchObject({ enabled: false, grantedPermissions: [] });
    expect(calls.started).toEqual([]);
  });

  it("asks nothing of the network when switched off or when nothing is installed", async () => {
    const empty = updater(make({ version: "1.0.1" }));
    await empty.u.check();
    expect(empty.calls.list).toBe(0);
    store.install(make(), folder(make()));
    const off = updater(make({ version: "1.0.1" }), { enabled: false });
    await off.u.check();
    expect(off.calls.list).toBe(0);
  });

  it("leaves the same and an older version alone", async () => {
    store.install(make({ version: "1.0.1" }), folder(make({ version: "1.0.1" })));
    for (const version of ["1.0.1", "1.0.0"]) {
      const { u, calls } = updater(make({ version }));
      await u.check();
      expect(calls.download).toBe(0);
    }
    expect(code()).toBe("1.0.1");
  });

  it("a version that asks for more waits for the person, and the old one keeps working", async () => {
    store.install(make(), folder(make()));
    store.setEnabled("p", true);
    const { u, calls } = updater(make({ version: "2.0.0", permissions: ["storage", "history_read"] }));
    await u.check();
    expect(calls.download).toBe(0);
    expect(code()).toBe("1.0.0");
    expect(store.get("p")?.enabled).toBe(true);
    expect(u.waiting()).toEqual([{ id: "p", repo: "r", version: "2.0.0" }]);
  });

  it("goes by what was downloaded, not by what the list said", async () => {
    store.install(make(), folder(make()));
    store.setEnabled("p", true);
    const more = updater(make({ version: "2.0.0" }), { downloaded: make({ version: "2.0.0", permissions: ["storage", "history_read"] }) });
    await more.u.check();
    expect(code()).toBe("1.0.0");
    expect(more.u.waiting()).toHaveLength(1);
    const other = updater(make({ version: "2.0.0" }), { downloaded: make({ id: "someone-else", version: "2.0.0" }) });
    await other.u.check();
    expect(store.get("someone-else")).toBeUndefined();
    const old = updater(make({ version: "2.0.0" }), { downloaded: make({ version: "0.9.0" }) });
    await old.u.check();
    expect(code()).toBe("1.0.0");
  });

  it("a failed download changes nothing and never stops the extension", async () => {
    store.install(make(), folder(make()));
    store.setEnabled("p", true);
    const { u, calls } = updater(make({ version: "1.0.1" }), { download: () => Promise.reject(new Error("not signed")) });
    await u.check();
    expect(code()).toBe("1.0.0");
    expect(store.get("p")?.enabled).toBe(true);
    expect(calls.stopped).toEqual([]);
  });

  it("two checks at once are one", async () => {
    store.install(make(), folder(make()));
    const { u, calls } = updater(make({ version: "1.0.1" }));
    await Promise.all([u.check(), u.check()]);
    expect(calls.list).toBe(1);
  });
});
