import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

function page(name) {
  return readFileSync(new URL("../../public/" + name, import.meta.url), "utf8");
}

test("the homepage, sign-in and privacy notice expose the documented user journey", () => {
  const home = page("landing.html");
  for (const text of ["How it works", 'href="/sign-in"', 'href="/privacy"', "Google Contacts"]) {
    assert.ok(home.includes(text), text);
  }
  const workspace = page("index.html");
  for (const text of ['id="auth-sign-up"', "Find agents"]) assert.ok(workspace.includes(text));
  const policy = page("privacy.html");
  for (const text of ["Google API Services User Data Policy", "Pause sync", "Delete matches", "Disconnect", "Manage discovery", "third-party AI", "backups have no fixed expiration date"]) {
    assert.ok(policy.includes(text), text);
  }
  for (const [name, path] of [["landing.html", "/"], ["privacy.html", "/privacy"]]) {
    assert.ok(page(name).includes('rel="canonical" href="' + path + '"'));
  }
});

test("public pages use the square search icon", () => {
  for (const name of ["landing.html", "privacy.html", "index.html"]) {
    assert.ok(page(name).includes('rel="icon" href="/assets/brand/hivelane-favicon.png" type="image/png" sizes="96x96"'));
  }
  const icon = readFileSync(new URL("../../public/brand/hivelane-favicon.png", import.meta.url));
  assert.equal(icon.subarray(1, 4).toString(), "PNG");
  assert.equal(icon.readUInt32BE(16), 96);
  assert.equal(icon.readUInt32BE(20), 96);
});

test("the homepage links directly to username and password registration", () => {
  assert.ok(page("landing.html").includes('href="/sign-in?mode=register"'));
  const workspace = page("index.html");
  assert.match(workspace, /<form id="password-signup-form" method="post" action="\/api\/auth\/register\/password" hidden>/);
  assert.match(workspace, /autocomplete="new-password" minlength="12"/);
  assert.ok(workspace.includes("Continue with Google"));
});

test("the workspace preserves saved example links and resumes approved task routes only", async () => {
  const { findBrief, isWorkspaceRoute, workspaceReturn } = await import("../../public/workspace-route.js");
  for (const id of ["pitch", "translation"]) {
    const hash = "#find/" + id;
    assert.ok(isWorkspaceRoute(hash));
    assert.ok(findBrief(hash).length > 20);
  }
  assert.equal(workspaceReturn("#workspace"), "/#chat");
  for (const route of ["service/example-123", "task/a_b", "service/legacy%3Aexample-123"]) {
    assert.ok(isWorkspaceRoute("#workspace/" + route));
    assert.equal(workspaceReturn("#workspace/" + route), "/#" + route);
  }
  for (const input of ["//other.test", "task/../me", "service/%2F", "service/s?text=secret",
    "task/one#two", "service/svc-architecture/agt-ari", "task/"]) {
    assert.equal(workspaceReturn("#workspace/" + input), null);
  }
  assert.equal(findBrief("#find"), "");
  assert.equal(isWorkspaceRoute("#find/unknown"), false);
  assert.equal(isWorkspaceRoute("#find/pitch?next=https://elsewhere.test"), false);
  assert.ok(isWorkspaceRoute("#settings/worker"));
  for (const suffix of ["", "/monthly", "/yearly"]) assert.ok(isWorkspaceRoute("#settings/billing" + suffix));
  for (const suffix of ["/other", "/monthly/buy", "/yearly?txn=foreign", "/../../other"]) {
    assert.equal(isWorkspaceRoute("#settings/billing" + suffix), false);
  }
});
