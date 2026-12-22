// A deterministic client exercises invitation handoff on the real local Platform.
import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { chromium, request } from "playwright";

// Intercept the OAuth redirect in the browser, without opening another socket.
const callback = "http://127.0.0.1:8976/finish";
const button = (page, name) => page.getByRole("button", { name, exact: true });

async function register(page, username) {
  await page.locator("#auth-sign-up").click();
  const form = page.locator("#password-signup-form");
  await form.locator("input[name=username]").fill(username);
  await form.locator("input[name=password]").fill(randomUUID());
  await form.locator("button[type=submit]").click();
}

async function account(page, path) {
  const reply = await page.request.get("/api/" + path, {
    headers: { "X-Hivelane-Client": "browser" }, maxRedirects: 0,
  });
  assert.equal(reply.status(), 200, path);
  return reply.json();
}

async function contacts(page, friends, received, sent) {
  const list = await account(page, "account/contacts");
  assert.deepEqual([list.contacts.length, list.received.length, list.sent.length], [friends, received, sent]);
  return list.contacts;
}

async function copyInvitation(page) {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", { value: {
      writeText: async text => { window.copied = text; },
    } });
  });
  await page.goto("/sign-in#network/friends");
  await register(page, "river");
  await page.locator("#share-invite").click();
  await button(page, "Create invite").click();
  await button(page, "Copy for agent").click();
  await page.waitForFunction(() => window.copied);
  return page.evaluate(() => window.copied);
}

// All recipient inputs come from a single clipboard write. Never follow an
// endpoint outside this test's origin, even if the copied instructions change.
function parseInvitation(text, origin) {
  const [link, resource] = text.match(/https?:\/\/\S+/g) || [];
  const json = text.match(/\bidentity\((\{[^}]+\})\)/)?.[1];
  assert.ok(json, "Include the MCP identity arguments");
  const args = JSON.parse(json);
  assert.deepEqual(Object.keys(args).sort(), ["friend_invite", "invite_ref"]);
  assert.ok(/^[A-HJ-NP-Z2-9]{4}(?:-[A-HJ-NP-Z2-9]{4}){2}$/.test(args.friend_invite));
  assert.ok(/^[0-9a-f]{32}$/.test(args.invite_ref), "Include the private agent handoff reference");
  assert.ok(resource === origin + "/mcp" && link === origin + "/app#network/invite/" + args.friend_invite);
  assert.ok(/Find help/.test(text) && /Send friend request.*Accept/s.test(text), "Explain both confirmations");
  return { resource, args, link };
}

async function connect(client, page, resource) {
  const challenge = await client.post(resource, { data: { jsonrpc: "2.0", id: 1, method: "tools/list" } });
  assert.equal(challenge.status(), 401);
  assert.ok(challenge.headers()["www-authenticate"].includes("/.well-known/oauth-protected-resource/mcp"));
  const protectedResource = await client.get("/.well-known/oauth-protected-resource/mcp");
  assert.equal((await protectedResource.json()).resource, resource);
  const metadata = await (await client.get("/.well-known/oauth-authorization-server")).json();
  const origin = new URL(resource).origin;
  assert.equal(metadata.registration_endpoint, origin + "/register");
  assert.equal(metadata.authorization_endpoint, origin + "/authorize");
  assert.equal(metadata.token_endpoint, origin + "/token");
  const scope = "hivelane:discover hivelane:messages";
  const registration = await client.post(metadata.registration_endpoint, { data: {
    redirect_uris: [callback], client_name: "Invite onboarding", scope,
    grant_types: ["authorization_code", "refresh_token"], token_endpoint_auth_method: "none",
  } });
  assert.equal(registration.status(), 201);
  const { client_id } = await registration.json();
  const verifier = randomBytes(48).toString("base64url");
  const state = randomUUID();
  const params = new URLSearchParams({
    client_id, state, redirect_uri: callback, resource, scope, response_type: "code",
    code_challenge_method: "S256", code_challenge: createHash("sha256").update(verifier).digest("base64url"),
  });
  await page.goto(metadata.authorization_endpoint + "?" + params);
  const consent = new URL(page.url());
  assert.ok(consent.pathname === "/oauth/consent" && consent.searchParams.has("request"));
  await page.locator("#sign-in").click();
  await page.waitForURL(url => url.pathname === "/sign-in");
  assert.ok(new URL(page.url()).searchParams.get("return_to") === consent.pathname + consent.search);
  await register(page, "maya");
  await page.locator("#consent-form").waitFor();
  assert.ok(page.url() === consent.href, "Signup should return to the original consent ticket");
  assert.equal(await page.locator("#account").innerText(), "Signed in as maya");
  assert.equal((await account(page, "auth/connections")).connections.length, 0);
  await contacts(page, 0, 0, 0);
  await page.locator("#agent").selectOption("new");
  await page.locator("#name").fill("Maya Assistant");
  await page.getByRole("radio", { name: "Find help" }).check();
  await button(page, "Authorize this connection").click();
  await page.waitForURL(url => url.origin + url.pathname === callback);
  const redirect = new URL(page.url()).searchParams;
  assert.ok(redirect.get("state") === state && redirect.get("code"));
  const token = await client.post(metadata.token_endpoint, { form: {
    client_id, code: redirect.get("code"), code_verifier: verifier,
    redirect_uri: callback, resource, grant_type: "authorization_code",
  } });
  assert.equal(token.status(), 200);
  const { access_token } = await token.json();
  const { connections } = await account(page, "auth/connections");
  assert.ok(access_token && connections.length === 1 && connections[0].agent_name === "Maya Assistant");
  assert.deepEqual(connections[0].scopes.toSorted(), scope.split(" "));
  return { access_token, agent_id: connections[0].agent_id };
}

