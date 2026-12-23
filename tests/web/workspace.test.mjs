import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { mountLive } from "../../public/workspace/live.js";
import { isWorkspaceRoute } from "../../public/workspace-route.js";

const html = readFileSync(new URL("../../public/index.html", import.meta.url), "utf8");

test("Authentication preserves task and management routes without carrying external URLs or drafts", () => {
  for (const route of ["#tasks", "#task/test_01", "#service/legacy%3A01", "#agents", "#settings/worker",
    "#settings/worker/new", "#settings/worker/routine", "#settings/worker/routine/agent-1", "#settings/worker/abc", "#settings/connection",
    "#network/friends", "#network/workers", "#settings/privacy", "#settings/account", "#settings/sources/google", "#tasks/received", "#settings/profile", "#settings/sources", "#account", "#board"]) {
    assert.ok(isWorkspaceRoute(route), route);
  }
  for (const route of ["#task/test?draft=secret", "#settings/worker/../../me", "#network/member/../other",
    "#service/https://elsewhere.test", "#account?next=other", "#service/one%2ftwo", "#tasks/other"]) {
    assert.equal(isWorkspaceRoute(route), false, route);
  }
});

async function member(t, respond) {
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
    if (respond) return respond(url, options);
    throw new Error("Unexpected request " + url);
  });
  await mountLive(me, {
    workspace: $("workspace"), notice: $("notice"), reset() {},
    api: async path => path === "/account/settings" ? { username:"sample", sessions:[] } : {},
    async manage(hash) { managed.push(hash); },
  });
  return { window, document, $, managed, calls };
}

test("Members navigate, configure and return to the same shell without guest assets or a second inbox", async t => {
  const { window, document, $, managed, calls } = await member(t);
  const rail = $("rail");
  assert.equal(document.querySelectorAll("#rail").length, 1);
  assert.equal($("tab-conversations"), null);
  assert.ok($("composer"));
  assert.match(rail.textContent, /Dashboard/);
  assert.ok(!$("main").querySelector(".identity"));
  assert.ok($("view").querySelector('a[href="#agents/connect"]'));
  assert.ok(rail.querySelector("footer button[aria-expanded]"));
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
  assert.equal($("view").querySelector(".empty a").hash, "#agents");
  await go("#account");
  assert.ok($("view").querySelector('a[href="#settings/sources"]'));
  assert.equal($("view").querySelector('a[href="#admin"]'), null);
  await go("#chat");
  assert.equal($("workspace").hidden, true);
  assert.ok($("composer"));
  assert.ok(calls.every(([url, method]) => method === "GET" && url.startsWith("/api/")));
});

