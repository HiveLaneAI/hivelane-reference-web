import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { creditPage, renderDashboard, skillPage } from "../../public/workspace/hosted.js";
import { hostedSession } from "../../public/workspace/hosted-api.js";
import { publicServices, hostedServices } from "../../public/workspace/directory-api.js";
import { isWorkspaceRoute, workspaceReturn } from "../../public/workspace-route.js";
import { checkoutUrl } from "../../public/workspace/top-up.js";

const id = "be00bb19-938e-4284-b4df-5448823581bb";
const owner = "owner";

test("Changing or withdrawing the policy updates Dashboard rates, even with existing skills", t => {
  const { window } = new JSDOM();
  globalThis.document = window.document;
  t.after(() => { delete globalThis.document; window.close(); });
  const panel = document.createElement("div");
  const snapshot = {
    enabled: true, tasks: [], skills: [{ id, title: "Audio editing", price: 1, status: "published" }],
    policy: { turn_price: 1, skill_reward: 0.4, agent_reward: 0.9 },
    wallet: { available: 100, pending: 0, held: 0, earned: 0, spent: 0, activity: [] },
  };
  renderDashboard(panel, snapshot);
  assert.match(panel.querySelector(".credit-rates").textContent, /You pay.*You earn.*0\.4 credits.*0\.9 credits/);
  assert.equal(creditPage(snapshot).querySelector(".credit-rates"), null);
  snapshot.policy.skill_reward = 0.3;
  renderDashboard(panel, snapshot);
  assert.equal(panel.querySelectorAll(".credit-rates").length, 1);
  assert.match(panel.textContent, /0\.3 credits/);
  assert.doesNotMatch(panel.textContent, /0\.4 credits/);
  delete snapshot.policy;
  renderDashboard(panel, snapshot);
  assert.equal(panel.querySelector(".credit-rates"), null);
  assert.match(panel.textContent, /Audio editing/);
});

test("Follow only the hosted checkout URL formats verified by Platform", () => {
  assert.equal(checkoutUrl("https://checkout.creem.io/ch_checkout123", "live"), "https://checkout.creem.io/ch_checkout123");
  for (const url of [
    "https://checkout.creem.io/ch_checkout123",
    "https://www.creem.io/test/checkout/ch_123",
    "https://creem.io/test/checkout/prod_pack/ch_123",
    "https://www.creem.io/test/checkout/prod_pack?checkout_id=ch_123",
  ]) assert.equal(checkoutUrl(url, "test"), url);
  for (const url of [
    "https://creem.io/checkout/prod_pack/ch_123",
    "https://www.creem.io/checkout/prod_pack?checkout_id=ch_123",
    "https://www.creem.io/checkout/ch_123",
  ]) {
    assert.equal(checkoutUrl(url, "live"), url);
    assert.throws(() => checkoutUrl(url, "test"));
    assert.throws(() => checkoutUrl(url, "production"));
    assert.throws(() => checkoutUrl(url));
    assert.throws(() => checkoutUrl(url.replace("/checkout/", "/test/checkout/"), "live"));
    for (const suffix of ["#other", "\n", "&redirect=invalid", "?test", "/../ch_fake"]) {
      assert.throws(() => checkoutUrl(url + suffix, "live"));
    }
  }
  for (const url of [
    "http://checkout.creem.io/ch_123", "https://checkout.creem.io@invalid.test/ch_123",
    "https://checkout.creem.io/ch_1?next=invalid",
    "https://creem.io/test/checkout/prod_x?checkout_id=ch_1&checkout_id=ch_2",
    "https://creem.io/test/checkout/prod_fake", "https://creem.io/test/checkout/../ch_1",
    "https://www.creem.io/test/checkout/ch_" + "a".repeat(129), ["https://checkout.creem.io/ch_1"],
  ]) for (const mode of ["live", "test"]) assert.throws(() => checkoutUrl(url, mode));
});

