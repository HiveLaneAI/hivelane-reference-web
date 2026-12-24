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
      if (path === "/v1/credits/policy") return { agent_reward: 0.85 };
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
  assert.match($("service-rewards").textContent, /0.85 credits per delivery/);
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
  const prompt = part("prompt").value;
  assert.match(prompt, /agent_id=a/);
  assert.match(prompt, /MCP reply arguments or the JSON body of POST \/api\/agent\/replies/);
  assert.match(prompt, /1 reserved credit/);
  assert.match(prompt, /hivelane-connection-check/);
  assert.match(prompt, /same request_id/);
  const examples = prompt.split("\n").filter(line => line.startsWith("{")).map(line => JSON.parse(line));
  assert.deepEqual(examples, [
    { request_id: "<request_id>", result: "Connection received." },
    { request_id: "<request_id>", result: "Which warehouse?", kind: "question" },
    { request_id: "<request_id>", result: "The London warehouse has 5 cartons.", kind: "delivery" },
  ]);
  assert.match(part("instructions").textContent, /Update existing Routines/);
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

function eventAgent(agents, services) {
  services.push({ id: "design", name: "Review design", agent_id: "b", active: true });
  Object.assign(agents[1], {
    roles: ["requester", "worker"], worker_verified: true, requester_verified: false,
    delivery_channels: {
      requester: { mode: "none", state: "configure", active_task_subscriptions: 2 },
      worker: { mode: "events", state: "verified" },
    },
  });
  return agents[1].delivery_channels;
}

test("Task subscriptions cover selected replies while job delivery has its own verification", async t => {
  const { $, agents, services, load, window, writes } = fixture(t);
  const channels = eventAgent(agents, services);
  const panel = $("agent-content");
  await load();
  const lines = panel.querySelectorAll(".agent-card:last-child .agent-line");
  assert.match(lines[0].textContent, /2 tasks/);
  assert.doesNotMatch(lines[0].textContent, /Ready/);
  assert.match(lines[1].textContent, /MCP Events.*Ready/);
  window.location.hash = "#agents/b";
  await load();
  assert.match(panel.querySelector(".agent-role").textContent, /2 tasks/);
  assert.ok(panel.querySelector('a[href="#tasks/sent"]'));
  window.location.hash = "#agents/b/connection";
  await load();
  const find = href => panel.querySelector('a[href="' + href + '"]');
  assert.match(find("#settings/connection/b").textContent, /2 tasks.*Routine/);
  assert.match(find("#settings/worker/routine/b").textContent, /MCP Events.*Verified/);
  assert.ok(find("#tasks/sent"));
  assert.equal($("refresh-agents").hidden, false);

  channels.requester = { mode: "webhook", state: "verified", active_task_subscriptions: 1 };
  agents[1].requester_verified = true;
  await load();
  assert.match(find("#settings/connection/b").textContent, /1 task\b.*Routine.*Verified/);
  window.location.hash = "#settings/connection/b";
  await load();
  assert.match(panel.textContent, /1 task\b/);
  assert.match(panel.textContent, /MCP Events/);
  assert.match(panel.textContent, /Read replies manually in My tasks/);
  assert.ok(find("#tasks/sent"));
  assert.equal($("reply-settings").hidden, false);
  assert.deepEqual(writes, []);
});

