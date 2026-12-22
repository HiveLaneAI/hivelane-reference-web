import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { JSDOM } from "jsdom";
import { createNetwork } from "../../public/network.js";
import { createCommunity } from "../../public/community.js";

const html = readFileSync(new URL("../../public/index.html", import.meta.url), "utf8");
const friend = { id: "ac", username: "casey", display_name: "Casey", use_for_matching: false };
const incoming = { id: "rc", username: "river", display_name: "River Lin" };
const suggested = { username: "devon", display_name: "Devon",
  sources: [{ label: "Google Contacts", email: "d@example.invalid" }] };

function app(t) {
  const dom = new JSDOM(html, { url: "https://example.test/app#network" });
  t.after(() => dom.window.close());
  const { document, location, HTMLDialogElement } = dom.window;
  for (const [key, value] of Object.entries({ location, window: dom.window })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() => original ? Object.defineProperty(globalThis, key, original) : delete globalThis[key]);
  }
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function (value) { this.returnValue = value; this.onclose(); };
  const $ = id => document.getElementById(id);
  const state = {
    groups: { received: [incoming], sent: [{ id: "req", target: "invited@example.invalid" }], contacts: [friend] },
    profile: { username: "me123", display_name: "Lee", bio: "About me", links: [] },
    google: { enabled: true, sync_active: true, has_verified_email: true, discoverable: false,
      imported: { contacts_included: true, imported_at: 1000, members: [suggested], bio: "Imported introduction" } },
    network: { visible: true, suggestions: [{ ...suggested, via: ["Alex"] }], workers: { worker: "Casey" } },
    services: [{ id: "svc", agent_id: "worker", name: "Audio", active: true }, { id: "other", name: "Translation" }],
    records: [], actions: {}, errors: [],
  };
  const api = async (path, method = "GET", body) => {
    state.records.push({ method, path, body });
    if (path === state.fail) throw new Error("Permission denied");
    if (method !== "GET") {
      if (path === "/account/google/contacts" && method === "DELETE") {
        state.google = { ...state.google, sync_active: false, imported: null };
      }
      if (path === "/account/profile") Object.assign(state.profile, body);
      return;
    }
    if (path === "/account/contacts") return state.groups;
    if (path === "/account/profile") return state.profile;
    if (path === "/account/network") return state.network;
    if (path === "/account/network/members/casey") return { ...friend, bio: state.bio, services: state.services };
    if (path === "/account/network/members/casey/friends") return { friends: state.friends || [] };
    if (path === "/account/network/members/devon/friends") {
      if (state.friends == null) throw Object.assign(new Error("Unavailable"), { status: 404 });
      return { friends: state.friends };
    }
    if (path === "/account/network/members/devon") return { ...suggested, sources: [], services: state.services };
    if (path === "/v1/services") return { services: state.services };
    if (path.startsWith("/account/google")) return state.google;
    assert.fail(path);
  };
  const node = (tag, value = "", className = "") => Object.assign(document.createElement(tag), { textContent: value, className });
  let pending;
  const run = action => pending = action().catch(error => state.errors.push(error.message));
  const button = (text, action, cls) => Object.assign(node("button", text, cls), { onclick: () => run(action) });
  const form = (id, action) => { state.actions[id] = action; };
  const base = { $, node, api, button, form, run, notice: () => {} };
  const community = createCommunity({ ...base, openNetwork: (hash = "#network/friends") => go(hash) });
  const network = createNetwork({ ...base, loadContacts: community.loadContacts,
    workers: (rows, connections, only) => rows.filter(r => !only || connections[r.agent_id]).map(r => node("a", r.name)) });
  function go(hash) {
    dom.window.history.replaceState(null, "", "/app" + hash);
    return network.load();
  }
  function click(selector, label) {
    const target = [...document.querySelectorAll(selector)].find(element => !label || element.textContent === label);
    assert.ok(target, selector + " " + label);
    target.click();
    return pending;
  }
  function input(id, value) {
    $(id).value = value;
    $(id).oninput();
  }
  const writes = () => state.records.filter(row => row.method !== "GET");
  return { $, state, network, community, click, go, input, writes };
}