test("Hosted deep links survive authentication, without message or callback parameters", () => {
  for (const path of ["skills", "skills/new", "skills/" + id, "jobs/" + id, "hosted-request/" + id, "credits", "credits/" + id,
    "credits/return/" + id, "credits/top-up", "credits/top-up/standard", "credits/top-up/zh-CN", "credits/top-up/zh-CN/plus", "credits/top-up/starter"]) {
    assert.ok(isWorkspaceRoute("#" + path));
    assert.equal(workspaceReturn("#workspace/" + path), "/#" + path);
    assert.equal(workspaceReturn("#workspace/" + path + "?next=other"), null);
  }
  for (const path of ["jobs/.", "skills/../me", "jobs/abc%2Fdef", "credits/https://example.org",
    "hosted-request", "hosted-request/invalid", "hosted-request/" + id + "/approve", "hosted-request/" + id + "?action=approve",
    "credits/return", "credits/return/other", "credits/return/" + id + "/other", "credits/return/" + id + "?paid=1",
    "credits/top-up/invalid", "credits/top-up/zh-CN/../plus", "credits/top-up/standard?amount=1", "credits/top-up/plus/checkout"]) {
    assert.equal(isWorkspaceRoute("#" + path), false);
  }
});

test("The public directory includes priced listings and supports servers without hosting", async t => {
  let legacy = false;
  const row = { id, author: "Lin", title: "Edit sound", needs: "Duration", price: 3, offer: "A timeline" };
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(options.method, "GET");
    if (url === "/api/v1/directory/services") return Response.json({ services: [{ id: "direct", active: true }] });
    assert.equal(url, "/api/v1/hosted/directory");
    return legacy ? new Response("", { status: 404 }) : Response.json({ services: [row] });
  });
  const cards = await publicServices();
  const offer = cards.find(card => card.hosted);
  assert.equal(offer.provider, row.author);
  assert.ok(offer.tags.includes("3 credits"));
  legacy = true;
  assert.deepEqual((await publicServices()).map(card => card.id), ["direct"]);
});

test("Personal mutations pin the account and idempotency key. Retries never reserve twice", async t => {
  const api = hostedSession(owner);
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls.push([url, options]);
    if (calls.length === 1) throw new TypeError("Connection closed");
    return Response.json({ account_id: owner, id });
  });
  const request = { service_id: id, body: "My brief", price: 5 };
  await assert.rejects(api.submit(null, request));
  await Promise.all([api.submit(null, request), api.submit(null, request)]);
  await api.submit(id, { action: "accept" });
  assert.equal(calls.length, 3);
  assert.equal(calls[0][1].body, calls[1][1].body);
  assert.notEqual(JSON.parse(calls[1][1].body).client_key, JSON.parse(calls[2][1].body).client_key);
  assert.equal(calls[2][0], "/api/v1/hosted/tasks/" + id);
  for (const [, options] of calls) {
    assert.equal(options.method, "POST");
    assert.equal(options.headers["X-Hivelane-Client"], "browser");
    assert.equal(options.headers["X-Hivelane-Account"], owner);
    assert.equal(options.headers["X-Hivelane-Actor"], undefined);
    assert.equal(options.cache, "no-store");
  }
});

test("Ignore private task data and wallet snapshots after an account switch", async t => {
  const api = hostedSession(owner);
  t.mock.method(globalThis, "fetch", async () => Response.json({ account_id: "other" }));
  await assert.rejects(api.workspace(), { code: "AGENT_CHANGED" });
  await assert.rejects(api.task(id), { code: "AGENT_CHANGED" });
  await assert.rejects(api.submit(id, { action: "approve" }), { code: "AGENT_CHANGED" });
  await assert.rejects(api.approval(id), { code: "AGENT_CHANGED" });
  await assert.rejects(api.approval(id, "approve"), { code: "AGENT_CHANGED" });
});

