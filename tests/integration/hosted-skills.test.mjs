// HIVELANE_TEST_PYTHON=../hivelane-platform/.venv/bin/python node --test tests/integration/hosted-skills.test.mjs
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { chromium, request } from "playwright";
import { callback, connectRequester, openMCP } from "./invite-onboarding.mjs";

async function platform(t) {
  const python = process.env.HIVELANE_TEST_PYTHON;
  assert.ok(python, "Set HIVELANE_TEST_PYTHON to the matching Platform Python executable");
  await mkdir(".local", { recursive: true });
  const data = await mkdtemp(".local/hosted-");
  const fixture = fileURLToPath(new URL("./hosted-platform.py", import.meta.url));
  const web = resolve(process.env.HIVELANE_TEST_OFFICIAL_WEB || "public");
  const child = spawn(resolve(python), ["-IB", fixture, resolve(data), web], {
    env: {}, stdio: ["ignore", "pipe", "inherit"],
  });
  const closed = once(child, "close");
  t.after(async () => {
    child.kill();
    try { await closed; }
    finally { await rm(data, { recursive: true, force: true }); }
  });
  const origin = await Promise.race([
    once(child.stdout, "data").then(([chunk]) => chunk.toString().trim()),
    closed.then(() => assert.fail("Platform exited before startup")),
  ]);
  assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
  return origin;
}

const click = (page, name) => page.getByRole("button", { name, exact: true }).click();
const contacts = "/api/account/contacts";
const root = "/api/v1/hosted";

async function member(page, username) {
  const headers = { "X-Hivelane-Client": "browser" };
  async function api(path, data) {
    const response = await page.request.fetch(path, { headers, method: data ? "POST" : "GET", data });
    assert.ok(response.ok(), path + " returned " + response.status());
    return response.status() === 204 ? null : response.json();
  }
  if (username) await api("/api/auth/register/password", { username, password: crypto.randomUUID() });
  headers["X-Hivelane-Account"] = (await api("/api/me")).account_id;
  return api;
}

async function publish(t, audience) {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const baseURL = await platform(t);
  const page = async () => {
    const context = await browser.newContext({ baseURL, reducedMotion: "reduce" });
    context.setDefaultTimeout(10000);
    await context.route("**/*", r => new URL(r.request().url()).origin === baseURL ? r.continue() : r.abort());
    return context.newPage();
  };
  const owner = await page();
  const author = await member(owner, "author");
  await owner.addInitScript(() => Object.defineProperty(navigator, "clipboard", {
    value: { writeText: async text => { window.lastCopy = text; } },
  }));
  await owner.goto("/app#skills/new");
  await owner.locator(".host-form input[type=file]").setInputFiles({
    name: "SKILL.md", mimeType: "text/markdown", buffer: Buffer.from("Review a checkout flow."),
  });
  await click(owner, "Upload skill");
  await owner.getByLabel("Service title").fill("Checkout review");
  await owner.getByLabel("What you deliver").fill("One checkout fix");
  await owner.getByLabel("What you need", { exact: true }).fill("A checkout flow");
  await owner.locator('input[name="audience"][value="' + audience + '"]').check();
  await click(owner, "Review service");
  await owner.locator(".host-form input[type=checkbox]").check();
  await click(owner, "Publish service");
  await owner.getByRole("link", { name: "View listing" }).click();
  await click(owner, "Copy service link");
  const link = await owner.evaluate(() => window.lastCopy);
  const [skill] = (await author(root + "/workspace")).skills;
  assert.equal(link, baseURL + "/#service/hosted-" + skill.id);
  return { owner, author, page, baseURL, link, skill };
}

