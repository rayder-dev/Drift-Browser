import vm from "node:vm";
import { describe, expect, it, vi } from "vitest";
import { prelude } from "../engine/PageScripts";
import { earlyScriptSource, matchExpression, runsEarly } from "./earlyScripts";
import { parseManifest, urlMatchesPattern } from "./manifest";
import { contentScriptWrapper } from "./wrappers";

const manifest = (extra: object) =>
  parseManifest(JSON.stringify({ id: "p", name: "P", version: "1.0.0", contentScripts: [{ matches: ["*://www.youtube.com/*"], js: ["c.js"], runAt: "document_start" }], ...extra }));

// A page as the script sees it before anything on the page has run.
function page(url: string, opts: { frame?: boolean } = {}) {
  const u = new URL(url);
  const sent: { cmd: string; args: Record<string, unknown> }[] = [];
  const w: Record<string, unknown> = {
    location: { protocol: u.protocol, hostname: u.hostname, pathname: u.pathname, search: u.search },
    console: { error: () => undefined },
    ran: [],
    __driftReport: (m: string) => sent.push(JSON.parse(m)),
  };
  w.window = w;
  w.top = opts.frame ? {} : w;
  vm.createContext(w);
  vm.runInContext(prelude("S"), w);
  return { w, sent, run: (code: string) => vm.runInContext(code, w) as unknown };
}

describe("which extensions run before the page", () => {
  it("only those written for 1.0.2 or newer, so an older one keeps the moment it was written for", () => {
    const early = (m: object) => runsEarly(manifest(m), manifest(m).contentScripts[0]);
    expect(early({ minBrowserVersion: "1.0.2" })).toBe(true);
    expect(early({ minBrowserVersion: "1.1.0" })).toBe(true);
    expect(early({ minBrowserVersion: "0.2.0" })).toBe(false);
    expect(early({})).toBe(false);
    expect(early({ minBrowserVersion: "1.0.2", contentScripts: [{ matches: ["*://*/*"], js: ["c.js"] }] })).toBe(false);
  });
});

describe("the address check written into the page", () => {
  it("agrees with the browser's own", () => {
    const patterns = ["*://www.youtube.com/*", "https://*.example.com/a/*/b", "*://*/*", "http://x.org/p?q=*", "https://Y.com/(a+)$"];
    const urls = ["https://www.youtube.com/", "http://www.youtube.com/watch?v=1", "https://youtube.com/", "https://evil.com/www.youtube.com/", "https://example.com/a/1/b", "https://s.example.com/a/1/2/b", "https://notexample.com/a/1/b", "http://x.org/p?q=1", "https://x.org/p?q=1", "https://y.com/(a+)$", "https://y.com/aaa", "file:///c/x"];
    for (const p of patterns) for (const u of urls) expect(page(u).run(matchExpression([p])), `${p} ${u}`).toBe(urlMatchesPattern(u, p));
  });
});

describe("the source put into every new page", () => {
  const source = (body: string) => earlyScriptSource([{ id: "p", nonce: "N", matches: ["*://www.youtube.com/*"], body }]);

  it("runs on the extension's sites, in the top frame only", () => {
    const code = source("window.ran.push(PLUGIN_ID)");
    const ran = (url: string, frame = false) => {
      const p = page(url, { frame });
      p.run(code);
      return p.run("ran.length");
    };
    expect(ran("https://www.youtube.com/")).toBe(1);
    expect(ran("https://other.com/")).toBe(0);
    expect(ran("https://www.youtube.com/", true)).toBe(0);
  });

  it("leaves out a script that does not parse, or tries to end its wrapper, and keeps the others", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const script = (id: string, body: string) => ({ id, nonce: "N", matches: ["*://*/*"], body });
    const p = page("https://a.com/");
    p.run(earlyScriptSource([script("bad", "var = ;"), script("escape", "} catch (e) {} }); window.ran.push('out'); (function () { try {"), script("good", "window.ran.push('good')")]));
    expect(p.run("ran.join()")).toBe("good");
    expect(warn).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });

  it("an error in one script does not stop the next", () => {
    const p = page("https://a.com/");
    const script = (id: string, body: string) => ({ id, nonce: "N", matches: ["*://*/*"], body });
    p.run(earlyScriptSource([script("a", "throw new Error('x')"), script("b", "window.ran.push('b')")]));
    expect(p.run("ran.join()")).toBe("b");
  });
});

describe("a content script and the page around it", () => {
  it("a function of the page that the script calls cannot read the key from its callers", () => {
    const p = page("https://a.com/");
    p.run(`window.seen = []; window.hook = function () { var f = hook.caller, n = 0; while (f && n++ < 20) { seen.push(String(f)); try { f = f.caller; } catch (e) { f = null; } } };`);
    p.run(contentScriptWrapper("p", "window.hook(); driftPlugin.runtime.sendMessage(1); seen.push(String(driftPlugin.runtime.sendMessage));", "TOPSECRET"));
    expect(p.run("seen.length")).toBeGreaterThan(0);
    expect(p.run("seen.join()")).not.toContain("TOPSECRET");
    expect(p.sent[0].args).toEqual({ pluginId: "p", message: 1, nonce: "TOPSECRET" });
  });

  it("hears messages from its own background, which the page can neither read nor forge", () => {
    const p = page("https://a.com/");
    p.run(contentScriptWrapper("p", "driftPlugin.runtime.onMessage(function (m) { window.ran.push(m.x); window.stolen = null; try { window.stolen = window.__driftPush.arguments; } catch (e) {} });", "N"));
    p.run(`window.__driftPush(["N"], { x: "forged" }, "guess"); window.__DRIFT__.core.listen("other", function () { ran.push("eavesdropped"); });`);
    p.run(`window.__driftPush(["N"], { x: "real" }, "S")`);
    expect(p.run("ran.join()")).toBe("real");
    expect(p.run("stolen")).toBeNull();
  });

  it("one failing listener does not stop the others", () => {
    const p = page("https://a.com/");
    p.run(contentScriptWrapper("p", "driftPlugin.runtime.onMessage(function () { throw 1; }); driftPlugin.runtime.onMessage(function () { window.ran.push('second'); });", "N"));
    p.run(`window.__driftPush(["N"], null, "S")`);
    expect(p.run("ran.join()")).toBe("second");
  });
});
