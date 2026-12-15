import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AvailablePlugin } from "./catalog";
import { asksForMore, isCompatibleWith, isOlderVersion, parseManifest, validateManifest } from "./manifest";
import type { PluginsStore } from "./store";

export { asksForMore };

const FIRST_CHECK_MS = 60_000;
const CHECK_EVERY_MS = 24 * 60 * 60 * 1000;

export interface WaitingUpdate {
  id: string;
  repo: string;
  version: string;
}

interface UpdaterDeps {
  store: PluginsStore;
  enabled: () => boolean;
  list: () => Promise<AvailablePlugin[]>;
  // Fills the folder with a release whose signature has been checked, or throws.
  download: (repo: string, dest: string) => Promise<void>;
  stop: (id: string) => void;
  start: (id: string) => void;
  changed: () => void;
  appVersion: string;
}

export class PluginUpdater {
  private readonly held = new Map<string, WaitingUpdate>();
  private running: Promise<void> | null = null;

  constructor(private readonly deps: UpdaterDeps) {}

  schedule(): void {
    setTimeout(() => void this.check(), FIRST_CHECK_MS).unref();
    setInterval(() => void this.check(), CHECK_EVERY_MS).unref();
  }

  // Newer versions that ask for more than was agreed to: only the person can install these.
  waiting(): WaitingUpdate[] {
    return [...this.held.values()].filter((w) => {
      const installed = this.deps.store.get(w.id);
      return !!installed && isOlderVersion(installed.manifest.version, w.version);
    });
  }

  check(): Promise<void> {
    this.running ??= this.run().finally(() => (this.running = null));
    return this.running;
  }

  private async run(): Promise<void> {
    if (!this.deps.enabled() || this.deps.store.list().length === 0) return;
    let offers: AvailablePlugin[];
    try {
      offers = await this.deps.list();
    } catch (e) {
      console.warn("extension update check failed:", (e as Error).message);
      return;
    }
    for (const offer of offers) {
      try {
        await this.update(offer);
      } catch (e) {
        console.warn(`extension ${offer.manifest.id} was not updated:`, (e as Error).message);
      }
    }
  }

  private async update(offer: AvailablePlugin): Promise<void> {
    const { store } = this.deps;
    const id = offer.manifest.id;
    const before = store.get(id);
    if (!before || !isOlderVersion(before.manifest.version, offer.manifest.version)) return;
    const hold = (version: string) => {
      this.held.set(id, { id, repo: offer.repo, version });
      this.deps.changed();
    };
    if (asksForMore(before.manifest, offer.manifest)) return hold(offer.manifest.version);

    const staging = fs.mkdtempSync(path.join(os.tmpdir(), "drift-plugin-"));
    try {
      await this.deps.download(offer.repo, staging);
      // The list was only an announcement: what counts is the signed file that came.
      const manifest = parseManifest(fs.readFileSync(path.join(staging, "plugin.json"), "utf8"));
      validateManifest(manifest);
      if (manifest.id !== id) throw new Error(`the release is of another extension, "${manifest.id}"`);
      if (!isCompatibleWith(manifest, this.deps.appVersion)) throw new Error("the release needs a newer Drift");
      // Looked up again: it may have been removed, switched or updated by hand during the download.
      const now = store.get(id);
      if (!now || !isOlderVersion(now.manifest.version, manifest.version)) return;
      if (asksForMore(now.manifest, manifest)) return hold(manifest.version);

      this.deps.stop(id);
      try {
        store.install(manifest, staging);
      } finally {
        if (store.get(id)?.enabled) this.deps.start(id);
      }
      this.held.delete(id);
      this.deps.changed();
    } finally {
      fs.rmSync(staging, { recursive: true, force: true });
    }
  }
}
