import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { JSDOM } from "jsdom";

const build = fileURLToPath(new URL("../../scripts/version-assets.mjs", import.meta.url));
function stage(t, theme) {
  const root = mkdtempSync(join(tmpdir(), "web-assets-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  cpSync(new URL("../../public/", import.meta.url), root, { recursive: true });
  if (theme) writeFileSync(join(root, "theme.css"), theme);
  execFileSync(process.execPath, [build, root]);
  return root;
}

test("Production assets share one deterministic prefix across pages, imports and fonts", t => {
  const root = stage(t);
  const read = path => readFileSync(join(root, path), "utf8");
  const prefix = read("landing.html").match(/src="\/assets\/(immutable\/[a-f0-9]{64}\/)workspace\/entry.js"/)?.[1];
  assert.ok(prefix);
  for (const name of ["landing", "index", "google-callback", "facebook-callback", "privacy", "desk/index"]) {
    const { document } = new JSDOM(read(name + ".html")).window;
    const refs = document.querySelectorAll("script[src],link[rel=stylesheet],link[rel=modulepreload]");
    assert.ok(refs.length);
    for (const ref of refs) {
      const url = ref.getAttribute("src") || ref.getAttribute("href");
      assert.ok(url.startsWith("/assets/" + prefix), url);
      const path = url.slice(8 + prefix.length);
      assert.equal(read(prefix + path), read(path));
    }
  }
  assert.match(read("landing.html"), /src="\/assets\/brand\//);
  for (const file of ["workspace-route.js", "admin.js", "browser-access.js", "guest/shell.js", "guest/workspace.js", "guest/workspace.css",
    "workspace/directory.js", "workspace/directory-api.js", "workspace/public-directory.js",
    "workspace/specialist.js", "workspace/specialist.css",
    "workspace/directory.css", "workspace/hosted.css", "workspace/hosted.js", "workspace/hosted-api.js", "workspace/hosted-request.js", "workspace/hosted-budget.js", "workspace/credits.js",
    "workspace/introduction.js", "workspace/introduction.css", "workspace/billing.js", "workspace/billing-links.js",
    "workspace/top-up.js", "workspace/paddle.js", "landing-flight.js",
    "fonts/instrument-serif-italic.woff2", "vendor/marked.js"]) {
    assert.deepEqual(readFileSync(join(root, prefix, file)), readFileSync(join(root, file)));
  }
  assert.throws(() => execFileSync(process.execPath, [build, root], { stdio: "pipe" }));
  for (const [theme, identical] of [["", true], ["body { color: #333 }", false]]) {
    const other = readFileSync(join(stage(t, theme), "index.html"), "utf8");
    assert.equal(other.includes(prefix), identical);
  }
});