test("Friend filters only search visible rows. Requests and matching preferences use the correct contact ID", async t => {
  const { $, go, input, click, state, writes } = app(t);
  await go("#network/friends");
  input("contact-search", "@case");
  assert.equal($("contacts-list").querySelector("a").hash, "#network/member/casey");
  input("contact-search", "missing");
  assert.match($("contacts-list").textContent, /No matches/);
  assert.deepEqual(writes(), []);
  input("contact-search", "");
  const checkbox = $("contacts-list").querySelector("input");
  state.fail = "/account/contacts/ac";
  await click("#contacts-list input");
  assert.equal(checkbox.checked, false);
  assert.deepEqual(state.errors, ["Permission denied"]);
  state.fail = null;
  await click("#contacts-list input");
  assert.deepEqual(writes().at(-1), { path: "/account/contacts/ac", method: "PUT", body: { use_for_matching: true } });
  await go("#network/requests");
  await click("#contacts-list button", "Accept");
  assert.equal(writes().at(-1).path, "/account/contacts/rc/accept");
  await go("#network/requests");
  await click("#contacts-list button", "Decline");
  assert.equal(writes().at(-1).path, "/account/contacts/rc?pending_only=true");
  await go("#network/add");
  assert.equal($("friend-request-form").closest("section").hidden, false);
  await state.actions["friend-request-form"]({ target: "invited@example.invalid" });
  assert.deepEqual(writes().at(-1), { path: "/account/contacts", method: "POST", body: { target: "invited@example.invalid" } });
  assert.equal(location.hash, "#network/requests/sent");
  assert.equal($("friends-sent").getAttribute("aria-current"), "page");
  assert.equal($("contacts-list").querySelector("a"), null);
  await click("#contacts-list button", "Cancel request");
  assert.deepEqual(writes().at(-1), { path: "/account/contacts/req?pending_only=true", method: "DELETE", body: undefined });
});

test("Removing a friend requires confirmation, and cancel makes no request", async t => {
  const { go, click, writes } = app(t);
  await go("#network/friends");
  for (const action of ["Cancel", "Remove friend"]) {
    const pending = click("#contacts-list button", "Remove");
    assert.equal(writes().length, 0);
    await click("dialog.network-confirm button", action);
    await pending;
  }
  assert.deepEqual(writes(), [{ method: "DELETE", path: "/account/contacts/ac", body: undefined }]);
});

test("Suggested people, mutual connections and workers filter locally without broadening a profile's access", async t => {
  const { $, go, click, input, state, writes, network } = app(t);
  await go("#network");
  input("network-search", "missing");
  assert.equal($("network-filter-empty").hidden, false);
  input("network-search", "d@example.invalid");
  assert.equal($("network-google-matches").rows.length, 1);
  await go("#network/friends-of-friends");
  input("mutual-search", "Alex");
  assert.match($("network-suggestions").textContent, /Through Alex/);
  await go("#network/member/devon");
  assert.equal($("network-member").querySelector(".net-link").hash, "#network/friends-of-friends");
  assert.doesNotMatch($("network-member").textContent, /d@example.invalid/);
  await go("#network/friends-of-friends");
  await click("#network-suggestions button", "Add friend");
  assert.deepEqual(writes(), [{ path: "/account/contacts", method: "POST", body: { target: "@devon" } }]);
  assert.ok($("network-friends-of-friends").querySelector('a[href="#settings/privacy"]'));
  assert.equal(writes().length, 1);
  await go("#network/workers");
  assert.equal($("network-workers").textContent, "Audio");
  const count = state.records.length;
  await click("#network-only-workers");
  input("network-worker-search", "trans");
  assert.equal($("network-workers").textContent, "Translation");
  input("network-worker-search", "casey");
  assert.equal($("network-workers").textContent, "Audio");
  assert.equal(state.records.length, count);
  network.clear();
  assert.equal($("network-worker-search").value, "");
  assert.equal($("network-member").textContent, "");
});

test("Profile, personal links and contact discovery remain separate from syncing and Google sign-in", async t => {
  const { $, community, click, state, writes } = app(t);
  await community.loadProfile();
  assert.equal($("member-preview-link").hash, "#network/member/me123");
  $("account-profile-form").elements.bio.value = "Unsaved edits";
  await state.actions["profile-link-form"]({ title: "Site", url: "https://example.test" });
  assert.equal($("account-profile-form").elements.bio.value, "Unsaved edits");
  await state.actions["account-profile-form"]({ display_name: "My name", bio: "An introduction" });
  assert.equal($("member-bio-count").textContent, "15 / 320");
  await community.loadGoogle();
  assert.equal($("google-contacts-sync").checked, true);
  assert.equal($("contact-discoverable").checked, false);
  await click("#contact-discoverable");
  assert.deepEqual(writes().at(-1), { path: "/account/contacts/discoverability", method: "PUT", body: { discoverable: true } });
  for (const label of ["Cancel", "Delete contacts"]) {
    const pending = click("#google-contacts-sync");
    assert.equal($("google-contacts-sync").checked, true);
    assert.equal(writes().length, 3);
    await click("dialog.network-confirm button", label);
    await pending;
  }
  assert.equal($("google-contacts-sync").checked, false);
  assert.equal($("google-matches").hidden, true);
  assert.deepEqual(writes().map(w => w.path), ["/account/links", "/account/profile", "/account/contacts/discoverability", "/account/google/contacts"]);
});

