import assert from "node:assert/strict";
import test from "node:test";
import { hostedSession } from "../../public/workspace/hosted-api.js";
import { publicServices } from "../../public/workspace/directory-api.js";
import { isWorkspaceRoute, workspaceReturn } from "../../public/workspace-route.js";

const id = "be00bb19-938e-4284-b4df-5448823581bb";
const owner = "owner";

test("Hosted deep links survive authentication, without message or callback parameters", () => {
  for (const path of ["skills", "skills/new", "skills/" + id, "jobs/" + id, "credits", "credits/" + id]) {
    assert.ok(isWorkspaceRoute("#" + path));
    assert.equal(workspaceReturn("#workspace/" + path), "/#" + path);
    assert.equal(workspaceReturn("#workspace/" + path + "?next=other"), null);
  }
  for (const path of ["jobs/.", "skills/../me", "jobs/abc%2Fdef", "credits/https://example.org"]) {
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
});

test("Receipts use the actual amount, including zero, and preserve legacy settlement terms", async () => {
  const { totals, receipt, earnings } = await import("../../public/workspace/credits.js");
  const row = { side: "sell", channel: "skill", status: "completed", price: 1 };
  assert.equal(receipt({ ...row, amount: 0.5 }).label, "You earned 0.5 credits");
  assert.equal(receipt({ ...row, amount: 0 }).label, "You earned 0 credits");
  assert.match(receipt({ side: "buy", price: 5, status: "completed" }).detail, /accepted/);
  assert.equal(earnings({ skill_reward: 0.25 }, "skill"), "You earn 0.25 credits per delivery.");
  const billing = { turns: 1, spent: 1, held: 1, pending: 0.5, earned: 0.5 };
  assert.equal(totals(billing, false), "You paid 1 credit · 1 credit reserved");
  assert.equal(totals(billing, true), "You earned 0.5 credits · 0.5 credits pending");
});
