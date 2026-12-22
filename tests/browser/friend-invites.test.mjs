import assert from "node:assert/strict";
import { resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const root = process.env.HIVELANE_TEST_OFFICIAL_WEB || fileURLToPath(new URL("../../public/", import.meta.url));
const origin = "https://web.test";
const base = "/api/account/friend-invites";
const code = "7KMP-4TQW-8NXR";
const link = origin + "/app#network/invite/" + code;
const ref = "vS9E6QfV_-ABcdefGh1234";
const privateLink = link + "." + ref;
const button = (page, name) => page.getByRole("button", { name, exact: true });

async function open(t, hash, username, width, config = { enabled: true, server_url: origin + "/mcp" }) {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width, height: 820 } });
  page.setDefaultTimeout(5000);
  const errors = [], calls = [];
  page.on("pageerror", error => errors.push(error.message));
  const me = { username, account_id: "owner", agent_id: "personal", friend_invites_enabled: true };
  const endpoints = {
    "/api/auth/session": { authenticated: true }, "/api/me": me,
    "/api/account/profile": { username }, "/api/admin/access": { allowed: false },
    "/api/v1/identity/agents": { agents: [] }, "/api/conversations": { conversations: [] },
    "/api/auth/google": { enabled: false }, "/api/auth/email": { enabled: false },
    "/api/auth/register/password": { enabled: false },
    "/api/mcp/config": config,
    "/api/account/contacts": { contacts: [], received: [], sent: [] },
  };
  const invite = { id: crypto.randomUUID(), code, expires_at: Math.floor(Date.now() / 1000) + 86400,
    remaining: 20, redisplay: true, agent_ref: ref };
  await page.route("**/*", route => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;
    if (url.origin !== origin || [code, ref].some(value => req.url().includes(value) || req.headers().referer?.includes(value))) {
      errors.push("Unexpected origin or invite leaked in URL");
      return route.abort();
    }
    const json = json => route.fulfill({ json });
    if (path === "/app") return route.fulfill({ path: resolve(root, "index.html") });
    if (path.startsWith("/assets/")) return route.fulfill({ path: resolve(root, path.slice(8)) });
    if (req.method() === "GET" && endpoints[path]) return json(endpoints[path]);
    if (path.startsWith(base)) {
      if (req.headers()["x-hivelane-account"] !== me.account_id) errors.push("Unpinned invitation");
      calls.push({ path, method: req.method(), data: req.postDataJSON() });
      if (path === base + "/current") return json({ invite });
      if (path === base + "/" + invite.id + "/share") return route.fulfill({ status: 204 });
      if (path === base + "/preview") {
        return json({ status: "available", viewer: me.username, username: "river", confirmation: "preview-token" });
      }
      if (path === base + "/request") {
        return route.fulfill({ status: 410, json: { detail: "Invite unavailable" } });
      }
    }
    if (req.method() !== "GET" || path.startsWith(base)) errors.push(req.method() + " " + path);
    return route.fulfill({ status: 404 });
  });
  await page.addInitScript(() => {
    const original = window.fetch;
    window.fetch = (...args) => {
      window.firstHref ??= location.href;
      return original(...args);
    };
    Object.defineProperty(navigator, "share", { configurable: true, value: async data => {
      window.attemptedShare = data;
      throw new DOMException("Canceled", "AbortError");
    } });
    Object.defineProperty(navigator, "clipboard", { value: { writeText: async () => {
      throw new DOMException("Blocked", "NotAllowedError");
    } } });
  });
  await page.goto(origin + "/app" + hash);
  t.after(() => assert.deepEqual(errors, []));
  return { page, calls, me };
}

