import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { JSDOM } from "jsdom";
import { setupSection, workerRoute } from "../../public/agent-setup.js";
import { createPlatformConsole } from "../../public/platform.js";
import { createDeliverySettings } from "../../public/delivery-settings.js";

const html = readFileSync(new URL("../../public/index.html", import.meta.url), "utf8");

function fixture(t, hash = "#agents", active = "a") {
  const dom = new JSDOM(html, { url: "https://hive.test/app" + hash });
  t.after(() => dom.window.close());
  const { window } = dom;
  const $ = id => window.document.getElementById(id);
  const state = { me: { account_id: "owner", agent_id: active }, workerVerified: false, authEpoch: 0 };
  const me = { ...state.me };
  const agents = active ? [{ id: "a", name: "My agent", active: true }] : [];
  const services = [];
  const writes = [];
  let job;
  const node = (tag, label = "", cls = "") => Object.assign(window.document.createElement(tag), { textContent: label, className: cls });
  function button(label, action) {
    const control = node("button", label);
    control.onclick = () => { job = action(); };
    return control;
  }
  function form(id, action) {
    $(id).onsubmit = event => {
      event.preventDefault();
      job = action(Object.fromEntries(new window.FormData($(id))));
    };
  }
  async function api(path, method = "GET", body) {
    if (method === "GET") {
      if (path === "/me") return { ...me };
      if (path === "/v1/identity/agents") return { agents };
      if (path === "/v1/services") return { services };
      if (path === "/v1/grants") return { grants: [] };
      if (path === "/v1/sources") return { connections: [] };
      if (path === "/v1/indexers") return { indexers: [] };
    }
    writes.push({ path, method, body });
    if (path === "/v1/identity/agents") {
      const created = { id: "agent-" + agents.length, name: body.name, active: true };
      agents.push(created);
      return created;
    }
    if (path === "/v1/identity/active-agent") {
      me.agent_id = body.agent_id;
      return;
    }
    if (path === "/v1/services" && method === "POST") {
      const created = { id: "svc-1", agent_id: me.agent_id, ...body };
      services.push(created);
      return created;
    }
    if (path === "/v1/services/svc-1" && method === "PUT") return Object.assign(services.find(s => s.id === "svc-1"), body);
    assert.fail("Unexpected API operation " + path);
  }
  const console = createPlatformConsole({
    api, state, $, node, button, form, notice() {}, run: action => { job = action(); },
    updateMatchingConsent() {}, entered() { state.me = { ...me }; return console.load(); },
  });
  const click = element => { element.click(); return job; };
  return { $, state, me, agents, services, writes, window, ...console, click };
}

test("Only local identity, delivery and service pages resume as worker settings", () => {
  for (const hash of ["#agents", "#settings/worker/new", "#settings/worker/routine", "#settings/worker/abc-123"]) {
    assert.equal(setupSection(hash), "worker");
  }
  assert.deepEqual(workerRoute("#settings/worker/legacy%3A123"), { page: "editor", id: "legacy:123" });
  assert.deepEqual(workerRoute("#settings/worker/routine"), { page: "routine" });
  assert.deepEqual(workerRoute("#settings/worker/routine/bot-g"), { page: "routine", agentId: "bot-g" });
  for (const hash of ["#agents/../secrets", "#settings/worker/new?next=http://invalid", "#settings/worker/a%2Fb",
    "#settings/worker/routine/", "#settings/worker/routine/..", "#settings/worker/routine/a?next=other",
    "#settings/worker/routine/a%2Fb", "#settings/worker/routine/a/b"]) {
    assert.equal(setupSection(hash), null);
  }
});

test("A job delivery link only opens for the selected agent after an explicit switch", async t => {
  const { $, state, agents, load, writes, click, window } = fixture(t, "#settings/worker/routine/b");
  agents.push({ id: "b", name: "Other agent", active: true });
  await load();
  assert.equal($("worker-routine-panel").hidden, true);
  assert.equal($("worker-identity").hidden, true);
  assert.equal($("worker-switch").hidden, false);
  assert.match($("worker-switch").textContent, /Other agent.*Agent ID · b.*My agent/);
  assert.equal(writes.length, 0);
  await click($("worker-switch").querySelector("button"));
  assert.deepEqual(writes, [{ path: "/v1/identity/active-agent", method: "POST", body: { agent_id: "b" } }]);
  assert.equal(state.me.agent_id, "b");
  assert.equal(window.location.hash, "#settings/worker/routine/b");
  assert.equal($("worker-switch").hidden, true);
  assert.equal($("worker-routine-panel").hidden, false);
  assert.match($("worker-identity").textContent, /Other agent/);
  assert.equal($("worker-identity").querySelector("small").textContent, "Agent ID · b");
});

