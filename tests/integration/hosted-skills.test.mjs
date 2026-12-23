// HIVELANE_TEST_PYTHON=../hivelane-platform/.venv/bin/python node --test tests/integration/hosted-skills.test.mjs
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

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
  await api("/api/auth/register/password", { username, password: crypto.randomUUID() });
  headers["X-Hivelane-Account"] = (await api("/api/me")).account_id;
  return api;
}

test("A copied Skill link follows friendship, and one revised job permits a verified review", async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const baseURL = await platform(t);
  const page = async () => {
    const p = await browser.newPage({ baseURL, reducedMotion: "reduce" });
    p.setDefaultTimeout(10000);
    await p.route("**/*", r => new URL(r.request().url()).origin === baseURL ? r.continue() : r.abort());
    return p;
  };
  const owner = await page(), buyer = await page(), guest = await page();
  const author = await member(owner, "author"), client = await member(buyer, "buyer");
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
  await owner.locator('input[name="audience"][value="friends"]').check();
  await click(owner, "Review service");
  await owner.locator(".host-form input[type=checkbox]").check();
  await click(owner, "Publish service");
  await owner.getByRole("link", { name: "View listing" }).click();
  await click(owner, "Copy service link");
  const link = await owner.evaluate(() => window.lastCopy);
  const [skill] = (await author(root + "/workspace")).skills;
  assert.equal(link, baseURL + "/#service/hosted-" + skill.id);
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