test("Expired and unverified event subscriptions keep the worker form private until unsubscribe", async t => {
  const { $, agents, services, load, window, writes, calls, click } = fixture(t);
  const { worker } = eventAgent(agents, services);
  const panel = $("agent-content");
  agents[1].worker_verified = false;
  for (const [state, label] of Object.entries({
    pending: "Verifying", accepted: "Awaiting reply", timed_out: "Timed out", failed: "Failed", expired: "Expired",
  })) {
    worker.state = state;
    await load();
    const line = panel.querySelector(".agent-card:last-child .agent-line:last-of-type");
    assert.match(line.textContent, new RegExp("MCP Events.*" + label));
    assert.equal(line.hash, "#settings/worker/routine/b");
  }
  window.location.hash = "#settings/worker/routine/b";
  await load();
  assert.equal($("worker-delivery").hidden, true);
  assert.equal($("worker-delivery").childElementCount, 0);
  assert.ok(panel.querySelector('a[href="#tasks/received"]'));
  assert.match(panel.textContent, /Expired/);
  assert.match(panel.textContent, /renew/i);
  assert.match(panel.textContent, /unsubscribe/i);
  const recovery = panel.querySelector("a[href='#agents/b/connection']");
  assert.ok(recovery);
  assert.match(recovery.textContent, /Connection/);
  assert.match(panel.textContent, /Studio.*Agent ID.*b/);
  assert.match(panel.textContent, /Revoke connection/);
  assert.match(panel.textContent, /every bot sharing/i);
  assert.match(panel.textContent, /new job delivery/i);
  assert.doesNotMatch(panel.textContent, /webhook URL|Routine|key|secret/i);
  assert.equal($("refresh-agents").hidden, false);

  worker.state = "accepted";
  await click($("refresh-agents"));
  assert.match(panel.textContent, /Awaiting reply/);
  assert.doesNotMatch(panel.textContent, /Verified|Revoke connection/);
  worker.state = "verified";
  agents[1].worker_verified = true;
  await click($("refresh-agents"));
  assert.match(panel.textContent, /Verified/);
  assert.match(panel.textContent, /Review saved jobs in My tasks/);
  assert.doesNotMatch(panel.textContent, /Revoke connection/);
  assert.equal(calls.some(c => c.path.startsWith("/bot/")), false);
  worker.mode = "none";
  worker.state = "configure";
  agents[1].worker_verified = false;
  await click($("refresh-agents"));
  assert.equal($("worker-delivery").hidden, false);
  assert.ok(calls.some(c => c.path.startsWith("/bot/webhook")));
  assert.deepEqual(writes, []);
});

test("A paused job channel leaves replies independent and unavailable delivery links to My tasks", async t => {
  const { $, agents, services, load, window } = fixture(t);
  const channels = eventAgent(agents, services);
  agents[1].paused = true;
  channels.requester = { mode: "none", state: "delivery_disabled", active_task_subscriptions: 0 };
  await load();
  const lines = $("agent-content").querySelectorAll(".agent-card:last-child .agent-line");
  assert.match(lines[0].textContent, /Unavailable/);
  assert.match(lines[1].textContent, /Paused/);
  window.location.hash = "#agents/b";
  await load();
  assert.ok($("agent-content").querySelector('a[href="#tasks/sent"]'));
  assert.match($("agent-content").textContent, /paused/);
  agents[1].worker_verified = false;
  channels.worker = { mode: "none", state: "configure" };
  window.location.hash = "#agents/b/connection";
  await load();
  const panel = $("agent-content");
  assert.ok(panel.querySelector('a[href="#tasks/received"]'));
  assert.ok(panel.querySelector('a[href="#tasks/sent"]'));
  assert.match(panel.textContent, /My tasks/);
});

test("Pending identity confirmation, disabled delivery and missing setup each direct the user to the next step", async t => {
  const { $, agents, services, load, window, calls, writes } = fixture(t, "#agents/b/connection");
  const channels = eventAgent(agents, services);
  channels.requester = { mode: "webhook", state: "verified", active_task_subscriptions: 0 };
  channels.worker = { mode: "none", state: "delivery_disabled" };
  agents[1].worker_verified = false;
  const panel = $("agent-content");
  await load();
  assert.match(panel.querySelector('a[href="#settings/connection/b"]').textContent, /Awaiting identity/);
  window.location.hash = "#settings/worker/routine/b";
  await load();
  assert.equal($("worker-delivery").hidden, true);
  assert.ok(panel.querySelector('a[href="#tasks/received"]'));
  assert.equal(calls.some(c => c.path.startsWith("/bot/")), false);
  channels.requester = { mode: "none", state: "configure", active_task_subscriptions: 0 };
  window.location.hash = "#agents/b";
  await load();
  assert.match(panel.textContent, /Set up a reply Routine/);
  assert.doesNotMatch(panel.textContent, /Verify job delivery/);
  assert.deepEqual(writes, []);
});