test("Canceling mobile share and blocking the clipboard still leave the same invite selectable", async t => {
  const { page, calls } = await open(t, "#network/share", "river", 340);
  await button(page, "Share invite").click();
  const panel = page.locator("#network-invite");
  await panel.getByText("Sharing canceled.", { exact: true }).waitFor();
  const share = await page.evaluate(() => window.attemptedShare);
  assert.ok(share.url === link || share.text.includes(link));
  assert.ok(share.text.includes(code));
  assert.ok(!JSON.stringify(share).includes(ref));
  assert.match(await panel.innerText(), /@river/);
  assert.doesNotMatch(share.text, /MCP|agent/i);
  await page.evaluate(() => { Object.defineProperty(navigator, "share", { value: undefined }); });
  await button(page, "Share invite").click();
  const fallback = panel.locator("textarea[readonly]");
  await fallback.waitFor();
  const text = await fallback.inputValue();
  assert.ok(text.includes(link) && text.includes(code));
  assert.doesNotMatch(text, /MCP|agent/i);
  for (const [name, expected] of [["Copy link", link], ["Copy code", code], ["Copy for agent", null]]) {
    await button(page, name).click();
    await fallback.waitFor();
    const value = await fallback.inputValue();
    if (expected) assert.equal(value, expected);
    else {
      assert.deepEqual(value.split("\n"), ["Let’s connect on Hivelane.", privateLink, "MCP · " + origin + "/mcp"]);
      assert.doesNotMatch(value, /Grok|identity|OAuth|setup|invite_ref|friend_invite|role|confirm/i);
    }
    assert.ok(await fallback.evaluate(e => !e.disabled && e.selectionEnd - e.selectionStart === e.value.length));
    assert.ok(await panel.evaluate(e => e.scrollWidth <= e.clientWidth + 1));
  }
  assert.ok(calls.every(({ path }) => path.endsWith("/current") || path.endsWith("/share")));
  assert.ok(await page.evaluate(ref => !JSON.stringify([localStorage, sessionStorage]).includes(ref), ref));
  for (const call of calls.filter(call => call.path.endsWith("/share"))) {
    assert.deepEqual(Object.keys(call.data), ["method"]);
    assert.ok(["native", "link", "code", "agent"].includes(call.data.method));
  }
});

test("An instance without hosted MCP keeps the invite web-only and usable", async t => {
  const { page } = await open(t, "#network/share", "river", 360, { enabled: false });
  const panel = page.locator("#network-invite");
  await panel.getByText(/Agent setup is unavailable/).waitFor();
  assert.equal(await button(page, "Copy for agent").count(), 0);
  await button(page, "Copy link").click();
  assert.equal(await panel.locator("textarea").inputValue(), link);
  await button(page, "Copy code").click();
  assert.equal(await panel.locator("textarea").inputValue(), code);
});

test("A private link loses the agent reference before browser sign-in checks or sharing", async t => {
  const { page, calls } = await open(t, new URL(privateLink).hash, "maya", 360);
  const send = button(page, "Send friend request");
  await send.waitFor();
  assert.equal(await page.evaluate(() => window.firstHref), link.replace("/app#", "/sign-in#"));
  assert.equal(page.url(), link);
  assert.deepEqual(calls, [{ method: "POST", path: base + "/preview", data: { code } }]);
  await page.evaluate(value => { location.hash = value; }, new URL(privateLink).hash);
  await page.waitForURL(link);
  await send.waitFor();
  assert.ok(await page.evaluate(ref => !JSON.stringify([localStorage, sessionStorage, history.state]).includes(ref), ref));
  assert.ok(calls.every(call => call.path.endsWith("/preview") && !JSON.stringify(call).includes(ref)));
});

test("Malformed text stays local. A failed confirmation never shows a pending request", async t => {
  const { page, calls } = await open(t, "#network/invite", "guest_member", 1100);
  const input = page.locator("#network-invite").getByLabel("Invite code or link");
  const panel = page.locator("#network-invite");
  for (const value of [link.slice(0, -2), link.replace("web.test", "other.invalid")]) {
    await input.fill(value);
    await input.press("Enter");
    await panel.getByText(/Check the invite code/).waitFor();
    assert.equal(calls.length, 0);
  }
  await input.fill("7kmp 4tqw 8nxr");
  await input.press("Enter");
  const send = button(page, "Send friend request");
  await send.waitFor();
  assert.equal(page.url(), link);
  assert.deepEqual(calls, [{ method: "POST", path: base + "/preview", data: { code } }]);
  await send.evaluate(control => { control.click(); control.click(); });
  await page.getByText(/Invite unavailable/).first().waitFor();
  assert.deepEqual(calls.filter(call => call.path.endsWith("/request")), [
    { method: "POST", path: base + "/request", data: { code, confirmation: "preview-token" } },
  ]);
  assert.doesNotMatch(await panel.innerText(), /pending|request sent/i);
});