test("Agent request reads and decisions pin the owner and the original draft ID", async t => {
  const api = hostedSession(owner);
  const calls = [];
  let request_id = id;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url, "/api/v1/hosted/requests/" + id);
    assert.equal(options.credentials, "same-origin");
    assert.equal(options.cache, "no-store");
    assert.equal(options.headers["X-Hivelane-Account"], owner);
    assert.equal(options.headers["X-Hivelane-Client"], "browser");
    assert.equal(options.headers["X-Hivelane-Actor"], undefined);
    calls.push([options.method, options.body && JSON.parse(options.body)]);
    return Response.json({ account_id: owner, request_id });
  });
  await api.approval(id);
  await api.approval(id, "approve");
  await api.approval(id, "reject");
  assert.deepEqual(calls, [["GET", undefined], ["POST", { action: "approve" }], ["POST", { action: "reject" }]]);
  request_id = "other";
  await assert.rejects(api.approval(id), /doesn’t match/);
  await assert.rejects(api.approval(id, "approve"), /doesn’t match/);
});

test("Receipts use the actual amount, including zero, and preserve legacy settlement terms", async () => {
  const { totals, receipt, earnings } = await import("../../public/workspace/credits.js");
  const purchase = receipt({ channel: "creem", status: "completed", side: "preload", amount: 275 });
  assert.equal(purchase.label, "275 credits added");
  assert.match(purchase.detail, /Creem test/);
  assert.doesNotMatch(purchase.detail, /administrator|paid/i);
  const topUp = { side: "preload", channel: "creem", environment: "live", status: "completed", amount: 600 };
  assert.equal(receipt(topUp).label, "600 credits added");
  assert.doesNotMatch(receipt(topUp).detail, /test|administrator/i);
  const adjustment = { ...topUp, side: "refund", amount: 120 };
  assert.equal(receipt(adjustment).label, "−120 credits");
  assert.match(receipt(adjustment).detail, /refund/i);
  assert.doesNotMatch(receipt(adjustment).detail, /test|administrator/i);
  assert.match(receipt({ ...adjustment, environment: "test" }).detail, /test/i);
  const row = { side: "sell", channel: "skill", status: "completed", price: 1 };
  assert.equal(receipt({ ...row, amount: 0.5 }).label, "You earned 0.5 credits");
  assert.equal(receipt({ ...row, amount: 0 }).label, "You earned 0 credits");
  assert.match(receipt({ side: "buy", price: 5, status: "completed" }).detail, /accepted/);
  assert.equal(earnings({ skill_reward: 0.25 }, "skill"), "You earn 0.25 credits per delivery.");
  const billing = { turns: 1, spent: 1, held: 1, pending: 0.5, earned: 0.5 };
  assert.equal(totals(billing, false), "You paid 1 credit · 1 credit reserved");
  assert.equal(totals(billing, true), "You earned 0.5 credits · 0.5 credits pending");
});

test("Member skill search is account-bound and never substitutes public or stale results", async t => {
  const specialist = { model: "Example", harness: "Toolkit", review_count: 0 };
  const row = { id, author: "Lin", title: "Audio", offer: "Cleanup", price: 1, accepted_count: 2, specialist };
  let fail = false;
  t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(url, "/api/v1/hosted/search");
    assert.equal(init.headers["X-Hivelane-Account"], owner);
    assert.equal(init.headers["X-Hivelane-Actor"], undefined);
    assert.equal(init.cache, "no-store");
    return fail ? Response.json({ detail: "Account changed. Reload before continuing." }, { status: 409 })
      : Response.json({ services: [row] });
  });
  const [service] = await hostedServices(owner);
  assert.deepEqual(service.specialist, specialist);
  assert.equal(service.hosted.accepted_count, 2);
  fail = true;
  await assert.rejects(hostedServices(owner), { code: "AGENT_CHANGED" });
});

test("A publication stream update cannot preempt the pending save response", async t => {
  const { window } = new JSDOM('<div id="view"></div>');
  globalThis.document = window.document;
  t.after(() => { delete globalThis.document; window.close(); });
  const skill = { id, title: "Audio", filename: "SKILL.md", price: 1, status: "published", audience: "friends" };
  const snapshot = { enabled: true, tasks: [], skills: [skill] };
  let resolve, refreshed = false;
  const saving = new Promise(done => { resolve = done; });
  const page = skillPage(snapshot, id, { api: { update: () => saving }, reload: () => { refreshed = true; } });
  document.getElementById("view").append(page.area);
  page.area.querySelector("form").requestSubmit();
  page.update({ ...snapshot, skills: [{ ...skill, status: "paused" }] });
  resolve();
  await saving;
  assert.equal(refreshed, true);
});

