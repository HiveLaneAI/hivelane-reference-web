import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { mountLive } from "../../public/workspace/live.js";
import { isWorkspaceRoute } from "../../public/workspace-route.js";

const html = readFileSync(new URL("../../public/index.html", import.meta.url), "utf8");

test("Authentication preserves task and management routes without carrying external URLs or drafts", () => {
  for (const route of ["#tasks", "#task/test_01", "#service/legacy%3A01", "#agents", "#settings/worker",
    "#settings/worker/new", "#settings/worker/routine", "#settings/worker/abc", "#settings/connection",
    "#network/friends", "#network/workers", "#settings/profile", "#settings/sources", "#account", "#board"]) {
    assert.ok(isWorkspaceRoute(route), route);
  }
  for (const route of ["#task/test?draft=secret", "#settings/worker/../../me", "#network/member/../other",
    "#service/https://elsewhere.test", "#account?next=other", "#service/one%2ftwo", "#tasks/other"]) {
    assert.equal(isWorkspaceRoute(route), false, route);
  }
});

test("Members navigate, configure and return to the same shell without guest assets or a second inbox", async t => {
  const dom = new JSDOM(html, { url: "https://example.test/app#chat" });
  const { window } = dom;
  const { document } = window;
  const $ = id => document.getElementById(id);
  const me = { username: "sample", account_id: "owner", agent_id: "my-agent" };
  const managed = [];
  const calls = [];
  for (const [key, value] of Object.entries({ window, document, location: window.location })) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => { if (old) Object.defineProperty(globalThis, key, old); else delete globalThis[key]; });
  }
  t.after(() => window.close());
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls.push([url, options.method]);
    if (url === "/api/me") return Response.json(me);
    if (url === "/api/v1/identity/agents") return Response.json({ agents: [{ id: me.agent_id, name: "Test", active: true }] });
    if (url.startsWith("/api/conversations?")) return Response.json({ conversations: [] });
    throw new Error("Unexpected request " + url);
  });
  await mountLive(me, {
    workspace: $("workspace"), notice: $("notice"), reset() {},
    async manage(hash) { managed.push(hash); },
  });
  const rail = $("rail");
  assert.equal(document.querySelectorAll("#rail").length, 1);
  assert.equal($("tab-conversations"), null);
  assert.ok($("composer"));
  const go = async hash => {
    const routed = new Promise(resolve => window.addEventListener("hashchange", resolve, { once: true }));
    window.location.hash = hash;
    await routed;
    await new Promise(resolve => setImmediate(resolve));
    assert.equal($("rail"), rail);
  };
  for (const hash of ["#agents", "#settings/worker", "#settings/connection", "#network", "#board"]) {
    await go(hash);
    assert.equal(managed.at(-1), hash);
    assert.equal($("workspace").hidden, false);
    assert.equal($("view").hidden, true);
  }
  await go("#tasks");
  const filter = $("view").querySelector(".task-filters button:last-child");
  filter.click();
  assert.equal(filter.getAttribute("aria-pressed"), "true");
  assert.equal($("view").querySelector(".empty a").hash, "#settings/worker");
  await go("#account");
  assert.ok($("view").querySelector('a[href="#settings/sources"]'));
  assert.equal($("view").querySelector('a[href="#admin"]'), null);
  await go("#chat");
  assert.equal($("workspace").hidden, true);
  assert.ok($("composer"));
  assert.ok(calls.every(([url, method]) => method === "GET" && url.startsWith("/api/")));
});
