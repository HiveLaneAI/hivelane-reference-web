import assert from "node:assert/strict";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { chromium } from "playwright";

const root = fileURLToPath(new URL("../../public/", import.meta.url));
const plans = [{ interval: "monthly", amount_usd: 10 }, { interval: "yearly", amount_usd: 100 }];
const transaction = "txn_01h0j589qt1nee24210teqtz57";
const topUps = "/api/v1/credits/top-ups";
const packs = [
  { id: "starter", price_cents: 1000, credits: 100, currency: "USD" },
  { id: "standard", price_cents: 2500, credits: 275, currency: "USD" },
  { id: "plus", price_cents: 5000, credits: 600, currency: "USD" },
];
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
    if (pathname.startsWith("/api/v1/billing") || pathname.startsWith(topUps)) {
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

test("Credit pack links preserve locale and selection without a page-only language switch or live payments", async t => {
  const { page, endpoints, posts, fits, sdk } = await member(t, { guest: true, width: 350 });
  const checkNavigation = async (lang, name) => {
    const area = page.locator(".credit-packs");
    assert.equal(await area.getAttribute("lang"), lang);
    assert.equal(await area.getByRole("link", { name, exact: true }).getAttribute("href"), "#credits");
    assert.equal(await area.locator("a[hreflang]").count(), 0);
    assert.equal(await area.getByText(/^(English|简体中文)$/).count(), 0);
  };
  endpoints["/api/me"].available_credits = 19.5;
  endpoints[topUps] = { provider: "creem", enabled: false, environment: "disabled", packs };
  await page.goto("https://web.test/app#credits/top-up/zh-CN/plus");
  await page.evaluate(() => {
    document.head.append(Object.assign(document.createElement("meta"), {
      name: "hivelane-billing-privacy-zh-CN", content: "https://site.test/zh/privacy/",
    }));
  });
  await page.locator("#login-form [name=username]").fill("member");
  await page.locator("#login-form [name=password]").fill("fictional");
  await page.locator("#login-submit").click();
  await page.getByRole("heading", { name: "充值 Credit" }).waitFor();
  assert.equal(await page.getByRole("link", { name: "隐私政策" }).getAttribute("href"), "https://site.test/zh/privacy/");
  assert.ok(await page.getByRole("radio", { name: /进阶.*600/ }).isChecked());
  assert.match(await page.locator("#view").innerText(), /19.5/);
  assert.match(await page.locator(".pack-state").innerText(), /暂时无法付款.*不会下单或扣款/);
  assert.ok(await page.getByRole("button", { name: "暂未开放付款" }).isDisabled());
  await page.getByRole("radio", { name: /标准/ }).check();
  assert.match(page.url(), /#credits\/top-up\/zh-CN\/standard$/);
  await fits();
  await checkNavigation("zh-CN", "Credit 明细");
  await page.goto("https://web.test/app#credits/top-up/standard");
  await page.getByRole("heading", { name: "Top up credits" }).waitFor();
  await checkNavigation("en", "Credits");
  assert.equal(await page.locator(".credit-packs a[href='/privacy']").count(), 1);
  assert.match(await page.locator(".pack-state").innerText(), /Payments are unavailable.*won’t place an order/);
  assert.ok(await page.getByRole("radio", { name: /Standard.*275/ }).isChecked());
  for (const value of ["$10", "$25", "$50", "9.09¢", "8.33¢", "before tax", "No auto-renewal"]) {
    assert.ok((await page.locator("#view").innerText()).includes(value), value);
  }
  await page.getByRole("radio", { name: /Starter/ }).check();
  assert.match(page.url(), /#credits\/top-up\/starter$/);
  assert.match(await page.locator("#view").innerText(), /119.5/);
  await page.setViewportSize({ width: 1250, height: 900 });
  await fits();
  // An accidental removal of the button's disabled attribute alone cannot send a request.
  await page.getByRole("button", { name: "Payments unavailable" }).evaluate(b => { b.disabled = false; b.click(); });
  assert.equal(sdk(), 0);
  assert.deepEqual(posts, []);
});

test("Credit packs fail closed on an unknown environment or incomplete catalog", async t => {
  const { page, endpoints, posts } = await member(t);
  endpoints[topUps] = { provider: "creem", enabled: true, environment: "production", packs };
  await page.goto("https://web.test/app#credits/top-up");
  await page.getByRole("heading", { name: "Top up credits" }).waitFor();
  assert.ok(await page.getByRole("button", { name: "Payments unavailable" }).isDisabled());
  Object.assign(endpoints[topUps], { environment: "test", packs: [packs[0], packs[0], packs[2]] });
  await page.reload();
  await page.getByText(/Credit packs are unavailable/).waitFor();
  assert.equal(await page.getByRole("button", { name: /checkout/i }).count(), 0);
  assert.deepEqual(posts, []);
});

test("Only a wallet update changes available credits. A return URL or local selection has no effect", async t => {
  const { page, endpoints, posts } = await member(t);
  endpoints["/api/me"].available_credits = 100;
  endpoints[topUps] = { provider: "creem", enabled: false, environment: "disabled", packs };
  const update = Promise.withResolvers();
  await page.route("**/api/v1/hosted/events", async route => {
    await update.promise;
    await route.fulfill({ contentType: "text/event-stream", body: 'data: {"account_id":"owner","revision":2,"available_credits":101.4}\n\n' });
  });
  await page.goto("https://web.test/app?checkout_id=untrusted&status=paid#credits/top-up");
  await page.locator(".pack-wallet").waitFor();
  assert.equal(await page.locator(".pack-wallet strong").innerText(), "100");
  await page.getByRole("radio", { name: /Plus/ }).check();
  assert.equal(await page.locator(".pack-wallet strong").innerText(), "100");
  update.resolve();
  await page.getByText(/Balance after top-up · 701\.4 credits/).waitFor();
  assert.equal(await page.locator(".pack-wallet strong").innerText(), "101.4");
  assert.ok(await page.getByRole("radio", { name: /Plus/ }).isChecked());
  assert.deepEqual(posts, []);
});

test("A changed account retires the entire top-up view before checkout", async t => {
  const { page, endpoints, action } = await member(t);
  endpoints[topUps] = { provider: "creem", enabled: true, environment: "test", packs };
  await page.route("**/api/v1/credits/top-ups/checkout", route =>
    route.fulfill({ status: 409, json: { detail: "Account changed. Reload before continuing." } }));
  await page.goto("https://web.test/app#credits/top-up");
  await action("Open test checkout").click();
  await page.getByText("Your session changed", { exact: true }).waitFor();
  assert.equal(await page.locator(".pack-options").count(), 0);
});

test("Creem test checkout pins the owner, retries with one key, and validates the hosted URL", async t => {
  const { page, endpoints, posts, action, sdk } = await member(t);
  endpoints[topUps] = { provider: "creem", enabled: true, environment: "test", packs };
  endpoints[topUps + "/checkout"] = { checkout_url: "https://checkout.creem.io.invalid/ch_12345678" };
  await page.goto("https://web.test/app#credits/top-up/starter");
  const pay = action("Open test checkout");
  await pay.waitFor();
  assert.match(await page.locator(".pack-state").innerText(), /Creem test mode/);
  assert.deepEqual(posts, []);
  await pay.click();
  await page.getByText(/Could not open test checkout/).waitFor();
  assert.equal(posts[0][0], topUps + "/checkout");
  const { request_id } = posts[0][1];
  assert.match(request_id, /^[0-9a-f-]{36}$/);
  assert.deepEqual(posts[0][1], { pack_id: "starter", request_id, environment: "test" });
  const destination = "https://checkout.creem.io/ch_1234567890";
  endpoints[topUps + "/checkout"].checkout_url = destination;
  await page.route(destination, route => route.fulfill({ body: "Test only" }));
  await pay.click();
  await page.waitForURL(destination);
  assert.deepEqual(posts[1], posts[0]);
  assert.equal(posts.length, 2);
  assert.equal(sdk(), 0);
});

test("A tab reload resumes one ambiguous checkout and shows safe review guidance", async t => {
  const { page, endpoints, action, fits } = await member(t, { width: 350 });
  endpoints[topUps] = { provider: "creem", enabled: true, environment: "live", packs };
  const orders = [];
  await page.route("**/api/v1/credits/top-ups/checkout", route => {
    const request = route.request();
    assert.equal(request.headers()["x-hivelane-account"], "owner");
    orders.push(request.postDataJSON());
    if (orders.length === 1) return route.abort("timedout");
    return route.fulfill({ status: 409,
      json: { detail: "Checkout needs reconciliation. Synthetic private diagnostic." } });
  });
  await page.goto("https://web.test/app#credits/top-up/standard");
  await action("Continue to Creem").click();
  await page.getByText(/Could not open checkout/).waitFor();
  await page.reload();
  await action("Continue to Creem").waitFor();
  assert.equal(orders.length, 1);
  await action("Continue to Creem").click();
  await page.getByText(/credit activity and contact support.*Do not pay again/).waitFor();
  await fits();
  assert.doesNotMatch(await page.locator("#view").innerText(), /private diagnostic/);
  assert.equal(orders.length, 2);
  assert.deepEqual(orders[0], orders[1]);
});

test("Each live pack opens its own Creem checkout. Returning without paying keeps the original balance", async t => {
  const { page, endpoints, posts, action, sdk, fits } = await member(t, { width: 350 });
  endpoints["/api/me"].available_credits = 10;
  endpoints[topUps] = { provider: "creem", enabled: true, environment: "live", packs };
  await page.addInitScript(() => {
    document.addEventListener("DOMContentLoaded", () => {
      for (const name of ["refunds", "pricing", "terms", "privacy"]) {
        document.head.append(Object.assign(document.createElement("meta"), {
          name: "hivelane-billing-" + name, content: "https://site.test/" + name + "/",
        }));
      }
    });
  });
  for (const { id, price_cents, credits } of packs) {
    const destination = "https://www.creem.io/checkout/prod_" + id + "?checkout_id=ch_" + id;
    endpoints[topUps + "/checkout"] = { checkout_url: destination };
    await page.route(destination, route => route.fulfill({ body: "Simulated hosted checkout" }));
    const url = "https://web.test/app#credits/top-up/" + id;
    await page.goto(url);
    const checkout = action("Continue to Creem");
    await checkout.waitFor();
    const summary = await page.locator(".pack-summary").innerText();
    assert.ok(summary.includes(credits + " credits · $" + price_cents / 100 + " USD"));
    assert.match(await page.locator(".pack-state").innerText(), /Creem.*tax/);
    const links = page.locator(".credit-packs .billing-policies");
    assert.equal(await links.getByRole("link", { name: "Refund policy" }).getAttribute("href"), "https://site.test/refunds/");
    assert.equal(await links.getByRole("link").count(), 4);
    await fits();
    await checkout.evaluate(b => { b.click(); b.click(); });
    await page.waitForURL(destination);
    const [path, body] = posts.at(-1);
    assert.equal(path, topUps + "/checkout");
    assert.deepEqual(body, { pack_id: id, environment: "live", request_id: body.request_id });
    assert.match(body.request_id, /^[0-9a-f-]{36}$/);
    await page.goBack();
    await page.waitForURL(url);
    await checkout.waitFor();
    assert.ok(await checkout.isEnabled());
    assert.equal(await page.locator(".pack-wallet strong").innerText(), "10");
    await page.setViewportSize({ width: 1200, height: 900 });
  }
  assert.equal(posts.length, 3);
  assert.equal(new Set(posts.map(([, data]) => data.request_id)).size, 3);
  assert.equal(sdk(), 0);
});

test("An outstanding live checkout cannot navigate a tab that changed routes", async t => {
  const { page, endpoints, action } = await member(t);
  endpoints[topUps] = { provider: "creem", enabled: true, environment: "live", packs };
  const reply = Promise.withResolvers(), submitted = Promise.withResolvers();
  await page.route("**/api/v1/credits/top-ups/checkout", async route => {
    submitted.resolve();
    await reply.promise;
    await route.fulfill({ json: { checkout_url: "https://creem.io/checkout/ch_late" } });
  });
  await page.goto("https://web.test/app#credits/top-up");
  await action("Continue to Creem").click();
  await submitted.promise;
  await page.goto("https://web.test/app#settings/billing");
  await action("Continue to checkout").waitFor();
  const response = page.waitForResponse("**/api/v1/credits/top-ups/checkout");
  reply.resolve();
  await (await response).finished();
  assert.match(page.url(), /#settings\/billing$/);
});

test("Returning after sign-in waits for Platform even when the link claims success", async t => {
  const { page, endpoints, posts } = await member(t, { guest: true });
  const id = "be00bb19-938e-4284-b4df-5448823581bb";
  const notify = Promise.withResolvers();
  const wallet = { available: 12, pending: 0, held: 0, earned: 0, spent: 0, activity: [] };
  const account = { account_id: "owner", revision: 1, wallet };
  endpoints["/api/v1/hosted/workspace"] = account;
  await page.route("**/api/v1/hosted/events", async route => {
    await notify.promise;
    await route.fulfill({ contentType: "text/event-stream",
      body: 'data: {"account_id":"owner","revision":2,"available_credits":112}\n\n' });
  });
  await page.goto("https://web.test/app?status=paid&credits=600#credits/return/" + id);
  await page.locator("#login-form [name=username]").fill("member");
  await page.locator("#login-form [name=password]").fill("fictional");
  await page.locator("#login-submit").click();
  await page.getByText("No payment confirmed yet", { exact: true }).waitFor();
  assert.equal(page.url(), "https://web.test/app#credits/return/" + id);
  assert.equal(await page.locator(".credit-amount").textContent(), "12");
  account.revision = 2;
  wallet.available = 112;
  wallet.activity.push({ id, side: "preload", channel: "creem", environment: "live", status: "completed",
    amount: 100, title: "Starter credit pack", updated_at: 42 });
  notify.resolve();
  await page.getByText("100 credits added", { exact: true }).waitFor();
  assert.equal(await page.locator(".credit-amount").textContent(), "112");
  assert.deepEqual(posts, []);
});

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
  await page.getByRole("link", { name: "View credit packs" }).waitFor();
  assert.match(await page.locator(".billing-plan").innerText(), /Check availability and pricing.*won’t place an order/);
  assert.equal(await action("Continue to checkout").count(), 0);
  assert.doesNotMatch(await page.locator("#view").innerText(), /Pro preview|Upgrade to Pro|USD \/ (month|year)/);
  assert.equal(await page.getByRole("link", { name: "View credit packs" }).getAttribute("href"), "#credits/top-up");
  assert.deepEqual(posts, []);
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
