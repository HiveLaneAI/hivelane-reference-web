// From the Web checkout, run against the matching Platform installation:
// HIVELANE_TEST_PYTHON=../hivelane-platform/.venv/bin/python node --test tests/integration/friend-invites.test.mjs
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import test from "node:test";
import { chromium } from "playwright";
import { confirmFromMessage } from "./invite-onboarding.mjs";

// No external API URL, production data, inherited server settings or email provider.
async function platform(t) {
  const python = process.env.HIVELANE_TEST_PYTHON;
  assert.ok(python, "Set HIVELANE_TEST_PYTHON to the matching Platform Python executable");
  await mkdir(".local", { recursive: true });
  const data = await mkdtemp(".local/invites-");
  const child = spawn(resolve(python), ["-IB", "-c", `
import os, socket, uvicorn
from cryptography.fernet import Fernet
from hivelane.bootstrap import create_app

sock = socket.socket()
sock.bind(("127.0.0.1", 0))
origin = "http://127.0.0.1:" + str(sock.getsockname()[1])
os.environ.update(HIVELANE_SITE_ORIGIN=origin, HIVELANE_MCP_PUBLIC_URL=origin,
                  HIVELANE_FRIEND_INVITE_KEY=Fernet.generate_key().decode())
class Server(uvicorn.Server):
    async def startup(self, sockets=None):
        await super().startup(sockets)
        print(origin, flush=True)

Server(uvicorn.Config(create_app(), log_level="warning", access_log=False, timeout_graceful_shutdown=3)).run(sockets=[sock])
`], {
    stdio: ["ignore", "pipe", "ignore"],
    env: { HIVELANE_DATA_DIR: resolve(data), HIVELANE_PASSWORD_SIGNUP_ENABLED: "1",
      HIVELANE_WEB_DIR: resolve(process.env.HIVELANE_TEST_OFFICIAL_WEB || "public") },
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

const button = (page, name) => page.getByRole("button", { name, exact: true });
const panel = page => page.locator("#network-invite");
const base = "/api/account/friend-invites";
const password = crypto.randomUUID();

async function authenticate(page, username, register = false) {
  if (register) await page.locator("#auth-sign-up").click();
  const form = page.locator(register ? "#password-signup-form" : "#login-form");
  await form.locator("input[name=username]").fill(username);
  await form.locator("input[name=password]").fill(password);
  await form.locator("button[type=submit]").click();
  await page.waitForURL(url => url.pathname === "/app");
}

async function get(page, path) {
  const response = await page.request.get(path, { headers: { "X-Hivelane-Client": "browser" } });
  assert.equal(response.status(), 200, path);
  return response.json();
}

async function counts(page, friends, received, sent) {
  const list = await get(page, "/api/account/contacts");
  assert.deepEqual([list.contacts.length, list.received.length, list.sent.length], [friends, received, sent]);
  return list;
}

async function inspect(page, name) {
  await page.evaluate(() => document.fonts.ready);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), name);
  const area = panel(page);
  if (await area.isVisible()) assert.ok(await area.evaluate(e => e.scrollWidth <= e.clientWidth + 1), name);
  if (process.env.HIVELANE_TEST_SCREENSHOTS) {
    await page.screenshot({ path: join(process.env.HIVELANE_TEST_SCREENSHOTS, name + ".png"), animations: "disabled" });
  }
}

// This tab still showed Pending when the other account accepted.
async function staleCancel(page) {
  const [response] = await Promise.all([
    page.waitForResponse(res => res.request().method() === "DELETE"),
    button(page, "Cancel request").click(),
  ]);
  assert.equal(new URL(response.url()).searchParams.get("pending_only"), "true");
  assert.equal(response.status(), 409);
}

async function copy(page, name) {
  await page.evaluate(() => { window.lastCopy = ""; });
  await button(page, name).click();
  await page.waitForFunction(() => window.lastCopy);
  return page.evaluate(() => window.lastCopy);
}

test("Real owner sessions use a share link and a code without auto-adding anyone", async t => {
  const browser = await chromium.launch();
  const errors = [];
  let sends = 0;
  t.after(async () => {
    await browser.close();
    assert.deepEqual(errors, []);
  });
  const origin = await platform(t);
  async function visit(path, width = 1280) {
    const page = await browser.newPage({ baseURL: origin, viewport: { width, height: 860 }, reducedMotion: "reduce" });
    page.setDefaultTimeout(6000);
    page.on("pageerror", error => errors.push(error.message));
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) {
        errors.push("Off-site request");
        return route.abort();
      }
      if (url.pathname === base + "/request") sends++;
      return route.continue();
    });
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "clipboard", { value: { writeText: async text => { window.lastCopy = text; } } });
    });
    await page.goto(path);
    return page;
  }

  const river = await visit("/sign-in#network/friends");
  await authenticate(river, "river", true);
  await river.locator("#share-invite").click();
  await button(river, "Create invite").waitFor();
  await inspect(river, "01-create-desktop");
  await button(river, "Create invite").click();
  await button(river, "Copy link").waitFor();
  await inspect(river, "02-share-desktop");
  const link = await copy(river, "Copy link");
  const code = await copy(river, "Copy code");
  assert.match(code, /^[A-HJ-NP-Z2-9]{4}(?:-[A-HJ-NP-Z2-9]{4}){2}$/);
  assert.equal(link, origin + "/app#network/invite/" + code);
  const agent = await copy(river, "Copy for agent");
  assert.ok(agent.includes(link) && agent.includes(origin + "/mcp"));
  await river.setViewportSize({ width: 365, height: 920 });
  await inspect(river, "03-share-mobile");
  await river.setViewportSize({ width: 1280, height: 860 });

  const maya = await visit(link, 390);
  await maya.locator("#login-panel").waitFor();
  assert.match(await maya.locator("#auth-intro").innerText(), /friend invite/i);
  assert.doesNotMatch(await maya.locator("body").innerText(), /river/i);
  await inspect(maya, "04-guest-mobile");
  await authenticate(maya, "maya", true);
  const send = button(maya, "Send friend request");
  await send.waitFor();
  assert.equal(maya.url(), link);
  const preview = await panel(maya).innerText();
  assert.ok(preview.includes("river") && preview.includes("maya"));
  await inspect(maya, "05-confirm-mobile");
  await counts(river, 0, 0, 0);
  assert.equal(sends, 0);
  await send.click();
  await button(maya, "Cancel request").waitFor();
  await maya.reload();
  await button(maya, "Cancel request").waitFor();
  assert.equal(sends, 1);
  await counts(maya, 0, 0, 1);
  await river.locator("#friends-requests").click();
  await button(river, "Accept").waitFor();
  await inspect(river, "06-received-desktop");
  // The pending row already links to Maya. Wait for the server to commit
  // acceptance before testing the stale tab's pending-only cancellation.
  const [acceptance] = await Promise.all([
    river.waitForResponse(res => res.request().method() === "POST"
      && /^\/api\/account\/contacts\/[^/]+\/accept$/.test(new URL(res.url()).pathname)),
    button(river, "Accept").click(),
  ]);
  assert.equal(acceptance.status(), 204);
  await counts(river, 1, 0, 0);
  await river.locator('#contacts-list a[href="#network/member/maya"]').waitFor();
  await staleCancel(maya);
  await maya.getByText("View friend", { exact: true }).waitFor();
  await inspect(maya, "09-friends-mobile");
  const a = await counts(river, 1, 0, 0);
  const b = await counts(maya, 1, 0, 0);
  assert.equal(a.contacts[0].id, b.contacts[0].id);
  for (const contact of [a.contacts[0], b.contacts[0]]) assert.equal(contact.use_for_matching, false);
  for (const page of [river, maya]) assert.equal((await get(page, "/api/account/network")).visible, false);
  await inspect(river, "07-friends-desktop");

  // An unrelated recipient can use the same code, but the inviter can decline.
  const sam = await visit("/sign-in#network/friends");
  await authenticate(sam, "sam", true);
  await sam.locator("#enter-invite").click();
  const input = panel(sam).getByLabel("Invite code or link");
  await input.fill(code.replaceAll("-", " ").toLowerCase());
  await input.press("Enter");
  await button(sam, "Send friend request").waitFor();
  assert.equal(sam.url(), link);
  await inspect(sam, "08-confirm-desktop");
  await button(sam, "Send friend request").click();
  await button(sam, "Cancel request").waitFor();
  await river.locator("#friends-requests").click();
  await button(river, "Decline").click();
  await river.getByText("No incoming requests.", { exact: true }).waitFor();
  await sam.reload();
  await panel(sam).getByText("Invite unavailable", { exact: true }).waitFor();
  await counts(sam, 0, 0, 0);

  // Signing in on a truncated link recovers via manual entry and checks the new account.
  const other = await visit(link.slice(0, -2), 350);
  const authCode = other.locator("#auth-friend-form input");
  await authCode.fill(code);
  await authCode.press("Enter");
  await authenticate(other, "river");
  await panel(other).getByText("This is your invite", { exact: true }).waitFor();
  await button(other, "Switch account").click();
  await authenticate(other, "maya");
  await other.getByText("View friend", { exact: true }).waitFor();
  assert.equal(other.url(), link);
  assert.equal(sends, 2);

  // Remove the connection. Old pages cannot silently recreate it.
  await river.locator("#friends-all").click();
  await button(river, "Remove").click();
  await button(river, "Remove friend").click();
  await river.getByText("Accepted friend requests will appear here.", { exact: true }).waitFor();
  await maya.reload();
  await panel(maya).getByText("Invite unavailable", { exact: true }).waitFor();
  await counts(river, 0, 0, 0);
  assert.equal(sends, 2);

  // Existing add-by-ID works both ways and an unknown address remains cancelable.
  await river.locator(".net-add").click();
  await river.getByLabel("Email or User ID").fill("@sam");
  await button(river, "Send friend request").click();
  await river.locator("#contacts-list").getByText("@sam", { exact: true }).waitFor();
  await sam.goto(link);
  await button(sam, "Accept").waitFor();
  await counts(river, 0, 0, 1);
  await button(sam, "Accept").click();
  await sam.getByText("View friend", { exact: true }).waitFor();
  await staleCancel(river);
  await river.locator('#contacts-list a[href="#network/member/sam"]').waitFor();
  await counts(river, 1, 0, 0);
  await river.locator(".net-add").click();
  await river.getByLabel("Email or User ID").fill("unmatched@example.invalid");
  await button(river, "Send friend request").click();
  await button(river, "Cancel request").click();
  await river.getByText("No pending requests.", { exact: true }).waitFor();
  await counts(river, 1, 0, 0);

  // Rotation invalidates the link. Revocation between preview and send fails closed.
  await river.locator("#share-invite").click();
  await button(river, "Replace invite").click();
  await button(river, "Confirm replacement").click();
  const fresh = await copy(river, "Copy link");
  assert.notEqual(fresh, link);
  await sam.reload();
  await panel(sam).getByText("Invite unavailable", { exact: true }).waitFor();
  await maya.goto(fresh);
  await send.click();
  await button(maya, "Cancel request").click();
  await maya.locator("#friends-heading").waitFor();
  await maya.goto(fresh);
  await panel(maya).getByText("Invite unavailable", { exact: true }).waitFor();
  await counts(maya, 0, 0, 0);
  await counts(river, 1, 0, 0);

  await button(river, "Replace invite").click();
  await button(river, "Confirm replacement").click();
  await maya.goto(await copy(river, "Copy link"));
  await send.waitFor();
  await button(river, "Revoke invite").click();
  await button(river, "Confirm revoke").click();
  await button(river, "Create invite").waitFor();
  await send.click();
  await panel(maya).getByText("Invite unavailable", { exact: true }).waitFor();
  await counts(river, 1, 0, 0);
  await counts(maya, 0, 0, 0);
  assert.equal(sends, 4);
});

test("One copied invitation takes a new user through OAuth and MCP to two explicit friend confirmations", async t => {
  await confirmFromMessage(t, await platform(t));
});

test("Returning to an open invitation after MCP signup in another tab resumes both confirmations", async t => {
  await confirmFromMessage(t, await platform(t), { resumeTab: true });
});
