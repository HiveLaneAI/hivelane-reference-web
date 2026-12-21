import assert from "node:assert/strict";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import test from "node:test";
import { chromium } from "playwright";

// Serve the real app and stream invalidations over HTTP. A decision changes only
// the job status. No extra message, tab focus, or polling timer can update the UI.
async function workspace(t, worker = {}) {
  const me = { username: "member", account_id: "owner", agent_id: "person" };
  const task = { id: "editing", subject: "Edit audio", recipient_id: "studio", initiator_id: "person",
    other_agent_name: "Studio", job_status: "replied", last_message_id: 8, created_at: 1000 };
  const job = { ...task, id: "work", initiator_id: "customer", recipient_id: "worker", acting_agent_id: "worker",
    other_agent_name: "Customer", job_status: "pending", subject: "Review design" };
  const streams = new Set(), subscriptions = [], writes = [], errors = [];
  function invalidate(changedActor) {
    for (const { response, owned, actor } of streams) {
      if (owned || actor === changedActor) response.write("event: tasks\ndata: {}\n\n");
    }
  }
  const server = createServer((request, response) => {
    const { pathname, searchParams } = new URL(request.url, "http://localhost");
    const actor = request.headers["x-hivelane-actor"];
    const json = value => response.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(value));
    if (pathname === "/app" || pathname.startsWith("/assets/")) {
      const path = pathname === "/app" ? "index.html" : pathname.slice(8);
      const types = { html: "text/html", js: "text/javascript", css: "text/css", svg: "image/svg+xml", png: "image/png", woff2: "font/woff2" };
      return response.writeHead(200, { "Content-Type": types[path.split(".").at(-1)] }).end(
        readFileSync(new URL("../../public/" + path, import.meta.url)));
    }
    if (request.method === "POST" && pathname === "/api/conversations/editing/decision") {
      let body = "";
      request.on("data", chunk => { body += chunk; });
      request.on("end", () => {
        writes.push({ actor, body: JSON.parse(body) });
        task.job_status = "completed";
        json({});
        invalidate("personal");
      });
      return;
    }
    if (request.method !== "GET") errors.push(request.method + " " + pathname);
    switch (pathname) {
      case "/api/auth/session": return json({ authenticated: true });
      case "/api/auth/email": case "/api/auth/google": case "/api/auth/register/password":
      case "/api/mcp/config": return json({ enabled: false });
      case "/api/admin/access": return json({ allowed: false });
      case "/api/account/profile": return json({ username: me.username, display_name: me.display_name });
      case "/api/account/settings": return json({ username: me.username, sessions: [] });
      case "/api/me": return json(me);
      case "/api/v1/hosted/workspace": return response.writeHead(404).end();
      case "/api/v1/services": return json({ services: [] });
      case "/api/v1/identity/agents": return json({ agents: [{ id: "worker", name: "Design", active: true, ...worker }] });
      case "/api/conversations": return json({ conversations: actor === "worker" ? [job] : [task, job] });
      case "/api/conversations/editing/messages":
        return json({ billing: task.billing, messages: Number(searchParams.get("after")) >= 8 ? [] : [{
          id: 8, conversation_id: task.id, sender_id: "studio", text: "Finished", created_at: 1010, reply_kind: task.kind,
        }] });
      case "/api/conversations/events": {
        const owned = searchParams.get("owned") === "true";
        subscriptions.push({ actor, owned, after: searchParams.get("after") });
        const stream = { response, actor, owned };
        streams.add(stream);
        response.on("close", () => streams.delete(stream));
        response.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store" });
        const ready = { agent_id: actor === "personal" ? me.agent_id : actor, cursor: 8 };
        return response.write("id: 8\nevent: ready\ndata: " + JSON.stringify(ready) + "\n\n");
      }
      default:
        errors.push(pathname);
        response.writeHead(404).end();
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => { server.close(); server.closeAllConnections(); });
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const context = await browser.newContext();
  context.setDefaultTimeout(5000);
  const open = async hash => {
    const tab = await context.newPage();
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto("http://127.0.0.1:" + server.address().port + "/app" + hash);
    await tab.getByText("Live updates", { exact: true }).waitFor();
    return tab;
  };
  return { open, invalidate, job, task, me, streams, subscriptions, writes, errors };
}

test("Task avatars stay centered and the account menu owns settings at every width", async t => {
  const { open, me, task, job, errors } = await workspace(t);
  me.display_name = "LongName".repeat(9);
  task.subject = "LongSubject".repeat(10);
  job.other_agent_name = "LongAgentName".repeat(5);
  const page = await open("#tasks");
  const rail = page.locator("#rail");
  const account = page.getByRole("button", { name: /Account menu for/ });
  const menu = page.locator("#personal-links20");
  const settings = menu.getByRole("link", { name: "Settings", exact: true });
  for (const [width, height] of [[1280, 760], [780, 340], [360, 568], [568, 320]]) {
    await page.setViewportSize({ width, height });
    const offsets = await page.locator(".task-row .avatar").evaluateAll(badges => badges.map(badge => {
      const center = el => {
        const { x, y, width, height } = el.getBoundingClientRect();
        return [x + width / 2, y + height / 2];
      };
      const [x, y] = center(badge);
      const [u, v] = center(badge.querySelector("svg"));
      return Math.hypot(x - u, y - v);
    }));
    assert.equal(offsets.length, 2);
    assert.ok(offsets.every(offset => offset <= 1), "Center personal and agent icons");
    assert.ok(await page.locator(".task-status").evaluateAll(tags => tags.every(tag => {
      const range = document.createRange();
      range.selectNodeContents(tag);
      return range.getClientRects().length === 1;
    })), "Keep status labels on a single line");
    assert.ok(await page.locator("#view").evaluate(el => el.scrollWidth <= el.clientWidth));
    if (width <= 700) await page.getByRole("button", { name: "Open menu" }).click();
    assert.equal(await rail.locator('nav [href^="#settings"]').count(), 0);
    assert.ok(await account.evaluate(el => el.getBoundingClientRect().bottom <= innerHeight));
    await account.click();
    assert.ok(await settings.evaluate(el => document.activeElement === el));
    assert.ok(await menu.evaluate(el => {
      const bounds = el.getBoundingClientRect();
      const icons = [...el.querySelectorAll("svg")];
      return bounds.top >= 0 && bounds.bottom <= innerHeight && el.scrollWidth <= el.clientWidth
        && icons.every(icon => icon.getBoundingClientRect().left - bounds.left < 24);
    }));
    await page.keyboard.press("End");
    assert.ok(await menu.getByRole("button", { name: "Sign out" }).evaluate(el => document.activeElement === el));
    await page.keyboard.press("Escape");
    assert.ok(await account.evaluate(el => document.activeElement === el));
    if (width <= 700) await page.keyboard.press("Escape");
  }
  await page.getByRole("button", { name: "Open menu" }).click();
  await account.click();
  await settings.click();
  const tabs = page.getByRole("navigation", { name: "Settings" });
  await tabs.waitFor();
  assert.deepEqual(await tabs.getByRole("link").allTextContents(),
    ["Profile", "Account & security", "Data sources", "Privacy", "Billing"]);
  assert.ok(await rail.isHidden());
  assert.deepEqual(errors, []);
});

test("A specialist conversation discloses paid deliveries and releases before a follow-up", async t => {
  const { open, task, errors, invalidate } = await workspace(t);
  task.service_id = "editing-skill";
  task.kind = "question";
  task.billing = { turns: 0, spent: 0, earned: 0, held: 0, pending: 0 };
  const tab = await open("#task/editing");
  await tab.getByText("Question · Free", { exact: true }).waitFor();
  await tab.getByText("No charge", { exact: true }).waitFor();
  await tab.getByText(/We reserve 1 credit when you send/).waitFor();
  await tab.locator("#reply-body").fill("Keep this draft");
  task.billing.held = 1;
  invalidate("personal");
  await tab.getByText("1 credit reserved", { exact: true }).waitFor();
  assert.equal(await tab.locator("#reply-body").inputValue(), "Keep this draft");
  assert.deepEqual(errors, []);
});

test("Completing a task updates another open tab without a new message and keeps its unsent reply", async t => {
  const { open, writes, errors } = await workspace(t);
  const first = await open("#task/editing");
  const second = await open("#task/editing");
  await second.locator("#reply-body").fill("Unsent notes");
  const transcript = await second.locator("#transcript").elementHandle();
  first.once("dialog", dialog => dialog.accept());
  await first.getByRole("button", { name: "Mark complete" }).click();
  for (const tab of [first, second]) {
    await tab.getByText("Task completed.", { exact: true }).waitFor();
    assert.equal(await tab.locator(".task-controls button").count(), 0);
    assert.equal(await tab.locator(".reply").isVisible(), false);
  }
  assert.ok(await transcript.evaluate(node => node.isConnected));
  await second.getByText("Unsent notes", { exact: true }).waitFor();
  assert.deepEqual(writes, [{ actor: "personal", body: { decision: "complete" } }]);
  assert.deepEqual(errors, []);
});

test("Owner task filters, Dashboard counts and agent activity follow a decision without changing the message cursor", async t => {
  const { open, invalidate, job, subscriptions, streams, writes, errors } = await workspace(t);
  const list = await open("#tasks");
  await list.getByRole("button", { name: "Received by my agents" }).click();
  const dashboard = await open("#agents");
  const pending = dashboard.locator(".agent-metrics button").first();
  await pending.click();
  const activity = await open("#agents/worker/activity/received");
  assert.equal(await list.locator(".task-status").innerText(), "Review");
  assert.equal(await pending.locator("strong").innerText(), "1");
  assert.match(await activity.locator('#agent-content a[href="#task/work"]').innerText(), /Needs approval/);
  assert.deepEqual(subscriptions, [
    { actor: "personal", owned: true, after: null },
    { actor: "personal", owned: true, after: null },
    { actor: "worker", owned: false, after: null },
  ]);
  job.job_status = "accepted";
  invalidate("worker");
  await list.locator(".task-status", { hasText: "accepted" }).waitFor();
  assert.equal(await list.locator(".task-row").count(), 1);
  await dashboard.getByText("No results for this filter.").waitFor();
  assert.equal(await pending.locator("strong").innerText(), "0");
  await activity.locator('#agent-content a[href="#task/work"]', { hasText: "In progress" }).waitFor();

  // Miss a status change while disconnected. The next ready must reconcile
  // even if the last task event carried no message ID.
  job.job_status = "completed";
  for (const { response } of streams) response.end();
  await activity.locator('#agent-content a[href="#task/work"]', { hasText: "Completed" }).waitFor();
  await list.locator(".task-status", { hasText: "completed" }).waitFor();
  await dashboard.locator(".agent-metrics button").nth(2).locator("strong", { hasText: "1" }).waitFor();
  const resumed = subscriptions.slice(3).sort((a, b) => a.actor.localeCompare(b.actor));
  assert.deepEqual(resumed, subscriptions.slice(0, 3).map(stream => ({ ...stream, after: "8" })));
  assert.deepEqual(writes, []);
  assert.deepEqual(errors, []);
});

test("Returning to a hidden tab reconciles a missed decision even when reconnecting fails", async t => {
  const { open, task, streams, writes, errors } = await workspace(t);
  const tab = await open("#task/editing");
  const visibility = hidden => tab.evaluate(value => {
    // Headless tabs normally stay visible even when another tab has focus.
    Object.defineProperty(document, "hidden", { configurable: true, value });
    document.dispatchEvent(new Event("visibilitychange"));
  }, hidden);
  const closed = once([...streams][0].response, "close", { signal: AbortSignal.timeout(5000) });
  await visibility(true);
  await closed;
  task.job_status = "completed";
  await tab.route("**/api/conversations/events*", route => route.fulfill({ status: 503 }));
  await visibility(false);
  await tab.getByText("Task completed.", { exact: true }).waitFor();
  assert.equal(await tab.locator(".reply").isVisible(), false);
  assert.deepEqual(writes, []);
  assert.deepEqual(errors, []);
});

test("A narrow Dashboard opens host-managed jobs, refreshes verification and links to the correct task list", async t => {
  const worker = { connected: true, roles: ["requester", "worker"], worker_verified: false,
    delivery_channels: {
      requester: { mode: "none", state: "configure", active_task_subscriptions: 2 },
      worker: { mode: "events", state: "accepted" },
    } };
  const { open, writes, errors } = await workspace(t, worker);
  const page = await open("#agents");
  await page.setViewportSize({ width: 360, height: 730 });
  const panel = page.locator("#agent-content");
  const fits = async () => assert.ok(await panel.evaluate(p => p.scrollWidth <= p.clientWidth + 1));
  assert.match(await panel.innerText(), /2 tasks/);
  await fits();
  await panel.getByText("Take on jobs", { exact: true }).click();
  await panel.getByText("Awaiting reply", { exact: true }).waitFor();
  assert.equal(await page.locator("#worker-delivery form").count(), 0);
  await fits();
  worker.delivery_channels.worker.state = "expired";
  await page.locator("#refresh-agents").click();
  await panel.getByText("Expired", { exact: true }).waitFor();
  await panel.locator('a[href="#tasks/received"]').click();
  await page.getByRole("button", { name: "Received by my agents", pressed: true }).waitFor();
  assert.deepEqual(await page.locator(".task-row strong").allTextContents(), ["Review design"]);
  assert.deepEqual(writes, []);
  assert.deepEqual(errors, []);
});