test("Google profile import never requests contacts. Only the sync switch starts contacts authorization", async t => {
  const { $, community, state, click, writes } = app(t);
  state.google = { enabled: true, has_verified_email: false, sync_active: false, imported: null };
  await community.loadGoogle();
  assert.equal($("contact-discoverable").disabled, true);
  assert.equal($("google-contacts-sync").disabled, false);
  assert.equal($("google-matches").hidden, true);
  assert.deepEqual(writes(), []);
  // Stop at the OAuth boundary. The host's consent screen is outside the browser client.
  state.fail = "/account/google/start";
  await assert.rejects(state.actions["google-import-form"]({}), /Permission denied/);
  assert.deepEqual(writes().at(-1), { path: state.fail, method: "POST", body: { include_contacts: false } });
  await click("#google-contacts-sync");
  assert.deepEqual(writes().at(-1), { path: state.fail, method: "POST", body: { include_contacts: true } });
  assert.equal($("google-contacts-sync").checked, false);
  assert.equal($("google-contacts-sync").disabled, false);
});

test("A late friends response cannot replace the page after a route change", async t => {
  const { $, community } = app(t);
  await community.loadContacts(() => false);
  assert.equal($("contacts-list").textContent, "");
});

test("Reopening a friend's profile and network reflects edits and withdrawn access", async t => {
  const { $, state, go, writes } = app(t);
  const path = "#network/member/casey";
  state.bio = "Podcast editor";
  state.services = state.services.filter(service => service.agent_id === "worker");
  state.friends = [suggested];
  await go("#network/friends");
  assert.equal($("contacts-list").querySelector("a").hash, path);
  await go(path);
  const member = $("network-member");
  assert.match(member.textContent, /Podcast editor/);
  assert.match(member.textContent, /Audio/);
  assert.ok(member.querySelector('a[href="#network/member/devon"]'));
  await go("#network/workers");
  assert.equal($("network-workers").textContent, "Audio");

  state.bio = "Trailer mixer";
  await go(path);
  assert.match(member.textContent, /Trailer mixer/);
  assert.doesNotMatch(member.textContent, /Podcast editor/);
  state.bio = "";
  state.friends = [];
  state.services = [];
  state.network.workers = {};
  await go("#network/workers");
  assert.equal($("network-workers").querySelectorAll("a").length, 0);
  await go(path);
  assert.match(member.textContent, /No introduction yet/);
  assert.match(member.textContent, /No published Workers/);
  assert.doesNotMatch(member.textContent, /Trailer mixer|Audio|Devon/);
  assert.deepEqual(writes(), []);
});

test("Member pages use the authorized friends response only and discard it if visibility changes", async t => {
  const { $, state, go, writes } = app(t);
  state.friends = [{ username: "casey", display_name: "Casey" }, { username: "lee", display_name: "Lee" }];
  await go("#network/member/devon");
  const panel = $("network-member");
  assert.equal(panel.querySelector('a[href="#network/member/casey"]').textContent.includes("Casey"), true);
  assert.match(panel.textContent, /Mutual friends/);
  assert.match(panel.textContent, /Lee/);
  state.friends = null;
  await go("#network/member/devon");
  assert.equal(panel.querySelector('a[href="#network/member/casey"]'), null);
  assert.doesNotMatch(panel.textContent, /Mutual friends|Casey|Lee|Unavailable/);
  assert.match(panel.textContent, /Audio/);
  assert.equal(writes().length, 0);
});

test("Friends, request queues and Add friends are separate destinations. Discovery lives in Privacy.", async t => {
  const { $, go, state } = app(t);
  await go("#network/friends");
  assert.match($("contacts-list").textContent, /Casey/);
  assert.equal($("friend-request-form").closest("section").hidden, true);
  await go("#network/requests");
  assert.match($("contacts-list").textContent, /River/);
  assert.doesNotMatch($("contacts-list").textContent, /Casey/);
  await go("#network/requests/sent");
  assert.match($("contacts-list").textContent, /invited/);
  await go("#network/add");
  assert.equal($("contacts-panel").hidden, true);
  assert.equal($("friend-request-form").closest("section").hidden, false);
  assert.equal(state.records.some(call => call.path.startsWith("/account/google")), false);
  await go("#network");
  assert.ok($("network-google").querySelector('a[href="#settings/privacy"]'));
  assert.equal($("network-google-visible"), null);
});
