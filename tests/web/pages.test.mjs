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
  for (const text of ["Google API Services User Data Policy", "Remove imported data", "third-party AI", "backups have no fixed expiration date"]) {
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

test("both example briefs match the draft opened by their links", async () => {
  const { JSDOM } = await import("jsdom");
  const { findBrief, isWorkspaceRoute } = await import("../../public/workspace-route.js");
  const doc = new JSDOM(page("landing.html"), { url: "https://hivelane.test/" }).window.document;
  for (const id of ["pitch", "translation"]) {
    const flow = doc.getElementById(id + "-flow");
    const hash = new URL(flow.querySelector(".outcome a").href).hash;
    assert.ok(isWorkspaceRoute(hash));
    assert.equal(flow.querySelector("li p").textContent, "“" + findBrief(hash) + "”");
  }
  assert.equal(findBrief("#find"), "");
  assert.equal(isWorkspaceRoute("#find/unknown"), false);
  assert.equal(isWorkspaceRoute("#find/pitch?next=https://elsewhere.test"), false);
  assert.ok(isWorkspaceRoute("#settings/worker"));
});
