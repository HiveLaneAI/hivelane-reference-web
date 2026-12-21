import assert from "node:assert/strict";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { chromium } from "playwright";

const root = fileURLToPath(new URL("../../public/", import.meta.url));
const plans = [{ interval: "monthly", amount_usd: 10 }, { interval: "yearly", amount_usd: 100 }];
const transaction = "txn_01h0j589qt1nee24210teqtz57";
const months = Array.from({ length: 12 }, (_, i) => ({
  month: "2026-" + String(12 - i).padStart(2, "0"), earned: i ? 0 : 0.9, spent: 1,
}));

async function member(t, { guest = false, width = 1200 } = {}) {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width, height: 860 } });
  page.setDefaultTimeout(6000);
  const state = { enabled: true, environment: "sandbox", client_token: "test_public", plans, status: "free",
    pro: false, interval: null, paid_until: null, cancel_at_period_end: false, can_manage: false };
  const endpoints = {
    "/api/auth/session": { authenticated: !guest },
    "/api/auth/login": { authenticated: true },
    "/api/me": { username: "member", account_id: "owner", agent_id: "person" },
    "/api/account/profile": { username: "member" },
    "/api/admin/access": { allowed: false },
    "/api/v1/identity/agents": { agents: [] }, "/api/conversations": { conversations: [] },
    "/api/auth/google": { enabled: false }, "/api/auth/email": { enabled: false },
    "/api/auth/register/password": { enabled: false },
    "/api/v1/billing": state,
    "/api/v1/billing/checkout": { transaction_id: transaction },
    "/api/v1/billing/report": { months },
    "/api/v1/billing/portal": { url: "https://sandbox-customer-portal.paddle.com/cpl_123" },
  };
  const errors = [], posts = [];
  let sdk = 0, reads = 0;
  page.on("pageerror", e => errors.push(e.message));
  await page.route("**/*", route => {
    const req = route.request();
    const { pathname, origin } = new URL(req.url());
    if (req.url() === "https://cdn.paddle.com/paddle/v2/paddle.js") {
      sdk++;
      return route.fulfill({ contentType: "application/javascript", body: `
        window.Paddle = {
          Environment: { set(value) { window.env = value; } },
          Initialize({token, eventCallback}) {
            if (window.notify) throw Error("Repeated initialization");
            window.notify = eventCallback; window.tokenUsed = token;
          },
          Checkout: { open({transactionId}) { window.opened = transactionId; window.opens = (window.opens || 0) + 1; } },
        };` });
    }
    if (origin === "https://sandbox-customer-portal.paddle.com") return route.fulfill({ body: "Manage" });
    if (origin !== "https://web.test") { errors.push(origin); return route.abort(); }
    if (pathname === "/app" || pathname === "/sign-in") return route.fulfill({ path: resolve(root, "index.html") });
    if (pathname.startsWith("/assets/")) return route.fulfill({ path: resolve(root, pathname.slice(8)) });
    if (pathname.startsWith("/api/v1/billing")) {
      const headers = req.headers();
      if (headers["x-hivelane-account"] !== "owner" || headers["x-hivelane-client"] !== "browser" ||
          "x-hivelane-actor" in headers) errors.push("Incorrect owner scope");
      if (req.method() === "POST") posts.push([pathname, req.postDataJSON()]);
      if (pathname === "/api/v1/billing/report" && !state.pro) errors.push("Report requested without access");
      if (pathname === "/api/v1/billing") reads++;
    }
    if (pathname in endpoints) return route.fulfill({ json: endpoints[pathname] });
    return route.fulfill({ status: 404 });
  });
  const go = (suffix = "") => page.goto("https://web.test/app#settings/billing" + suffix);
  const action = name => page.getByRole("button", { name, exact: true });
  const event = name => page.evaluate(([name, transaction_id]) => window.notify({ name, data: { transaction_id } }), [name, transaction]);
  const fits = async () => assert.ok(await page.locator("#view").evaluate(v => v.scrollWidth <= v.clientWidth + 1));
  t.after(() => assert.deepEqual(errors, []));
  return { page, state, posts, go, action, event, fits, sdk: () => sdk, reads: () => reads, endpoints };
}

test("Billing preserves yearly intent through sign-in. Only the server can unlock the report", async t => {
  const { page, state, go, action, event, posts, fits, sdk } = await member(t, { guest: true, width: 350 });
  await go("/yearly");
  await page.locator("#login-form [name=username]").fill("member");
  await page.locator("#login-form [name=password]").fill("fictional");
  await page.locator("#login-submit").click();
  const checkout = action("Continue to checkout");
  await checkout.waitFor();
  assert.equal(page.url(), "https://web.test/app#settings/billing/yearly");
  assert.ok(await page.getByRole("radio", { name: /Yearly.*100/ }).isChecked());
  assert.deepEqual(posts, []);
  assert.equal(sdk(), 0);
  await fits();
  await checkout.dblclick();
  await page.waitForFunction(() => window.opened);
  assert.deepEqual(await page.evaluate(() => [window.env, window.tokenUsed, window.opened]), ["sandbox", "test_public", transaction]);
  assert.deepEqual(posts, [["/api/v1/billing/checkout", { interval: "yearly" }]]);
  await event("checkout.payment.failed");
  await page.getByText(/Payment failed/).waitFor();
  await event("checkout.closed");
  await checkout.click();
  await page.waitForFunction(() => window.opens === 2);
  assert.equal(sdk(), 1);
  await event("checkout.completed");
  await page.getByText(/Waiting for confirmation/).waitFor();
  assert.equal(await action("Download CSV").count(), 0);
  Object.assign(state, { pro: true, status: "active", interval: "yearly", can_manage: true, paid_until: "2027-12-01T00:00:00Z" });
  await action("Download CSV").waitFor();
  assert.equal(await page.locator(".billing tbody tr").count(), 12);
  const next = page.waitForEvent("download");
  await action("Download CSV").click();
  const download = await next;
  assert.match(download.suggestedFilename(), /\.csv$/);
  const lines = [];
  for await (const chunk of await download.createReadStream()) lines.push(chunk);
  const csv = Buffer.concat(lines).toString().trim().split(/\r?\n/);
  assert.equal(csv.length, 13);
  assert.equal(csv[1], "2026-12,0.9,1");
  await fits();
});