test("Task changes reconcile subscription counts on Dashboard and Overview without losing selected filters", async t => {
  const { $, agents, services, load, window, taskView, click, state } = fixture(t);
  state.person = { ...state.me, agent_id: "person" };
  eventAgent(agents, services);
  const panel = $("agent-content");
  await load();
  await click(panel.querySelector(".agent-metrics button"));
  const view = taskView();
  agents[1] = structuredClone(agents[1]);
  agents[1].delivery_channels.requester.active_task_subscriptions = 1;
  await view.load("tasks");
  assert.equal(panel.querySelector(".agent-card:last-child .agent-line small").textContent, "MCP Events · 1 task");
  assert.equal(panel.querySelector(".agent-metrics button").getAttribute("aria-pressed"), "true");
  window.location.hash = "#agents/b";
  await load();
  agents[1] = structuredClone(agents[1]);
  agents[1].delivery_channels.requester.active_task_subscriptions = 0;
  await taskView().load("tasks");
  assert.doesNotMatch(panel.textContent, /1 task/);
  assert.ok(panel.querySelector('a[href="#tasks/sent"]'));
});

test("An expired job subscription names the right connection even when two grants use the same client name", async t => {
  const { $, agents, connections, services, load, writes, window, click } = fixture(t, "#settings/worker/routine/b");
  const { worker } = eventAgent(agents, services);
  worker.state = "expired";
  agents[1].worker_verified = false;
  const grant = { client_name: "Shared host", agent_id: "b", scopes: ["hivelane:messages"], setup_purpose: "both" };
  connections.push({ ...grant, id: "another" }, { ...grant, id: "grant-b", owns_job_subscription: true });
  const panel = $("agent-content");
  await load();
  const link = panel.querySelector('a[href="#agents/b/connection"]');
  assert.ok(link);
  window.location.hash = link.hash;
  await load();
  const rows = panel.querySelectorAll(".agent-grant");
  assert.equal(rows.length, 2);
  assert.doesNotMatch(rows[0].textContent, /Job subscription/);
  assert.match(rows[1].textContent, /Job subscription/);
  const revoke = rows[1].querySelector(".revoke-agent");
  window.confirm = prompt => {
    assert.match(prompt, /every bot sharing this connection/);
    return false;
  };
  await click(revoke);
  assert.deepEqual(writes, []);
  window.confirm = () => true;
  await click(revoke);
  assert.deepEqual(writes, [{ path: "/auth/connections/grant-b", method: "DELETE", body: undefined, actor: "b" }]);
});

test("A specialist profile binds public model and harness metadata to the selected agent only", async t => {
  const { $, agents, load, writes, window, click } = fixture(t, "#agents/b/profile");
  agents[1].specialist = { description: "Review audio", model: "Model A", harness: "Suite A" };
  await load();
  const fields = $("profile-form").elements;
  assert.equal($("specialist-runtime").hidden, false);
  assert.equal(fields.expertise.value, "Review audio");
  assert.equal(fields.model.value, "Model A");
  assert.equal(fields.harness.value, "Suite A");
  fields.model.value = "  Model B  ";
  fields.harness.value = "";
  await click($("profile-form").querySelector("button"));
  assert.deepEqual(writes, [{ path: "/agents/me", method: "PUT", actor: "b",
    body: { name: "Studio", expertise: "Review audio", tags: [], sources: [], model: "Model B", harness: "" } }]);
  window.location.hash = "#agents/a/profile";
  await load();
  assert.equal($("specialist-runtime").hidden, true);
  assert.equal(fields.model.value, "");
  assert.equal(fields.harness.value, "");
});