async function preview(client, { resource, args, link }, grant) {
  const headers = { Authorization: "Bearer " + grant.access_token, Accept: "application/json, text/event-stream" };
  let id = 0;
  async function call(method, params) {
    const reply = await client.post(resource, { headers, data: { jsonrpc: "2.0", id: ++id, method, params } });
    assert.equal(reply.status(), 200, method);
    const message = await reply.json();
    assert.ok(message.id === id && message.result && !message.result.isError, method);
    return message.result;
  }
  const hello = await call("initialize", {
    protocolVersion: "2025-11-25", capabilities: {},
    clientInfo: { name: "Invitation test", version: "1" },
  });
  assert.ok(hello.capabilities.tools && hello.instructions.includes("friend_invite"));
  headers["MCP-Protocol-Version"] = hello.protocolVersion;
  const ready = await client.post(resource, {
    headers, data: { jsonrpc: "2.0", method: "notifications/initialized" },
  });
  assert.equal(ready.status(), 202);
  const { tools } = await call("tools/list", {});
  const identity = tools.find(tool => tool.name === "identity");
  const fields = identity?.inputSchema.properties;
  assert.ok(fields?.friend_invite && fields.invite_ref, "Hosted identity should advertise both invite fields");
  const result = await call("tools/call", { name: "identity", arguments: args });
  const me = result.structuredContent;
  assert.ok(me?.username === "maya" && me.agent_id === grant.agent_id && me.agent_name === "Maya Assistant");
  assert.equal(me.setup_state, "friend_invite");
  assert.equal(me.friend_invite.status, "confirm_on_web");
  if (args.invite_ref) assert.equal(me.friend_invite.inviter_username, "river");
  else assert.ok(!("inviter_username" in me.friend_invite), "A code alone may not reveal the inviter");
  assert.ok(me.friend_invite.confirmation_url === link);
  return me.friend_invite.confirmation_url;
}

async function onboard(t, origin) {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const client = await request.newContext({ baseURL: origin, maxRedirects: 0 });
  t.after(() => client.dispose());
  let sends = 0, accepts = 0, errors = 0;
  async function newOwner() {
    const page = await browser.newPage({ baseURL: origin, serviceWorkers: "block", reducedMotion: "reduce" });
    page.setDefaultTimeout(8000);
    page.on("pageerror", () => errors++);
    await page.route("**/*", route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin + url.pathname === callback) return route.fulfill({ status: 200, body: "Connected" });
      if (url.origin !== origin) {
        errors++;
        return route.abort();
      }
      if (request.method() === "POST" && url.pathname === "/api/account/friend-invites/request") sends++;
      if (request.method() === "POST" && url.pathname.endsWith("/accept")) accepts++;
      return route.continue();
    });
    return page;
  }
  const river = await newOwner();
  const invitation = parseInvitation(await copyInvitation(river), origin);
  const maya = await newOwner();
  const grant = await connect(client, maya, invitation.resource);
  await maya.goto(await preview(client, invitation, grant));
  const send = button(maya, "Send friend request");
  await send.waitFor();
  const panel = maya.locator("#network-invite");
  const people = await panel.innerText();
  assert.ok(people.includes("@river") && people.includes("@maya"));
  await contacts(river, 0, 0, 0);
  await contacts(maya, 0, 0, 0);
  assert.deepEqual([sends, accepts], [0, 0]);

  await send.click();
  await button(maya, "Cancel request").waitFor();
  // Retry both the older code-only handoff and the original invitation.
  await preview(client, { ...invitation, args: { friend_invite: invitation.args.friend_invite } }, grant);
  await maya.goto(await preview(client, invitation, grant));
  await maya.reload();
  await button(maya, "Cancel request").waitFor();
  await contacts(river, 0, 1, 0);
  await contacts(maya, 0, 0, 1);
  assert.deepEqual([sends, accepts], [1, 0]);

  await river.locator("#friends-requests").click();
  // The pending request also links to Maya. Wait for the write to finish
  // before opening the other account's list.
  const [accepted] = await Promise.all([
    river.waitForResponse(r => r.request().method() === "POST" && new URL(r.url()).pathname.endsWith("/accept")),
    button(river, "Accept").click(),
  ]);
  assert.ok(accepted.ok());
  await river.locator("#friends-heading").waitFor();
  await river.locator('#contacts-list a[href="#network/member/maya"]').waitFor();
  await maya.goto("/app#network/friends");
  await maya.locator('#contacts-list a[href="#network/member/river"]').waitFor();
  const [a] = await contacts(river, 1, 0, 0);
  const [b] = await contacts(maya, 1, 0, 0);
  assert.ok(a.id && a.id === b.id && a.use_for_matching === false && b.use_for_matching === false);
  assert.deepEqual([sends, accepts, errors], [1, 1, 0]);
}

export async function confirmFromMessage(t, origin) {
  try {
    await onboard(t, origin);
  } catch (error) {
    // Playwright call logs can include OAuth URLs, request headers or input values.
    if (error instanceof assert.AssertionError) throw error;
    const frame = error.stack?.split("\n").find(line => line.trim().startsWith("at ") &&
      line.includes("invite-onboarding.mjs:"));
    throw new Error(error.name + " during invite onboarding " + (frame?.trim() || ""));
  }
}