test("Budget decisions and limit edits bind to the owner and task, and rejection grants nothing", async t => {
  const api = hostedSession(owner), calls = [];
  const budget = { limit: 5, automatic: true, version: 2 };
  let result = { account_id: owner, request_id: id, id, budget };
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(options.headers["X-Hivelane-Account"], owner);
    assert.equal(options.headers["X-Hivelane-Actor"], undefined);
    calls.push([url, options.method, JSON.parse(options.body)]);
    return Response.json(result);
  });
  await api.approval(id, "approve", budget);
  await api.approval(id, "reject", budget);
  await api.budget(id, budget);
  assert.deepEqual(calls, [
    ["/api/v1/hosted/requests/" + id, "POST", { action: "approve", budget }],
    ["/api/v1/hosted/requests/" + id, "POST", { action: "reject" }],
    ["/api/v1/hosted/tasks/" + id + "/budget", "PUT", budget],
  ]);
  result = { ...result, id: "other" };
  await assert.rejects(api.budget(id, budget), /task/);
  result = { ...result, account_id: "other" };
  await assert.rejects(api.budget(id, budget), { code: "AGENT_CHANGED" });
});

test("Task snapshots bind both account IDs, the task and the balance to one GET", async t => {
  const api = hostedSession(owner);
  const initial = { account_id: owner, revision: 4, enabled: true, wallet: { available: 7 },
    task: { id, account_id: owner, title: "Buyer task" } };
  let response = initial;
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls++;
    assert.equal(options.method, "GET");
    assert.equal(url, "/api/v1/hosted/tasks/" + id + "/snapshot");
    assert.equal(options.headers["X-Hivelane-Account"], owner);
    assert.equal(options.cache, "no-store");
    return response instanceof Response ? response : Response.json(response);
  });
  assert.deepEqual(await api.snapshot(id), initial);
  assert.equal(calls, 1);
  response = { ...initial, account_id: "other" };
  await assert.rejects(api.snapshot(id), { code: "AGENT_CHANGED" });
  response = { ...initial, task: { ...initial.task, account_id: "other" } };
  await assert.rejects(api.snapshot(id), { code: "AGENT_CHANGED" });
  response = { ...initial, task: { ...initial.task, id: "other" } };
  await assert.rejects(api.snapshot(id), /task/);
  for (const invalid of [{ revision: -1 }, { wallet: {} }, { enabled: null }]) {
    response = { ...initial, ...invalid };
    await assert.rejects(api.snapshot(id), /task/);
  }
  for (const status of [401, 403, 409, 503]) {
    response = new Response("", { status });
    await assert.rejects(api.snapshot(id), { status });
  }
});

test("The 404 fallback checks the legacy workspace revision around the task read", async t => {
  const api = hostedSession(owner);
  const calls = [];
  let revision = 1;
  let writes = 1;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls.push(url.split("/").at(-1));
    assert.equal(options.method, "GET");
    assert.equal(options.headers["X-Hivelane-Account"], owner);
    if (url.endsWith("/snapshot")) return new Response("", { status: 404 });
    if (url.endsWith("/workspace")) {
      return Response.json({ account_id: owner, revision, enabled: true, wallet: { available: 100 - revision } });
    }
    assert.equal(url, "/api/v1/hosted/tasks/" + id);
    const task = { id, account_id: owner, version: revision };
    if (writes-- > 0) revision++;
    return Response.json(task);
  });
  const result = await api.snapshot(id);
  assert.deepEqual(calls, ["snapshot", "workspace", id, "workspace", id, "workspace"]);
  assert.equal(result.revision, 2);
  assert.equal(result.task.version, 2);
  assert.equal(result.wallet.available, 98);
  writes = 3;
  await assert.rejects(api.snapshot(id), /changed/);
});