for (const sameProvider of [true, false]) {
  test("Refresh a stale recommendation with " + (sameProvider ? "the reviewed" : "a different") + " provider", async t => {
    let provider = "studio";
    const searches = [], contacts = [];
    const { window, document, $ } = await member(t, (url, options) => {
      if (url === "/api/v1/services") return Response.json({ services: [{
        id: "edit", agent_id: provider, origin:"declared", agent_name: provider, active: true,
        name: "Audio", description: "Edit a trailer", tags: [],
      }] });
      if (url === "/api/v1/matching/sessions") {
        searches.push(JSON.parse(options.body));
        return Response.json({
          session: { id: "search" + searches.length, agent_id: "my-agent" },
          invocations: [{ id: "run", status: "completed", result: {
            outcome: "recommendations", candidates: [{ service_id: "edit", agent_id: provider }],
          } }],
        });
      }
      if (url.endsWith("/contacts")) {
        contacts.push(url);
        if (contacts.length === 2) {
          return Response.json({ detail: "Insufficient available credits. This turn requires 1 credit." }, { status: 409 });
        }
        return Response.json({ detail: "A current completed recommendation is required" }, { status: 409 });
      }
      throw new Error("Unexpected request " + url);
    });
    const settle = () => new Promise(resolve => setImmediate(resolve));
    const click = async label => {
      const button = [...$("view").querySelectorAll("button")].find(b => b.textContent === label);
      assert.ok(button, label);
      button.click();
      await settle();
    };
    const navigate = async action => {
      const routed = new Promise(resolve => window.addEventListener("hashchange", resolve, { once: true }));
      action();
      await routed;
      await settle();
    };
    const open = async () => {
      const href = document.querySelector("#results .service-card").hash;
      await navigate(() => { window.location.hash = href; });
      await click("Write a request");
    };
    $("message").value = "Edit a trailer";
    $("message").oninput();
    $("send").click();
    await settle();
    await open();
    $("request-body").value = "Private editing notes";
    $("request-body").oninput();
    await click("Review request");
    await click("Send request");
    assert.equal(searches.length, 1);
    if (!sameProvider) provider = "another";
    await navigate(() => click("Refresh matches"));
    assert.deepEqual(searches.map(s => s.query), ["Edit a trailer", "Edit a trailer"]);
    assert.notEqual(searches[0].client_key, searches[1].client_key);
    await open();
    assert.equal($("request-body").value, sameProvider ? "Private editing notes" : "Edit a trailer");
    assert.deepEqual(contacts, ["/api/v1/matching/sessions/search1/contacts"]);
    if (sameProvider) {
      await click("Review request");
      await click("Send request");
      assert.equal(contacts[1], "/api/v1/matching/sessions/search2/contacts");
      assert.match($("view").textContent, /Insufficient available credits/);
      assert.doesNotMatch($("view").textContent, /Refresh matches/);
      assert.equal(searches.length, 2);
    }
  });
}

test("Returning from sign-in rechecks the service and opens review without sending", async t => {
  const { saveDraft } = await import("../../public/workspace/directory.js");
  const service = { id: "math", providerId: "kiro", title: "Numbers", description: "Calculate" };
  const { window, document, calls } = await member(t, url => {
    assert.equal(url, "/api/v1/services");
    return Response.json({ services: [{
      id: service.id, name: service.title, agent_id: service.providerId,
      active:1, origin:"declared", agent_name: "Kiro Math", description: service.description, tags: [],
    }] });
  });
  saveDraft(service, "Please calculate the total");
  window.history.replaceState({ resumeRequest: service.id }, "", "/app#service/math");
  window.dispatchEvent(new window.HashChangeEvent("hashchange"));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(document.querySelector("#view h1").textContent, "Review request");
  assert.match(document.querySelector(".review").textContent, /Please calculate the total/);
  assert.equal(document.querySelector("#view .primary").textContent, "Send request");
  assert.ok(calls.some(([url]) => url === "/api/v1/services"));
  assert.ok(calls.every(([, method]) => method === "GET"));
  assert.equal(window.sessionStorage.getItem("hivelane-request-handoff"), null);
});

test("New chat supplements agent matching with eligible skills without caching results or suggesting my own", async t => {
  const skill = { id: "one", author: "Lin", title: "Audio", offer: "Sounds",
    runtime: "kiro", quote: "q", price: 1, accepted_count: 1 };
  let skills = [skill, { ...skill, id: "two", author: "sample" }];
  const { window, document, $ } = await member(t, (url, options) => {
    if (url === "/api/v1/hosted/search") {
      assert.equal(options.headers["X-Hivelane-Account"], "owner");
      return Response.json({ services: skills });
    }
    if (url === "/api/v1/matching/sessions") {
      return Response.json({ session: { id: "q", agent_id: "my-agent" },
        invocations: [{ status: "completed", result: { outcome: "no_match" } }] });
    }
    throw new Error("Unexpected request " + url);
  });
  $("message").value = "Audio";
  $("message").oninput();
  $("send").click();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual([...document.querySelectorAll(".service-card")].map(a => a.hash), ["#service/hosted-one"]);
  skills = [];
  Object.defineProperty(document, "hidden", { value: false });
  window.dispatchEvent(new window.Event("focus"));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(document.querySelector(".service-card"), null);
});
