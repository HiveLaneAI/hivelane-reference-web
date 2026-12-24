// A deterministic client exercises invitation handoff on the real local Platform.
import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { chromium, request } from "playwright";

// Intercept the OAuth redirect in the browser, without opening another socket.
export const callback = "http://127.0.0.1:8976/finish";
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

// Only the greeting and two links are copied. Tool instructions come from MCP.
function parseInvitation(text, origin) {
  const lines = text.split("\n");
  assert.ok(lines.length === 3 && lines[0] === "Let’s connect on Hivelane.");
  const privateLink = lines[1];
  const parts = privateLink.match(/\/([A-HJ-NP-Z2-9]{4}(?:-[A-HJ-NP-Z2-9]{4}){2})\.([A-Za-z0-9_-]{22})$/);
  assert.ok(parts, "The private link must carry a code and reference in its fragment");
  const [, code, ref] = parts;
  const link = origin + "/app#network/invite/" + code;
  const resource = lines[2].match(/^MCP · (\S+)$/)?.[1];
  assert.ok(privateLink === link + "." + ref && resource === origin + "/mcp");
  return { resource, privateLink, link, code, ref };
}

// The browser and the connector use separate cookie jars. Check every connector
// exchange, including the unauthenticated challenge, discovery and token request.
function checkedClient(api, { resource, privateLink, ref }) {
  async function send(method, url, options = {}) {
    const { data, headers, form } = options;
    assert.ok(!JSON.stringify([url, headers, form]).includes(ref), "Unexpected reference in URL, headers or form");
    if (data && JSON.stringify(data).includes(ref)) {
      assert.ok(url === resource && headers?.Authorization?.startsWith("Bearer ") &&
        data.method === "tools/call" && data.params.name === "preview_friend_invite" &&
        data.params.arguments.code === privateLink, "Reference outside authenticated invitation preview");
    }
    const reply = await api[method](url, options);
    assert.ok(!JSON.stringify(reply.headers()).includes(ref) && !(await reply.text()).includes(ref),
      "Do not echo the reference in OAuth or MCP responses");
    return reply;
  }
  return { get: url => send("get", url), post: (url, options) => send("post", url, options) };
}

export async function connectRequester(client, page, resource, clientName = "Invite onboarding") {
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
    redirect_uris: [callback], client_name: clientName, scope,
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
  assert.equal(connections[0].identity_verified_at, null);
  assert.equal(connections[0].setup_purpose, "requester");
  return { access_token, connections };
}

async function unchangedGrant(page, grant) {
  const { connections } = await account(page, "auth/connections");
  assert.ok(isDeepStrictEqual(connections, grant.connections), "Preview must not verify identity or change setup");
}

export async function openMCP(client, resource, grant, name) {
  const headers = { Authorization: "Bearer " + grant.access_token, Accept: "application/json, text/event-stream" };
  let id = 0;
  async function call(method, params) {
    const reply = await client.post(resource, { headers, data: { jsonrpc: "2.0", id: ++id, method, params } });
    assert.equal(reply.status(), 200, method);
    const message = await reply.json();
    assert.ok(message.id === id && message.result && !message.result.isError, params.name || method);
    return message.result;
  }
  const hello = await call("initialize", {
    protocolVersion: "2025-11-25", capabilities: {},
    clientInfo: { name, version: "1" },
  });
  headers["MCP-Protocol-Version"] = hello.protocolVersion;
  const ready = await client.post(resource, {
    headers, data: { jsonrpc: "2.0", method: "notifications/initialized" },
  });
  assert.equal(ready.status(), 202);
  return { hello, call };
}