test("A session change before sending requires a new preview and explicit confirmation", async t => {
  const { page, calls, me } = await open(t, new URL(link).hash, "first_member", 390);
  const send = button(page, "Send friend request");
  await send.waitFor();
  assert.match(await page.locator("#network-invite").innerText(), /@first_member/);
  Object.assign(me, { account_id: "another", username: "other_member" });
  await send.click();
  await page.locator("#network-invite").getByText(/@other_member/).waitFor();
  assert.ok(await send.isVisible());
  assert.deepEqual(calls.map(call => call.path), [base + "/preview", base + "/preview"]);
});

test("Registration and canceled Google sign-in preserve only a trusted OAuth consent destination", async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 360, height: 780 } });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const consent = "/oauth/consent?request=" + "a1_-".repeat(10);
  const start = origin + "/sign-in?return_to=" + encodeURIComponent(consent);
  let cancel = true;
  const replies = {
    "/api/auth/session": { authenticated: false }, "/api/me": { must_change_password: false },
    "/api/auth/google": { enabled: true }, "/api/auth/email": { enabled: false },
    "/api/auth/register/password": { enabled: true }, "/api/v1/credits/policy": { signup_credits: 100 },
    "/api/auth/google/complete": { registered: true },
  };
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    if (url.origin !== origin) {
      errors.push("Unexpected origin");
      return route.abort();
    }
    if (path === "/sign-in" || path === "/app") return route.fulfill({ path: resolve(root, "index.html") });
    if (path === "/google-callback") return route.fulfill({ path: resolve(root, "google-callback.html") });
    if (path.startsWith("/assets/")) return route.fulfill({ path: resolve(root, path.slice(8)) });
    if (path + url.search === consent) return route.fulfill({ contentType: "text/html", body: "<h1>Confirm access</h1>" });
    if (path === "/api/auth/google/start") {
      const result = cancel ? "error=access_denied" : "code=example";
      return route.fulfill({ json: { authorization_url: origin + "/google-callback?state=sso_expected&" + result } });
    }
    if (replies[path]) return route.fulfill({ json: replies[path] });
    return route.fulfill({ status: 404 });
  });

  await page.goto(privateLink);
  await page.locator("#auth-sign-up").click();
  assert.equal(page.url(), link.replace("/app#", "/sign-in?mode=register#"));
  await page.locator("#google-sign-in").click();
  const back = page.locator("#google-callback-return");
  await back.waitFor();
  assert.equal(await back.getAttribute("href"), link.slice(origin.length).replace("/app#", "/sign-in#"));
  await page.goto(start);
  await page.locator("#auth-sign-up").click();
  assert.match(await page.locator("#auth-intro").innerText(), /agent.*access/i);
  await page.locator("#google-sign-in").click();
  await page.locator("#google-callback-return").click();
  await page.waitForURL(start);
  cancel = false;
  await page.locator("#google-sign-in").click();
  await page.waitForURL(origin + consent);
  assert.equal(await page.evaluate(() => sessionStorage.length), 0);

  await page.goto(start);
  await page.locator("#auth-sign-up").click();
  const signup = page.locator("#password-signup-form");
  await signup.getByLabel("Username").fill("maya");
  await signup.getByLabel("Password").fill(crypto.randomUUID());
  await signup.getByRole("button").click();
  await page.waitForURL(origin + consent);
  assert.deepEqual(errors, []);
});
