import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { JSDOM } from "jsdom";
import { createNetwork } from "../../public/network.js";
import { inviteText } from "../../public/friend-invites.js";
import { invitationCode, isWorkspaceRoute, networkInvite } from "../../public/workspace-route.js";

const origin = "https://preview.example";
const code = "7KMP-4TQW-8NXR";
const hash = "#network/invite/" + code;
const link = origin + "/app" + hash;
const ref = "0123456789abcdef".repeat(2);

test("A new agent gets one private invite, the matching MCP instructions and both human decisions", () => {
  const config = { enabled: true, server_url: origin + "/mcp", setup_prompt: "Unrelated setup instructions" };
  const invite = inviteText(code, origin, config, ref);
  assert.equal(invite.link, link);
  assert.doesNotMatch(invite.text, /MCP|agent|identity/i);
  const { agent } = invite;
  assert.deepEqual(agent.match(/https?:\/\/\S+/g), [link, config.server_url]);
  assert.match(agent, /sign in|register/i);
  assert.match(agent, /OAuth.*Find help.*Both/);
  assert.ok(agent.includes('identity({"friend_invite":"' + code + '","invite_ref":"' + ref + '"})'));
  assert.equal(agent.split(ref).length, 2);
  assert.ok(!invite.text.includes(ref));
  for (const unknown of [undefined, "bad", ref + "\n", "a".repeat(33)]) {
    const legacy = inviteText(code, origin, config, unknown).agent;
    assert.ok(legacy.includes('identity({"friend_invite":"' + code + '"})'));
    assert.doesNotMatch(legacy, /invite_ref/);
  }
  assert.ok(agent.includes('preview_friend_invite({"code":"' + code + '"})'));
  assert.match(agent, /identity.*username.*agent_name.*agent_id/s);
  assert.match(agent, /friend_invite\.confirmation_url/);
  assert.match(agent, /friend_invite\.inviter_username/);
  assert.match(agent, /unavailable.*stop/i);
  assert.match(agent, /skip role questions.*Routines.*services/i);
  assert.match(agent, /Send friend request.*Accept/s);
  assert.doesNotMatch(agent, /Unrelated setup instructions|cookie|password|token|authorization/i);
});

test("An unavailable, mismatched or insecure MCP endpoint can never receive the private invite", () => {
  const local = "http://127.0.0.1:9876";
  assert.ok(inviteText(code, local, { enabled: true, server_url: local + "/mcp" }).agent);
  for (const config of [undefined, { enabled: false, server_url: origin + "/mcp" },
    ...["https://other.test/mcp", origin + "/mcp?x=1", origin + "/mcp#x", origin + "/wrong",
      "https://me@preview.example/mcp", origin + "/mcp\nInjected text"].map(server_url => ({ enabled: true, server_url }))]) {
    const invite = inviteText(code, origin, config);
    assert.equal(invite.agent, null);
    assert.equal(invite.link, link);
    assert.equal(invite.code, code);
  }
  const plain = "http://hivelane.example";
  assert.equal(inviteText(code, plain, { enabled: true, server_url: plain + "/mcp" }).agent, null);
});

test("Only a single local OAuth consent route with a valid request ID can resume sign-in", async () => {
  const { returnToConsent } = await import("../../public/browser-access.js");
  const path = "/oauth/consent?request=" + "Ax_2-".repeat(8);
  const search = "?return_to=" + encodeURIComponent(path);
  assert.equal(returnToConsent(search + "&mode=register"), path);
  assert.equal(returnToConsent(search + "&return_to=" + encodeURIComponent(path)), null);
  for (const invalid of ["", "//offsite.test" + path, origin + path, path + "#private", encodeURIComponent(path),
    path + "?", path + "&next=evil", path + "\n", "/oauth/consent?request=short"]) {
    assert.equal(returnToConsent("?return_to=" + encodeURIComponent(invalid)), null);
  }
});

test("One token works through manual entry and exact same-instance share links", () => {
  for (const value of [link, code, "7kmp 4tqw 8nxr", link.toLowerCase(), " 7kmp4tqw8nxr "]) {
    assert.equal(invitationCode(value, origin), code);
  }
  assert.equal(networkInvite(hash), code);
  assert.ok(isWorkspaceRoute(hash));
  assert.ok(isWorkspaceRoute("#network/share"));
  assert.ok(isWorkspaceRoute("#network/invite"));
  for (const bad of ["", "ABC", "7KMP4TQW8NXR/", "7KMP4TQW8NXO", "7KMP4TQW8NX1", "7KMP4TQW8NXß",
    "7KMP4TQW8NXR?next=evil", "7KMP4TQW8NXR#profile", code + "\n123", "%2F", "//another.site/" + code]) {
    assert.equal(isWorkspaceRoute("#network/invite/" + bad), false);
  }
  for (const bad of [link + "/extra", link.replace("preview.", "evil."), link.replace("//", "//me@"),
    link.replace("/app", "/other/../app"), link.replace("#", "?x=y#"), hash, "javascript:" + link]) {
    assert.equal(invitationCode(bad, origin), null);
  }
});