async function preview(client, { resource, privateLink, link, code }, grant, codeOnly = false) {
  const { hello, call } = await openMCP(client, resource, grant, "Invitation test");
  assert.ok(hello.capabilities.tools && /preview_friend_invite first/i.test(hello.instructions) &&
    /(?:entire|full|original|complete)[^.]*link[^.]*fragment[^.]*as code/i.test(hello.instructions),
    "Initialization must direct a new client to preview the entire link, including its fragment, first");
  const { tools } = await call("tools/list", {});
  const tool = tools.find(tool => tool.name === "preview_friend_invite");
  assert.equal(tool.annotations?.readOnlyHint, true);
  assert.deepEqual(Object.keys(tool.inputSchema.properties), ["code"]);
  const args = { code: codeOnly ? code : privateLink };
  const result = await call("tools/call", { name: tool.name, arguments: args });
  const handoff = result.structuredContent;
  assert.equal(handoff.status, "confirm_on_web");
  assert.ok(handoff.confirmation_url === link && handoff.next_step);
  if (codeOnly) {
    assert.ok(!("inviter_username" in handoff) && !("viewer_username" in handoff));
    assert.ok(!/river|maya/i.test(JSON.stringify(result).replaceAll(link, "")),
      "A code alone must not reveal either person");
  } else {
    assert.equal(handoff.viewer_username, "maya");
    assert.equal(handoff.inviter_username, "river");
  }
  return handoff.confirmation_url;
}

async function onboard(t, origin, resumeTab) {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const api = await request.newContext({ baseURL: origin, maxRedirects: 0 });
  t.after(() => api.dispose());
  let sends = 0, accepts = 0, errors = 0, ref;
  async function newOwner(context) {
    context ??= await browser.newContext({ baseURL: origin, serviceWorkers: "block", reducedMotion: "reduce" });
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    page.on("pageerror", () => errors++);
    await page.route("**/*", route => {
      const request = route.request();
      const url = new URL(request.url());
      if (ref && JSON.stringify([url.href, request.headers(), request.postData()]).includes(ref)) {
        errors++;
        return route.abort();
      }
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
  ref = invitation.ref;
  const client = checkedClient(api, invitation);
  // An owner can open the private link without a connector. Strip the reference
  // before sign-in and never persist it in browser storage.
  const guest = await newOwner();
  await guest.goto(invitation.privateLink);
  await guest.locator("#login-panel").waitFor();
  assert.ok(guest.url() === invitation.link.replace("/app#", "/sign-in#"));
  assert.ok(await guest.evaluate(ref => !JSON.stringify([localStorage, sessionStorage, history.state]).includes(ref),
    invitation.ref));
  if (!resumeTab) await guest.close();
  const auth = await newOwner(resumeTab ? guest.context() : undefined);
  const grant = await connectRequester(client, auth, invitation.resource);
  const maya = resumeTab ? guest : auth;
  if (resumeTab) {
    // The host ended its turn before consent. No MCP preview or extra navigation.
    await guest.bringToFront();
  } else {
    await maya.goto(await preview(client, invitation, grant));
  }
  const send = button(maya, "Send friend request");
  await send.waitFor();
  assert.ok(maya.url() === invitation.link);
  const panel = maya.locator("#network-invite");
  const people = await panel.innerText();
  assert.ok(people.includes("@river") && people.includes("@maya"));
  await contacts(river, 0, 0, 0);
  await contacts(maya, 0, 0, 0);
  await unchangedGrant(maya, grant);
  assert.deepEqual([sends, accepts], [0, 0]);

  await send.click();
  await button(maya, "Cancel request").waitFor();
  if (!resumeTab) {
    // Retry both the older code-only handoff and the original invitation.
    await preview(client, invitation, grant, true);
    await maya.goto(await preview(client, invitation, grant));
    await maya.reload();
    await button(maya, "Cancel request").waitFor();
  }
  await contacts(river, 0, 1, 0);
  await contacts(maya, 0, 0, 1);
  await unchangedGrant(maya, grant);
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
  await maya.goto(invitation.privateLink);
  await maya.getByText("View friend", { exact: true }).waitFor();
  assert.ok(maya.url() === invitation.link);
  await unchangedGrant(maya, grant);
  assert.deepEqual([sends, accepts, errors], [1, 1, 0]);
}

export async function confirmFromMessage(t, origin, { resumeTab = false } = {}) {
  try {
    await onboard(t, origin, resumeTab);
  } catch (error) {
    // Playwright call logs can include OAuth URLs, request headers or input values.
    if (error instanceof assert.AssertionError) throw error;
    const frame = error.stack?.split("\n").find(line => line.trim().startsWith("at ") &&
      line.includes("invite-onboarding.mjs:"));
    throw new Error(error.name + " during invite onboarding " + (frame?.trim() || ""));
  }
}
