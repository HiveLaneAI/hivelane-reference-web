import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { JSDOM } from "jsdom";
import { createAdmin } from "../../public/admin.js";

const html = readFileSync(new URL("../../public/index.html", import.meta.url), "utf8");
const member = { account_id: "id-2", username: "partner", display_name: "<partner>",
  agents: 1, role: "member", role_version: 0, can_change_role: true };

function setup(t, api) {
  const { window } = new JSDOM(html);
  const { document } = window;
  Object.assign(globalThis, { document, window });
  t.after(() => { window.close(); delete globalThis.document; delete globalThis.window; });
  const $ = id => document.getElementById(id);
  const node = (tag, text = "") => Object.assign(document.createElement(tag), { textContent: text });
  const button = (text, onclick) => Object.assign(node("button", text), { onclick });
  const admin = createAdmin({ $, api, node, button, run: action => action(), form() {}, notice() {} });
  return { admin, $, window, buttons: () => [...$("pilot-accounts").querySelectorAll("button")] };
}

test("Only eligible accounts have actions. Confirm the exact user, version and operator before changing a role", async t => {
  const changes = [];
  let target = member;
  const { admin, $, buttons, window } = setup(t, async (path, method, body) => {
    if (path === "/admin/accounts?offset=0") return {
      operator_id: "id-1", next_offset: null, accounts: [
        { ...member, username: "me", account_id: "id-1", role: "administrator", can_change_role: false },
        { ...member, username: "owner", account_id: "id-3", configured_admin: true, role: "administrator", can_change_role: false },
        { ...member, username: "new", account_id: "id-4", must_change_password: true, can_change_role: false },
        target,
      ],
    };
    if (path === "/admin/role-changes?offset=0") return { changes, next_offset: null };
    assert.equal(path, "/admin/accounts/id-2/role");
    assert.equal(method, "PUT");
    assert.deepEqual(body, { username: "partner", operator_id: "id-1", role_version: changes.length,
      role: changes.length ? "member" : "administrator" });
    changes.unshift({ ...body, changed_at: 100, operator_username: "me" });
    return target = { ...member, role: body.role, role_version: changes.length };
  });
  await admin.open("accounts");
  assert.deepEqual(buttons().map(b => b.textContent), ["Grant admin"]);
  assert.equal($("pilot-accounts").querySelector("partner"), null);
  window.confirm = () => false;
  await buttons()[0].onclick();
  assert.equal(changes.length, 0);
  window.confirm = message => { assert.match(message, /@partner/); return true; };
  await buttons()[0].onclick();
  assert.deepEqual(buttons().map(b => b.textContent), ["Remove admin"]);
  assert.match($("role-history").textContent, /@me.*@partner/);
  await buttons()[0].onclick();
  assert.equal(changes.length, 2);
  assert.equal(buttons()[0].textContent, "Grant admin");
  admin.clear();
  assert.equal($("role-history").textContent, "");
  assert.equal($("pilot-accounts").textContent, "");
});

test("A conflict refreshes roles without retrying the write. A stale list cannot reappear after logout", async t => {
  let writes = 0, hold, resume;
  const { admin, $, buttons, window } = setup(t, async (path, method) => {
    if (method === "PUT") { writes++; throw Object.assign(new Error("Changed"), { status: 409 }); }
    if (path.startsWith("/admin/role-changes")) return { changes: [], next_offset: null };
    if (hold) await new Promise(resolve => { resume = resolve; });
    return { operator_id: "id-1", next_offset: null, accounts: [{ ...member, can_change_role: !writes }] };
  });
  await admin.open("accounts");
  window.confirm = () => true;
  await buttons()[0].onclick();
  assert.equal(writes, 1);
  assert.equal(buttons().length, 0);
  assert.match($("role-status").textContent, /changed/i);
  hold = true;
  const opening = admin.open("accounts");
  admin.clear();
  resume();
  await opening;
  assert.equal($("pilot-accounts").textContent, "");
  assert.equal($("role-history").textContent, "");
});

test("A grant refreshes changes by another administrator without dropping loaded pages", async t => {
  let granted = false;
  const { admin, $, buttons, window } = setup(t, async (path, method) => {
    if (method === "PUT") { granted = true; return { role: "administrator", role_version: 2 }; }
    if (path.startsWith("/admin/role-changes")) return { changes: [], next_offset: null };
    const first = path.endsWith("=0");
    const peer = { ...member, username: "helper", account_id: "id-3",
      role: granted ? "member" : "administrator", role_version: 1 };
    const second = granted ? { ...member, role: "administrator", role_version: 2 } : member;
    return { operator_id: "id-1", next_offset: first ? 50 : null, accounts: [first ? peer : second] };
  });
  await admin.open("accounts");
  await $("more-accounts").onclick();
  assert.deepEqual(buttons().map(b => b.textContent), ["Remove admin", "Grant admin"]);
  window.confirm = () => true;
  await buttons()[1].onclick();
  assert.deepEqual(buttons().map(b => b.textContent), ["Grant admin", "Remove admin"]);
  assert.equal($("more-accounts").hidden, true);
});