test("A reply link shows the requested name and ID without switching the browser identity", async t => {
  const { $, state, agents, load, writes } = fixture(t, "#settings/connection/b");
  agents.push({ id: "b", name: "My agent", active: true });
  await load();
  assert.equal($("requester-identity").querySelector("small").textContent, "Agent ID · b");
  assert.equal(state.me.agent_id, "a");
  assert.equal(writes.length, 0);
});

test("An unavailable job delivery link cannot fall back to the active agent", async t => {
  const { $, agents, load, writes, window } = fixture(t, "#settings/worker/routine/foreign");
  agents.push({ id: "inactive", name: "Former agent", active: false });
  for (const id of ["foreign", "inactive"]) {
    window.location.hash = "#settings/worker/routine/" + id;
    await load();
    assert.equal($("worker-switch").hidden, false);
    assert.match($("worker-switch").textContent, /Agent unavailable/);
    assert.equal($("worker-switch").querySelector("button"), null);
    assert.equal($("worker-routine-panel").hidden, true);
    assert.equal($("service-form").hidden, true);
  }
  window.location.hash = "#settings/worker/routine";
  await load();
  assert.equal($("worker-switch").hidden, true);
  assert.equal($("worker-routine-panel").hidden, false);
  assert.equal(writes.length, 0);
});

test("An owner can create a first identity, add another, choose it and open both role settings", async t => {
  const { $, state, load, writes, click } = fixture(t, "#agents", null);
  await load();
  assert.equal($("agent-goals").hidden, true);
  const form = $("new-agent-form");
  form.elements.name.value = "First agent";
  await click(form.querySelector("button"));
  assert.equal(state.me.agent_id, "agent-0");
  assert.equal($("agent-goals").hidden, false);
  assert.deepEqual([...$("agent-goals").querySelectorAll("a")].map(a => a.hash),
    ["#settings/connection", "#settings/worker"]);
  form.elements.name.value = "Second agent";
  await click(form.querySelector("button"));
  assert.equal(state.me.agent_id, "agent-0");
  await click($("owned-agents").querySelector("button"));
  assert.equal(state.me.agent_id, "agent-1");
  assert.equal($("worker-identity").firstChild.textContent, "Second agent");
  assert.deepEqual(writes.map(w => w.path), ["/v1/identity/agents", "/v1/identity/active-agent", "/v1/identity/agents", "/v1/identity/active-agent"]);
});

test("An unlisted draft requires confirmed delivery and an explicit publish action. Editing and pausing keep the same ID", async t => {
  const { $, state, load, writes, click, window, updatePublication } = fixture(t, "#settings/worker/new");
  await load();
  const form = $("service-form"), toggle = $("toggle-listing");
  assert.equal(form.hidden, false);
  assert.equal(toggle.disabled, true);
  form.elements.name.value = "Review checkout";
  form.elements.description.value = "Look for duplicate orders.";
  form.elements.tags.value = "payments, testing";
  form.elements.response_minutes.value = "1.5";
  await click(form.querySelector("button[type=submit]"));
  assert.equal(window.location.hash, "#settings/worker/svc-1");
  assert.equal(writes.length, 1);
  assert.deepEqual(writes[0].body, {
    name: "Review checkout", description: "Look for duplicate orders.", active: false,
    tags: ["payments", "testing"], response_seconds: 90,
  });
  assert.equal(toggle.disabled, true);
  assert.equal($("verify-before-publish").hidden, false);
  state.workerVerified = true;
  updatePublication();
  assert.equal(toggle.disabled, false);
  assert.equal(writes.length, 1);
  await click(toggle);
  assert.equal(writes.at(-1).body.active, true);
  assert.equal(toggle.textContent, "Pause listing");
  form.elements.name.value = "Review cart";
  form.elements.name.dispatchEvent(new window.Event("input", { bubbles: true }));
  assert.equal(toggle.disabled, true);
  await click(form.querySelector("button[type=submit]"));
  assert.equal(writes.at(-1).body.active, true);
  assert.equal(writes.at(-1).body.name, "Review cart");
  await click(toggle);
  assert.equal(writes.at(-1).body.active, false);
  assert.ok(writes.slice(1).every(w => w.path === "/v1/services/svc-1" && w.method === "PUT"));
  window.location.hash = "#settings/worker";
  await load();
  assert.equal($("owned-services").querySelector("a").hash, "#settings/worker/svc-1");
  assert.equal($("worker-overview").querySelector(".job-link").hash, "#settings/worker/routine");
});