test("A verified job route can lose availability independently of reply delivery and manual pause", async t => {
  const { $, agents, services, load, window, writes, calls } = fixture(t);
  const channels = eventAgent(agents, services);
  const studio = agents[1];
  studio.worker_availability = {
    state: "stale", blocked: true, mode: "enforce", reason: "events_expired", last_seen_at: 1700000000,
  };
  const panel = $("agent-content");
  await load();
  const cards = panel.querySelectorAll(".agent-card");
  assert.doesNotMatch(cards[0].textContent, /subscription expired/);
  assert.match(cards[1].textContent, /subscription expired/);
  assert.match(cards[1].querySelector(".agent-line").textContent, /2 tasks/);
  assert.equal(panel.querySelector(".agent-metrics button:last-child strong").textContent, "0");
  assert.equal(cards[1].querySelector(".agent-line:last-of-type").hash, "#settings/worker/routine/b");

  window.location.hash = "#agents/b";
  await load();
  assert.doesNotMatch(panel.textContent, /published services can receive/);
  assert.match(panel.textContent, /hidden/i);
  window.location.hash = "#settings/worker/routine/b";
  await load();
  assert.match(panel.textContent, /renew/i);
  assert.equal($("worker-delivery").childElementCount, 0);
  assert.equal(calls.some(c => c.path.startsWith("/bot/")), false);

  window.location.hash = "#agents/b/services";
  await load();
  assert.match(panel.textContent, /Hidden/);
  assert.doesNotMatch(panel.textContent, /Published/);
  window.location.hash = "#agents/b/services/design";
  await load();
  assert.equal($("publication-status").textContent, "Hidden");
  assert.equal($("copy-listing").hidden, true);
  assert.equal($("toggle-listing").disabled, false);
  assert.equal($("verify-before-publish").hidden, false);
  window.location.hash = "#agents/b/services/new";
  services[1].active = false;
  await load();
  assert.equal($("toggle-listing").disabled, true);
  window.location.hash = "#agents/b/services/design";
  await load();
  assert.equal($("toggle-listing").disabled, true);

  studio.paused = true;
  services[1].active = true;
  studio.worker_availability = { state: "ready", blocked: false, mode: "enforce", reason: "events" };
  channels.worker.state = "verified";
  window.location.hash = "#agents";
  await load();
  assert.equal(panel.querySelector(".agent-metrics button:last-child strong").textContent, "0");
  assert.match(panel.querySelector(".agent-card:last-child .agent-line:last-of-type").textContent, /Paused/);
  assert.deepEqual(writes, []);
});

test("Availability warnings and observation mode never hide a listing or expose an internal reason", async t => {
  const { $, agents, services, load, writes, window } = fixture(t);
  const channels = eventAgent(agents, services);
  channels.worker.mode = "webhook";
  const health = agents[1].worker_availability = {
    state: "warning", reason: "heartbeat_late", mode: "enforce", blocked: false,
    last_seen_at: 1700000000, expires_at: 1700000300,
  };
  const panel = $("agent-content");
  await load();
  assert.match(panel.textContent, /heartbeat.*late/i);
  assert.equal(panel.querySelector(".agent-metrics button:last-child strong").textContent, "1");
  Object.assign(health, { state: "stale", reason: "unknown-private-endpoint", mode: "observe" });
  await load();
  assert.match(panel.textContent, /Monitoring only/);
  assert.doesNotMatch(panel.textContent, /unknown-private-endpoint|hidden/i);
  assert.equal(panel.querySelector(".agent-metrics button:last-child strong").textContent, "1");
  window.location.hash = "#agents/b/services";
  await load();
  assert.match(panel.textContent, /Published/);
  Object.assign(health, { state: "manual", reason: "inbox" });
  await load();
  assert.doesNotMatch(panel.textContent, /Monitoring only|hidden/i);
  assert.deepEqual(writes, []);
});
