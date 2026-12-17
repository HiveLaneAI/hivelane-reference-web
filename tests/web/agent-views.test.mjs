import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { JSDOM } from "jsdom";
import { setupSection, workerRoute } from "../../public/agent-setup.js";
import { createDeliverySettings } from "../../public/delivery-settings.js";

const html = readFileSync(new URL("../../public/index.html", import.meta.url), "utf8");
import { createAgentViews } from "../../public/workspace/agent-views.js";

function fixture(t, hash = "#agents") {
  const dom = new JSDOM(html, { url: "https://hive.test/app" + hash });
  const { window } = dom;
  const $ = id => window.document.getElementById(id);
  const state = { me: { account_id: "owner", agent_id: "a" } };
  const agents = [
    { id: "a", name: "My agent", active: true, connected: true, roles: ["requester"], requester_verified: true },
    { id: "b", name: "Studio", active: true, connected: true, roles: ["worker"], worker_verified: false },
    { id: "inactive", name: "Retired", active: false },
  ];
  const services = [{ id: "another", agent_id: "a", name: "My first service" }];
  const calls = [], writes = [], conversations = [], connections = [];
  let job, copied;
  window.confirm = () => true;
  window.navigator.clipboard = { writeText(value) { copied = value; } };
  window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  window.HTMLDialogElement.prototype.close = function () { this.open = false; };
  const node = (tag, label = "", cls = "") => Object.assign(window.document.createElement(tag), { textContent: label, className: cls });
  function button(label, action, cls) {
    const control = node("button", label, cls);
    control.onclick = () => { job = action(); };
    return control;
  }
  function form(id, action) {
    $(id).onsubmit = event => {
      event.preventDefault();
      job = action(Object.fromEntries(new window.FormData($(id))));
    };
  }
  const me = { ...state.me };
  async function api(path, method = "GET", body, type, actor) {
    calls.push({path, actor});
    if (method === "GET") {
      if (path === "/me") return actor === "personal" ? state.person : { ...me, agent_id: actor || me.agent_id };
      if (path === "/v1/identity/agents") return { agents };
      if (path === "/v1/services") return { services };
      if (path === "/mcp/config") return { enabled: true, server_url: "https://hive.test/mcp", scopes: {} };
      if (path === "/auth/connections") return { connections };
      if (path.startsWith("/bot/")) return { configured: false, state: "configure" };
      if (path.startsWith("/conversations?")) return state.readActivity?.() ?? { conversations };
    }
    writes.push({ path, method, body, actor });
    if (path === "/v1/services" && method === "POST") {
      const created = { id: "svc-1", agent_id: actor, ...body };
      services.push(created);
      return created;
    }
    if (path === "/v1/services/svc-1" && method === "PUT") return Object.assign(services.at(-1), body);
    if (path === "/v1/services/svc-1" && method === "DELETE") return services.pop();
    if (path === "/agents/me" || path === "/v1/identity/availability") return Object.assign(agents.find(row => row.id === actor), body);
    if (path === "/auth/connections/grant-b" && method === "DELETE") return {};
    if (path === "/account/agents/b/retire" || path === "/account/agents/b/disconnect") {
      if (me.pending) throw new Error("Resolve active jobs first.");
      agents[1].connected = false;
      if (path.endsWith("retire")) agents[1].active = false;
      return {};
    }
    assert.fail("Unexpected API operation " + path);
  }
  const dashboard = createAgentViews({api, state, $, node, button, form, notice() {}, run: action => { job = action(); }});
  t.after(() => { dashboard.clear(); window.close(); });
  const click = element => { element.click(); return job; };
  return { $, state, me, calls, connections, conversations, agents, services, writes, window, ...dashboard, click, copied: () => copied };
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

test("Dashboard routes bind a single agent and reject invalid targets", () => {
  for (const path of ["#agents/connect", "#agents/b", "#agents/b/profile", "#agents/b/activity/received",
    "#agents/b/services/new", "#agents/b/enable/worker", "#agents/b/connection"]) {
    assert.equal(setupSection(path), "worker");
  }
  assert.deepEqual(workerRoute("#agents/b/services/legacy%3A123"), { page: "editor", agentId: "b", id: "legacy:123" });
  for (const path of ["#agents/../profile", "#agents/b/services/a%2Fb", "#agents/b/enable/wrong", "#settings/connection/.."]) {
    assert.equal(setupSection(path), null);
  }
});

test("First connection is a copyable MCP URL in a dialog, without simulated agents or an active agent switch", async t => {
  const { $, agents, load, writes, click, copied } = fixture(t);
  for (const a of agents) a.placeholder = true;
  await load();
  assert.match($("agent-content").textContent, /Connect your first agent/);
  await click($("connect-agent"));
  assert.equal($("connect-dialog").open, true);
  await click($("copy-mcp-url"));
  assert.equal(copied(), "https://hive.test/mcp");
  assert.doesNotMatch($("settings-worker").textContent, /Use this agent|Local preview|Create agent/);
  assert.equal(writes.length, 0);
});

test("Existing identities keep separate setup, management and activity without a global actor", async t => {
  const { $, state, load, writes, calls, window, connections, conversations } = fixture(t);
  connections.push({ id: "grant-b", agent_id: "b", client_name: "Shared host", scopes: [], setup_purpose: "worker" });
  await load();
  const panel = $("agent-content");
  assert.match(panel.textContent, /Studio/);
  assert.doesNotMatch(panel.textContent, /Retired/);
  window.location.hash = "#agents/b";
  await load();
  assert.ok(panel.querySelector('a[href="#agents/b/enable/requester"]'));
  assert.ok(panel.querySelector('a[href="#settings/worker/routine/b"]'));
  conversations.push({ id: "c2", subject: "Check design", recipient_id: "b", job_status: "pending", initiator_id: "a" });
  window.location.hash = "#agents/b/activity/received";
  await load();
  assert.match(panel.querySelector('a[href="#task/c2"]').textContent, /Check design/);
  assert.equal(calls.findLast(call => call.path.startsWith("/conversations?")).actor, "b");
  for (const hash of ["#settings/worker/routine/b", "#settings/connection/b"]) {
    window.location.hash = hash;
    await load();
    assert.equal($("agent-page-title").textContent, "Studio");
  }
  assert.ok(calls.some(call => call.path.startsWith("/bot/webhook")));
  assert.ok(calls.some(call => call.path.startsWith("/bot/reply-webhook/b")));
  assert.ok(calls.filter(call => call.path.startsWith("/bot/")).every(call => call.actor === "b"));
  assert.equal(state.me.agent_id, "a");
  assert.equal(writes.length, 0);
});

test("A task event during a Dashboard reload refreshes the replacement view and keeps its filter", async t => {
  const { $, load, taskView, state, conversations, writes, click } = fixture(t);
  state.person = { ...state.me, agent_id: "person" };
  conversations.push({ id: "job", recipient_id: "b", initiator_id: "external", job_status: "pending" });
  await load();
  const view = taskView();
  const pending = () => $("agent-content").querySelector(".agent-metrics button");
  await click(pending());
  const captured = Promise.withResolvers(), release = Promise.withResolvers();
  state.readActivity = async () => {
    delete state.readActivity;
    const snapshot = structuredClone(conversations);
    captured.resolve();
    await release.promise;
    return { conversations: snapshot };
  };
  const reload = load();
  await captured.promise;
  conversations[0].job_status = "accepted";
  const update = view.load();
  release.resolve();
  await Promise.all([reload, update]);
  assert.equal(pending().getAttribute("aria-pressed"), "true");
  assert.equal(pending().querySelector("strong").textContent, "0");
  assert.match($("agent-content").textContent, /No results for this filter/);
  assert.deepEqual(writes, []);
});

test("Unowned links, inactive agents and cross-agent service IDs never fall back to another identity", async t => {
  const { $, load, writes, calls, window } = fixture(t);
  for (const suffix of ["settings/worker/routine/foreign", "settings/connection/inactive", "agents/other/profile", "agents/b/services/another"]) {
    window.location.hash = "#" + suffix;
    await load();
    assert.match($("agent-content").textContent, /unavailable/);
    assert.equal($("service-form").hidden, true);
    assert.equal($("profile-form").hidden, true);
  }
  assert.equal(calls.some(c => c.path.startsWith("/bot/")), false);
  assert.equal(writes.length, 0);
});

test("Profile, availability and connection changes target only this agent. Changing account cancels writes", async t => {
  const { $, me, load, writes, window, click, connections } = fixture(t, "#agents/b/profile");
  await load();
  const form = $("profile-form");
  form.elements.name.value = "New studio";
  await click(form.querySelector("button"));
  assert.equal(writes[0].actor, "b");
  assert.equal(writes[0].body.name, "New studio");
  window.location.hash = "#agents/b/services";
  await load();
  await click($("agent-pause"));
  assert.deepEqual(writes.at(-1), {path: "/v1/identity/availability", method: "PUT", body: {paused: true}, actor: "b"});
  window.location.hash = "#agents/b/connection";
  connections.push({ id: "grant-b", agent_id: "b", client_name: "Shared host", scopes: [], setup_purpose: "worker" });
  await load();
  await click($("agent-content").querySelector(".revoke-agent"));
  assert.equal(writes.at(-1).path, "/auth/connections/grant-b");
  assert.equal(writes.at(-1).actor, "b");
  window.location.hash = "#agents/b/profile";
  await load();
  me.account_id = "other";
  await assert.rejects(click(form.querySelector("button")), /account/);
  assert.equal(writes.length, 3);
});

test("A draft requires verified delivery and explicit publish. Edit, limits, unpublish and removal target the same agent", async t => {
  const { $, agents, load, writes, click, window } = fixture(t, "#agents/b/services/new");
  await load();
  const form = $("service-form"), toggle = $("toggle-listing");
  const fields = form.elements;
  assert.equal(form.hidden, false);
  assert.equal(toggle.disabled, true);
  fields.name.value = "Review checkout";
  fields.description.value = "Look for duplicate orders.";
  fields.tags.value = "payments, testing";
  fields.response_minutes.value = "1.5";
  fields.audience.value = "extended";
  fields.acceptance.value = "manual";
  fields.concurrent.value = "3";
  fields.daily.value = "12";
  await click(form.querySelector("button[type=submit]"));
  assert.equal(window.location.hash, "#agents/b/services/svc-1");
  assert.equal(writes[0].actor, "b");
  assert.deepEqual(writes[0].body, {
    name: "Review checkout", description: "Look for duplicate orders.", active: false,
    tags: ["payments", "testing"], response_seconds: 90, audience: "extended", acceptance: "manual", concurrent: 3, daily: 12,
  });
  assert.equal(toggle.disabled, true);
  agents[1].worker_verified = true;
  await load();
  assert.equal(toggle.disabled, false);
  assert.equal(writes.length, 1);
  await click(toggle);
  assert.equal(writes.at(-1).body.active, true);
  fields.name.value = "Review cart";
  fields.name.dispatchEvent(new window.Event("input", { bubbles: true }));
  assert.equal(toggle.disabled, true);
  await click(form.querySelector("button[type=submit]"));
  assert.equal(writes.at(-1).body.active, true);
  assert.equal(writes.at(-1).body.name, "Review cart");
  await click(toggle);
  assert.equal(writes.at(-1).body.active, false);
  assert.ok(writes.slice(1).every(w => w.path === "/v1/services/svc-1" && w.method === "PUT" && w.actor === "b"));
  await click($("delete-service"));
  assert.equal(writes.at(-1).method, "DELETE");
  assert.equal(window.location.hash, "#agents/b/services");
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

test("Disconnect and Remove require exact typed confirmation and act only on the named agent", async t => {
  const { $, window, agents, writes, load, click, me } = fixture(t, "#agents/b/connection");
  await load();
  for (const action of ["disconnect", "retire"]) {
    await click($("agent-" + action));
    const dialog = $("agent-confirm");
    assert.equal(dialog.open, true);
    assert.match(dialog.textContent, /Studio/);
    const typed = dialog.querySelector("input");
    const confirm = dialog.querySelector("button[type=submit]");
    typed.value = "My agent";
    typed.dispatchEvent(new window.Event("input"));
    assert.equal(confirm.disabled, true);
    await click(dialog.querySelector("button[type=button]"));
    assert.equal(dialog.open, false);
    await click($("agent-" + action));
    typed.value = "Studio";
    typed.dispatchEvent(new window.Event("input"));
    assert.equal(confirm.disabled, false);
    if (action === "disconnect") {
      me.pending = true;
      await click(confirm);
      assert.match(dialog.textContent, /Resolve active jobs/);
      assert.equal(dialog.open, true);
      me.pending = false;
    }
    await click(confirm);
    assert.equal(dialog.open, false);
    assert.deepEqual(writes.at(-1), { path: "/account/agents/b/" + action, body: { confirm: "Studio" }, method: "POST", actor: "b" });
    assert.equal(agents[0].connected, true);
  }
  assert.equal(writes.length, 3);
  assert.equal(window.location.hash, "#agents");
  assert.doesNotMatch($("agent-content").textContent, /Studio/);
});