test("An unknown or foreign listing never becomes a create form. Changing identity in another tab blocks writes", async t => {
  const { $, services, me, load, writes, window, click } = fixture(t, "#settings/worker/another");
  services.push({ id: "another", agent_id: "other", name: "Someone else’s listing" });
  await load();
  assert.equal($("service-form").hidden, true);
  assert.equal($("service-missing").hidden, false);
  window.location.hash = "#settings/worker/new";
  await load();
  const form = $("service-form");
  form.elements.name.value = "Review checkout";
  form.elements.description.value = "Look for duplicate orders.";
  me.agent_id = "different";
  await assert.rejects(click(form.querySelector("button[type=submit]")), /agent changed/);
  assert.equal(writes.length, 0);
});

test("Worker delivery uses separate credentials, verifies once, then supports pausing without another test", async t => {
  const { $, window } = fixture(t, "#settings/worker/routine");
  const original = globalThis.FormData;
  globalThis.FormData = window.FormData;
  t.after(() => { globalThis.FormData = original; });
  const host = $("worker-delivery");
  const part = name => host.querySelector('[data-delivery="' + name + '"]');
  const writes = [];
  let task, config = { configured: false, enabled: false, url: "" }, verified, active = "a";
  const api = async (path, method = "GET", data) => {
    if (method !== "GET") writes.push({ path, method, data });
    if (path === "/me") return { agent_id: active };
    if (path === "/bot/reply-webhook/a") return { configured: true, url: "https://example.test/replies" };
    if (path === "/bot/webhook/check?agent_id=a") {
      if (method === "POST") return { state: "verified", reply: "Connection received." };
      return { state: config.enabled ? "ready" : "configure" };
    }
    assert.equal(path, "/bot/webhook?agent_id=a");
    if (method === "PUT") config = { configured: true, enabled: data.enabled, url: data.url, key_saved: true };
    return config;
  };
  const delivery = createDeliverySettings({ $, api, notice() {}, run: fn => { task = fn(); }, activeAgent: () => "a" });
  await delivery.mount(host, { agentId: "a", role: "worker", name: "My agent", verified: value => { verified = value; } });
  const form = part("form");
  const submit = () => { form.dispatchEvent(new window.Event("submit", { cancelable: true })); return task; };
  assert.equal(part("title").textContent, "Jobs for my services");
  assert.ok(part("prompt").value.includes("agent_id=a"));
  form.elements.url.value = "https://example.test/replies";
  form.elements.token.value = "x".repeat(32);
  await assert.rejects(submit(), /different Routine URLs/);
  assert.equal(writes.length, 0);
  form.elements.url.value = "https://example.test/jobs";
  active = "other";
  await assert.rejects(submit(), /active agent changed/);
  assert.equal(writes.length, 0);
  active = "a";
  assert.equal(part("save").textContent, "Save and verify");
  await submit();
  assert.deepEqual(writes.map(w => w.method), ["PUT", "POST"]);
  assert.equal(writes[1].path, "/bot/webhook/check?agent_id=a");
  assert.equal(verified, true);
  assert.equal(form.elements.token.value, "");
  part("edit").click();
  form.elements.enabled.checked = false;
  await submit();
  assert.equal(verified, false);
  assert.deepEqual(writes.at(-1).data, { url: "https://example.test/jobs", enabled: false });
  assert.equal(writes.length, 3);
  delivery.clear();
  assert.equal(host.childElementCount, 0);
});