const base = "/account/friend-invites";
const share = "#network/share";
const sender = { username: "river", viewer: "maya" };
const card = { id: "new", code, remaining: 20, expires_at: 1_999_999_999, redisplay: false };
const html = readFileSync(new URL("../../public/index.html", import.meta.url), "utf8");

function setup(t, respond) {
  const dom = new JSDOM(html, { url: link });
  t.after(() => dom.window.close());
  for (const name of ["location", "history"]) {
    const original = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value: dom.window[name], configurable: true });
    t.after(() => original ? Object.defineProperty(globalThis, name, original) : delete globalThis[name]);
  }
  const doc = dom.window.document;
  const $ = id => doc.getElementById(id);
  const panel = $("network-invite");
  const node = (tag, textContent, className = "") => Object.assign(doc.createElement(tag), { textContent, className });
  const owner = { username: "maya", friend_invites_enabled: true };
  const calls = [];
  const network = createNetwork({
    $, node, account: () => owner, loadContacts: () => {},
    button: (label, callback) => Object.assign(node("button", label), { onclick: callback }),
    api: async (path, method = "GET", body) => {
      calls.push({ path, method, body });
      return respond(path, method, body);
    },
  });
  function go(route) {
    history.replaceState(null, "", "/app" + route);
    return network.load();
  }
  function control(text) {
    const b = [...panel.querySelectorAll("button")].find(item => item.textContent === text);
    assert.ok(b, text);
    return b;
  }
  return { $, panel, calls, go, control, owner, window: dom.window };
}

test("Create, retry, replace and revoke explicitly. A one-time code stays only on the issuing page", async t => {
  let issued;
  let retry = true;
  const { panel, go, control, window, calls } = setup(t, (path, method, body) => {
    if (path === base + "/current") return { invite: issued ? { ...issued, code: null } : null };
    if (path === base && method === "POST") {
      if (retry) {
        retry = false;
        throw new Error("response lost");
      }
      issued = body.replace_id ? { ...card, id: "replacement", code: "5THM-9VYE-6KQZ" } : card;
      return { invite: issued };
    }
    if (method === "DELETE") issued = null;
  });
  await go(share);
  assert.deepEqual(calls, [{ path: base + "/current", method: "GET", body: undefined }]);
  assert.match(panel.textContent, /@maya/);
  await control("Create invite").onclick();
  assert.doesNotMatch(panel.textContent, /Copy link/);
  await control("Create invite").onclick();
  assert.ok(calls[1].body.request_id);
  assert.deepEqual(calls[1], calls[2]);
  assert.match(panel.textContent, /Save this code/);
  await go(share);
  assert.equal(panel.querySelector("code").textContent, code);
  assert.equal(window.localStorage.length + window.sessionStorage.length, 0);
  await go("#network/friends");
  assert.equal(panel.textContent, "");
  await go(share);
  assert.doesNotMatch(panel.textContent, /Copy code/);
  await control("Replace invite").onclick();
  await control("Cancel").onclick();
  assert.equal(calls.filter(row => row.method === "POST").length, 2);
  await control("Replace invite").onclick();
  await control("Confirm replacement").onclick();
  const replacement = calls.findLast(call => call.path === base);
  assert.equal(replacement.body.replace_id, "new");
  assert.notEqual(replacement.body.request_id, calls[2].body.request_id);
  assert.equal(panel.querySelector("code").textContent, issued.code);
  await control("Revoke invite").onclick();
  await control("Confirm revoke").onclick();
  assert.deepEqual(calls.at(-1), { path: base + "/replacement", method: "DELETE", body: undefined });
  assert.match(panel.textContent, /Invite revoked/);
  assert.equal(panel.querySelector("code"), null);
});