test("Billing handles disabled, pending, past due, paused, cancellation and portal access", async t => {
  const { page, state, go, action, posts, fits, sdk, endpoints } = await member(t);
  Object.assign(state, { enabled: false, client_token: null });
  await go("/monthly");
  await page.getByText(/Checkout is unavailable/).waitFor();
  assert.equal(await action("Continue to checkout").count(), 0);
  assert.equal(sdk(), 0);
  Object.assign(state, { enabled: true, client_token: "test_public", interval: "yearly", status: "pending" });
  await go();
  await page.getByText(/Checkout pending/).waitFor();
  assert.ok(await page.getByRole("radio", { name: /Yearly/ }).isChecked());
  Object.assign(state, { status: "past_due", can_manage: true });
  await action("Refresh status").click();
  await page.getByText(/Payment failed/).waitFor();
  assert.equal(await action("Continue to checkout").count(), 0);
  state.status = "paused";
  await action("Refresh status").click();
  await page.getByText(/Paused/).waitFor();
  Object.assign(state, { status: "active", pro: true, cancel_at_period_end: true, paid_until: "2027-01-01T00:00:00Z" });
  await action("Refresh status").click();
  await page.getByText(/Cancellation scheduled/).waitFor();
  await action("Download CSV").waitFor();
  await fits();
  Object.assign(state, { status: "canceled", pro: false });
  await action("Refresh status").click();
  await page.getByText(/Canceled/).waitFor();
  assert.equal(await action("Download CSV").count(), 0);
  endpoints["/api/v1/billing/portal"].url = "https://sandbox-customer-portal.paddle.com.invalid/session";
  await action("Manage subscription").click();
  await page.getByText(/Could not open/).waitFor();
  endpoints["/api/v1/billing/portal"].url = "https://sandbox-customer-portal.paddle.com/cpl_123";
  await action("Manage subscription").click();
  await page.waitForURL("https://sandbox-customer-portal.paddle.com/cpl_123");
  assert.deepEqual(posts, Array(2).fill(["/api/v1/billing/portal", {}]));
  assert.equal(sdk(), 0);
});

test("An abandoned checkout can be discarded. A linked subscription cannot start a second checkout", async t => {
  const { state, endpoints, page, go, action, sdk, posts } = await member(t);
  Object.assign(state, { status: "pending", interval: "monthly" });
  endpoints["/api/v1/billing/discard"] = { discarded: true };
  await go("/yearly");
  await action("Discard checkout").waitFor();
  assert.ok(await page.getByRole("radio", { name: /Yearly/ }).isChecked());
  Object.assign(state, { status: "free", interval: null });
  await action("Discard checkout").click();
  await page.getByText("Free", { exact: true }).waitFor();
  assert.deepEqual(posts, [["/api/v1/billing/discard", {}]]);
  Object.assign(state, { status: "pending", interval: "monthly", can_manage: true });
  await action("Refresh status").click();
  await page.getByText("Confirming payment").waitFor();
  assert.equal(await action("Continue to checkout").count(), 0);
  assert.equal(await action("Discard checkout").count(), 0);
  assert.equal(sdk(), 0);
});

test("A payment notification has bounded retries, ignores foreign events and never grants Pro", async t => {
  const { page, go, state, action, event, reads, posts } = await member(t);
  Object.assign(state, { environment: "production", client_token: "live_synthetic" });
  await page.clock.install();
  await go("/monthly");
  const checkout = action("Continue to checkout");
  await checkout.click();
  await page.waitForFunction(() => window.opened);
  assert.equal(await page.evaluate(() => window.env), undefined);
  assert.deepEqual(posts, [["/api/v1/billing/checkout", { interval: "monthly" }]]);
  await page.evaluate(() => window.notify({ name: "checkout.completed", data: { transaction_id: "txn_other" } }));
  assert.equal(reads(), 1);
  await event("checkout.completed");
  await page.getByText(/Waiting for confirmation/).waitFor();
  for (let i = 0; i < 8; i++) {
    await page.clock.fastForward(6000);
    if (await page.getByText(/taking longer/).isVisible()) break;
  }
  await page.getByText(/taking longer/).waitFor();
  await page.clock.fastForward(60_000);
  assert.equal(reads(), 5);
  assert.equal(await action("Download CSV").count(), 0);
  assert.ok(await checkout.isDisabled());
  assert.ok(await action("Refresh status").isEnabled());
});

test("Failed SDK loading creates no checkout and stale account responses retire the view", async t => {
  const { page, go, action, posts } = await member(t);
  await page.route("https://cdn.paddle.com/**", route => route.abort());
  await go();
  await action("Continue to checkout").click();
  await page.getByText(/Could not open checkout/).waitFor();
  assert.deepEqual(posts, []);
  await page.route("**/api/v1/billing", route => route.fulfill({
    status: 409, json: { detail: "Account changed. Reload before continuing." },
  }));
  await action("Refresh status").click();
  await page.getByText("Your session changed").waitFor();
  assert.equal(await action("Continue to checkout").count(), 0);
});