test("A copied Skill link follows friendship, and one revised job permits a verified review", async t => {
  const { owner, author, page, link, skill } = await publish(t, "friends");
  const buyer = await page(), guest = await page();
  const client = await member(buyer, "buyer");
  await client(contacts, { target: "author" });
  for (const visitor of [guest, buyer]) {
    await visitor.goto(link);
    await visitor.getByText("This service is no longer available.").waitFor();
    assert.equal(await visitor.locator(".service-title, .specialist-reviews").count(), 0);
  }
  const [request] = (await author(contacts)).received;
  await author(contacts + "/" + request.id + "/accept", {});
  await buyer.goto(link);
  await buyer.getByText("Example model", { exact: true }).waitFor();
  await buyer.getByText("Example harness", { exact: true }).waitFor();
  await click(buyer, "Write a request");
  await buyer.locator(".write textarea").fill("Check for duplicate orders.");
  await click(buyer, "Review request");
  await click(buyer, /^Send & reserve/);
  await buyer.waitForURL(/#jobs\//);
  await owner.goto(buyer.url());
  await click(owner, "Approve job");
  await click(buyer, "Request changes");
  await buyer.locator("#job-reply").fill("Include retries.");
  await click(buyer, /^Send changes/);
  await click(buyer, "Accept delivery");
  await click(buyer, "Write a review");
  await buyer.locator('dialog[open] input[name="stars"][value="5"]').check();
  await buyer.locator("dialog[open] textarea").fill("Useful advice.");
  await click(buyer, "Publish review");
  await buyer.getByRole("button", { name: "Edit review" }).waitFor();
  await owner.goto(link);
  await owner.getByText("1 job accepted", { exact: true }).waitFor();
  await owner.locator(".specialist-review").getByText("Useful advice.").waitFor();
  const [job] = (await client(root + "/workspace")).tasks;
  assert.equal(job.billing.turns, 2);
  const reviews = await client(root + "/skills/" + skill.id + "/reviews");
  assert.equal(reviews.specialist.rating, 5);
  const denied = await guest.request.get(root + "/directory/" + skill.id + "/reviews");
  assert.equal(denied.status(), 404);
});

async function requester(t, buyer, baseURL) {
  const client = await request.newContext({ baseURL, maxRedirects: 0 });
  t.after(() => client.dispose());
  const resource = baseURL + "/mcp";
  await buyer.route(callback + "?**", route => route.fulfill({ status: 200, body: "Connected" }));
  try {
    const grant = await connectRequester(client, buyer, resource, "Skill buyer");
    const { call } = await openMCP(client, resource, grant, "Skill buyer");
    const tool = async (name, args = {}) => {
      const result = await call("tools/call", { name, arguments: args });
      return result.structuredContent;
    };
    const identity = await tool("identity");
    assert.equal(identity.username, "maya");
    assert.equal(identity.agent_name, "Maya Assistant");
    assert.equal(identity.agent_id, grant.connections[0].agent_id);
    return tool;
  } catch (error) {
    // Playwright errors can include OAuth callback URLs and authorization headers.
    if (error instanceof assert.AssertionError) throw error;
    throw new Error(error.name + " during local MCP buyer authorization");
  }
}

test("An MCP buyer prepares paid messages, Web confirms each one and both see the same work", async t => {
  const { owner, page, baseURL, link, skill } = await publish(t, "everyone");
  const buyer = await page();
  const tool = await requester(t, buyer, baseURL);
  const web = await member(buyer);
  const { services: [offer] } = await tool("find_hosted_services", { service_link: link });
  assert.equal(offer.id, skill.id);
  const reviews = await tool("specialist_reviews", { service_id: offer.id });
  assert.deepEqual(reviews.reviews, []);
  const brief = { service_id: offer.id, quote: offer.quote, price: offer.price, body: "Check duplicate orders.", client_key: "first" };
  const first = await tool("prepare_hosted_request", brief);
  assert.deepEqual(await tool("prepare_hosted_request", brief), first);
  await owner.goto(first.confirmation_url);
  await owner.getByRole("heading", { name: "Request unavailable" }).waitFor();
  assert.equal(await owner.locator(".host-copy").count(), 0);

  async function approve(draft, body) {
    assert.equal(draft.confirmation_url, baseURL + "/app#hosted-request/" + draft.request_id);
    await buyer.goto(draft.confirmation_url);
    await buyer.getByText("Example model", { exact: true }).waitFor();
    assert.match(draft.connection_ref, /^[a-fA-F0-9]{10}$/);
    await buyer.getByText(draft.connection_ref, { exact: true }).waitFor();
    await buyer.getByText("Skill buyer", { exact: true }).waitFor();
    assert.equal(await buyer.locator(".host-copy").textContent(), body);
    assert.equal((await web(root + "/workspace")).wallet.held, 0);
    await click(buyer, "Approve & reserve 1 credit");
    await buyer.getByRole("heading", { name: "Message sent" }).waitFor();
    const result = await tool("hosted_request_status", { request_id: draft.request_id });
    assert.equal(result.status, "approved");
    await buyer.getByRole("link", { name: "Open task" }).click();
    await buyer.waitForURL(baseURL + "/app#jobs/" + result.task_id);
    return result.task_id;
  }

  const task_id = await approve(first, brief.body);
  const task = () => tool("hosted_task", { task_id });
  assert.equal((await web(root + "/workspace")).wallet.held, 1);
  await owner.goto(buyer.url());
  await click(owner, "Approve job");
  await buyer.getByRole("button", { name: "Accept delivery" }).waitFor();
  const work = await task();
  assert.deepEqual(work, await web(root + "/tasks/" + task_id));
  const changes = { task_id, action: "revise", version: work.version, body: "Include retries.", client_key: "second" };
  const revision = await tool("prepare_hosted_message", changes);
  assert.equal(await approve(revision, changes.body), task_id);
  await buyer.getByRole("button", { name: "Accept delivery" }).waitFor();
  const delivery = await task();
  assert.equal(delivery.billing.turns, 2);
  await tool("hosted_task_action", { task_id, action: "accept", version: delivery.version, client_key: "finish" });
  await buyer.getByRole("button", { name: "Write a review" }).waitFor();
  const review = await tool("review_hosted_task", { task_id, stars: 5, comment: "Useful checkout advice.", client_key: "review" });
  assert.deepEqual(review, await web(root + "/skills/" + skill.id + "/reviews"));
  const { wallet, tasks } = await web(root + "/workspace");
  assert.deepEqual([tasks.length, tasks[0].status, wallet.held, wallet.spent], [1, "completed", 0, 2]);
});

test("One browser approval covers two more MCP deliveries, then only the buyer can raise the task total", async t => {
  const { owner, author, page, baseURL, link } = await publish(t, "everyone");
  const buyer = await page();
  const tool = await requester(t, buyer, baseURL);
  const web = await member(buyer);
  const { services: [offer] } = await tool("find_hosted_services", { service_link: link });
  const order = await tool("prepare_hosted_request", {
    service_id: offer.id, quote: offer.quote, price: offer.price, body: "Check duplicate orders.", client_key: "first",
  });
  await buyer.goto(order.confirmation_url);
  const budget = buyer.locator(".host-budget");
  assert.equal(await budget.locator("input[type=radio]:checked").inputValue(), "3");
  assert.ok(await budget.getByRole("checkbox").isChecked());
  await click(buyer, "Approve & reserve 1 credit");
  await buyer.getByRole("link", { name: "Open task" }).click();
  await budget.getByText("0 spent · 1 reserved").waitFor();
  const { task_id } = await tool("hosted_request_status", { request_id: order.request_id });
  const taskURL = baseURL + "/app#jobs/" + task_id;
  await owner.goto(taskURL);
  await click(owner, "Approve job");
  await owner.getByText("Ready to review", { exact: true }).first().waitFor();
  assert.equal(await owner.locator(".host-budget").count(), 0);
  assert.equal(Object.hasOwn(await author(root + "/tasks/" + task_id), "budget"), false);

  for (let spent = 1; spent <= 3; spent++) {
    await budget.getByText(spent + " spent · 0 reserved").waitFor();
    const work = await tool("hosted_task", { task_id });
    assert.deepEqual(work, await web(root + "/tasks/" + task_id));
    assert.equal(work.budget.remaining, 3 - spent);
    const changes = {
      task_id, action: "revise", version: work.version, body: "Add check " + spent + ".",
      use_budget: true, client_key: "revision-" + spent,
    };
    const receipt = await tool("prepare_hosted_message", changes);
    if (spent < 3) {
      assert.equal(receipt.status, "approved");
      assert.equal(Object.hasOwn(receipt, "confirmation_url"), false);
      assert.equal((await tool("prepare_hosted_message", changes)).request_id, receipt.request_id);
      continue;
    }
    assert.equal(receipt.status, "pending");
    assert.equal(receipt.paused_reason, "limit_reached");
    assert.equal((await web(root + "/workspace")).wallet.held, 0);
    assert.ok(await buyer.getByRole("button", { name: "Request changes" }).isDisabled());
    // The original tab must recover the pending draft even if chat never shows the link.
    const review = buyer.getByRole("link", { name: "Review revision" });
    await review.waitFor();
    const restored = await tool("hosted_task", { task_id });
    assert.deepEqual(restored, await web(root + "/tasks/" + task_id));
    assert.equal(restored.pending_reviews[0].confirmation_url, receipt.confirmation_url);
    assert.equal((await author(root + "/tasks/" + task_id)).pending_reviews, undefined);
    await review.click();
    assert.equal(buyer.url(), receipt.confirmation_url);
    const approve = buyer.getByRole("button", { name: "Approve & reserve 1 credit" });
    await approve.waitFor();
    assert.ok(await approve.isDisabled());
    await budget.getByLabel("Custom").check();
    await budget.getByLabel("Total credits", { exact: true }).fill("4");
    await approve.click();
    await buyer.getByRole("link", { name: "Open task" }).click();
  }

  await budget.getByText("4 spent · 0 reserved").waitFor();
  await click(buyer, "Edit budget");
  await budget.getByLabel("5 credits").check();
  await budget.getByRole("checkbox").uncheck();
  await click(buyer, "Save budget");
  await budget.getByText("Approval required for each message").waitFor();
  const updated = await tool("hosted_task", { task_id });
  assert.deepEqual([updated.budget.limit, updated.budget.remaining, updated.budget.automatic], [5, 1, false]);
  const ask = await tool("prepare_hosted_message", {
    task_id, action: "revise", version: updated.version, body: "One more.", client_key: "manual", use_budget: true,
  });
  assert.equal(ask.status, "pending");
  assert.equal(ask.paused_reason, "disabled");
  // Reopen the *first* approval link to reach the task without a new chat response.
  await buyer.goto(order.confirmation_url);
  await buyer.getByRole("link", { name: "Open task" }).click();
  const review = buyer.getByRole("link", { name: "Review revision" });
  await review.waitFor();
  const otherTab = await buyer.context().newPage();
  await otherTab.goto(ask.confirmation_url);
  await click(otherTab, "Reject");
  await otherTab.getByRole("heading", { name: "Request rejected" }).waitFor();
  await otherTab.close();
  await review.waitFor({ state: "detached" });
  await click(buyer, "Accept delivery");
  await buyer.getByRole("button", { name: "Write a review" }).waitFor();
  const { wallet } = await web(root + "/workspace");
  assert.deepEqual([wallet.spent, wallet.held], [4, 0]);
});