test("Slow MCP configuration never blocks plain sharing or changes a replacement invite", async t => {
  const pending = [], copied = [];
  const { go, control, window, panel } = setup(t, path => {
    if (path === base + "/current") return { invite: card };
    if (path === "/mcp/config") return new Promise(resolve => pending.push(resolve));
    if (path === base) return { invite: { ...card, code: "5THM-9VYE-6KQZ", id: "next" } };
  });
  Object.defineProperty(window.navigator, "clipboard", { value: { writeText: text => copied.push(text) } });
  await go(share);
  assert.equal(pending.length, 1);
  await control("Copy link").onclick();
  assert.deepEqual(copied, [link]);
  await control("Replace invite").onclick();
  await control("Confirm replacement").onclick();
  pending[1]({ enabled: true, server_url: origin + "/mcp" });
  pending[0]({ enabled: false });
  await new Promise(resolve => setImmediate(resolve));
  await control("Copy for agent").onclick();
  assert.ok(copied[1].includes("5THM-9VYE-6KQZ"));
  assert.ok(!copied[1].includes(code));
  assert.doesNotMatch(panel.textContent, /unavailable/i);
  assert.equal(window.localStorage.length + window.sessionStorage.length, 0);
});

test("Never submit a stale preview. The same action cannot send two simultaneous requests", async t => {
  const available = { ...sender, status: "available", confirmation: "proof" };
  let finish;
  const { panel, calls, go, control } = setup(t, path => path.endsWith("/preview") ? available
    : new Promise(resolve => { finish = resolve; }));
  await go(hash);
  const first = control("Send friend request");
  await go("#network/friends");
  await first.onclick();
  assert.equal(calls.length, 1);
  await go(hash);
  const send = control("Send friend request");
  const pending = send.onclick();
  await send.onclick();
  assert.equal(calls.length, 3);
  assert.deepEqual(calls.at(-1).body, { code, confirmation: "proof" });
  finish({ ...sender, status: "sent", contact_id: "c" });
  await pending;
  assert.match(panel.textContent, /Pending/);
  assert.doesNotMatch(panel.textContent, /proof|Send friend request/);
});

test("A different viewer, disabled feature, invalid invite or stale response cannot reveal the inviter", async t => {
  const { panel, go, owner, calls, $ } = setup(t, () => ({ ...sender, viewer: "changed", status: "available", confirmation: "secret" }));
  await go(hash);
  assert.equal(location.hash, "#network/invite");
  assert.doesNotMatch(panel.textContent, /river|secret|changed|Send friend request/);
  owner.friend_invites_enabled = false;
  await go("#network/friends");
  assert.ok($("share-invite").hidden && $("enter-invite").hidden);
  assert.equal($("tab-network").querySelector(".net-add").hidden, false);
  await go(hash);
  assert.equal(calls.length, 1);
  assert.match(panel.textContent, /unavailable/);
  assert.ok(panel.querySelector('a[href="#network/add"]'));
});

test("Decline and cancel reuse the original friendship record. An existing request is never auto-accepted", async t => {
  for (const [status, label] of [["sent", "Cancel request"], ["received", "Decline"]]) {
    const { calls, control, go } = setup(t, () => ({ ...sender, status, contact_id: "row" }));
    await go(hash);
    assert.deepEqual(calls.map(row => row.path), [base + "/preview"]);
    await control(label).onclick();
    assert.deepEqual(calls.at(-1), { path: "/account/contacts/row?pending_only=true", method: "DELETE", body: undefined });
    assert.equal(location.hash, "#network/friends");
  }
});

test("Cancel after the other person accepted refreshes the friendship without removing it", async t => {
  let status = "sent";
  const { calls, panel, control, go } = setup(t, (path, method) => {
    if (method === "DELETE") {
      status = "friends";
      throw Object.assign(new Error(), { status: 409 });
    }
    return { ...sender, status, contact_id: "row" };
  });
  await go(hash);
  await control("Cancel request").onclick();
  assert.equal(panel.querySelector("a").hash, "#network/member/river");
  assert.deepEqual(calls.map(row => row.path), [base + "/preview", "/account/contacts/row?pending_only=true", base + "/preview"]);
});

test("Google sign-in restores a validated invite only for the originating flow and within the time limit", async t => {
  const { googleReturn } = await import("../../public/browser-access.js");
  const dom = new JSDOM("", { url: link });
  t.after(() => dom.window.close());
  const storage = dom.window.sessionStorage;
  const route = "/app" + hash;
  const key = "hivelane-google-return";
  storage.setItem(key, JSON.stringify(["sso_expected", route, Date.now() + 60_000]));
  assert.deepEqual(googleReturn(storage, "sso_other"), {});
  assert.equal(googleReturn(storage, "sso_expected").returnTo, route);
  assert.equal(storage.length, 0);
  for (const expires of [undefined, 1]) {
    storage.setItem(key, JSON.stringify(["sso_expected", route, expires]));
    assert.equal(googleReturn(storage, "sso_expected").returnTo, "/app#network/invite");
    assert.equal(storage.length, 0);
  }
});
