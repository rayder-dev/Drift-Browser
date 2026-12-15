import vm from "node:vm";
import { semverParts, splitPattern, type ContentScriptEntry, type PluginManifest } from "./manifest";
import { contentScriptWrapper } from "./wrappers";

// Before this version `document_start` was accepted but ignored, so a plugin that names it and an older browser was
// written, and tried, to run after the page had loaded.
const EARLY_SINCE: [number, number, number] = [1, 0, 2];

export function runsEarly(manifest: PluginManifest, entry: ContentScriptEntry): boolean {
  if (entry.runAt !== "document_start") return false;
  const min = semverParts(manifest.minBrowserVersion ?? "");
  if (!min) return false;
  for (let i = 0; i < 3; i++) if (min[i] !== EARLY_SINCE[i]) return min[i] > EARLY_SINCE[i];
  return true;
}

const escape = (s: string): string => s.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&");

// The same decision as urlMatchesPattern, as an expression for the page: one source serves every address a tab visits.
export function matchExpression(patterns: string[]): string {
  const tests = patterns.flatMap((pattern) => {
    const parts = splitPattern(pattern);
    if (!parts) return [];
    const [scheme, host, path] = parts;
    const bare = host.toLowerCase();
    const schemeRe = scheme === "*" ? "https?" : escape(scheme.toLowerCase());
    const hostRe = bare === "*" ? "[^/]+" : bare.startsWith("*.") ? `(?:[^/]+\\.)?${escape(bare.slice(2))}` : escape(bare);
    const pathRe = path.split("*").map(escape).join("[\\s\\S]*");
    return [`new RegExp(${JSON.stringify(`^${schemeRe}://${hostRe}${pathRe}$`)}).test(location.protocol + "//" + location.hostname + location.pathname + location.search)`];
  });
  return tests.length === 0 ? "false" : `(${tests.join(" || ")})`;
}

export interface EarlyScript {
  id: string;
  nonce: string;
  matches: string[];
  body: string;
}

// This text is joined with the browser's own page scripts (ad blocking, privacy), so a script that does not parse, or that
// closes its wrapper and goes on outside it, must be left out: it would take all of them down.
export function earlyScriptSource(scripts: EarlyScript[]): string {
  return scripts
    .flatMap((s) => {
      try {
        vm.compileFunction(s.body, ["driftPlugin", "PLUGIN_ID"]);
      } catch (e) {
        console.warn(`plugin ${s.id}: a content script was left out:`, (e as Error).message);
        return [];
      }
      return [`if (window === window.top && ${matchExpression(s.matches)}) ${contentScriptWrapper(s.id, s.body, s.nonce)}`];
    })
    .join("\n");
}
