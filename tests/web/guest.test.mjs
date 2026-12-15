import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { runInContext } from "node:vm";
import test from "node:test";
import { JSDOM } from "jsdom";

const assets = new URL("../../public/", import.meta.url);
const source = name => readFileSync(new URL(name, assets), "utf8");

test("the guest UI identifies sample work and links to real sign-in and settings", () => {
  const doc = new JSDOM(source("landing.html")).window.document;
  const guest = doc.querySelector("#guest-workspace").content;
  assert.match(guest.querySelector(".welcome").textContent, /sample specialist/);
  assert.match(guest.querySelector(".meter").textContent, /No real charges/);
  assert.ok(guest.querySelector('a[href="/sign-in#workspace"]'));
  assert.ok(guest.querySelector('a[href="/sign-in?mode=register#workspace"]'));
  for (const page of ["settings/connection", "settings/worker"]) {
    assert.ok(guest.querySelector('.shortcuts a[href="/sign-in?mode=register#' + page + '"]'));
  }
  assert.deepEqual([...guest.querySelectorAll("[data-idea]")].map(b => b.dataset.idea),
    ["time", "design", "audio"]);
  assert.ok(guest.querySelector('a[href="/privacy"]'));
  assert.ok(!guest.querySelector("input[type=password],input[type=file]"));
  for (const name of readdirSync(new URL("guest/", assets)).filter(n => n.endsWith(".js"))) {
    assert.doesNotMatch(source("guest/" + name), /Continue with Google|\bfetch\(|XMLHttpRequest|sendBeacon|\/api\/|type="(?:password|file)"/, name);
  }
});

test("questions, edits and reopens cannot spend more than one demo credit per accepted task", () => {
  const app = new JSDOM("", { runScripts: "outside-only" });
  const ctx = app.getInternalVMContext();
  runInContext(`
    const limits = {guest:8}, state = {signed:false,guestUsed:0}, workspace = {};
    const charges = [];
    const recordCredits = n => charges.push(n);
    const waitingForReply = () => false, inPrivate = () => true;
    const save = () => {}, render = () => {};
  `, ctx);
  runInContext(source("guest/billing.js"), ctx);
  const task = { messages: [], quote: { guest:true, amount:1 } };
  const accept = runInContext("acceptDelivery", ctx);
  for (let i = 0; i < 5; i++) {
    task.messages.push({ needsInput: true });
    accept(task);
  }
  assert.equal(runInContext("state.guestUsed", ctx), 0);
  task.messages.push({ delivery: true }, { delivery: true });
  accept(task);
  task.completed = false;
  accept(task);
  assert.equal(runInContext("state.guestUsed", ctx), 1);
  runInContext("state.signed = true; state.credits = 2", ctx);
  const paid = { messages: [{ delivery:true }], quote: { guest:false, amount:1 } };
  accept(paid);
  accept(paid);
  assert.equal(runInContext("charges.join()", ctx), "-1");
  app.window.close();
});

for (const outcome of ["load", "error"]) {
  test("Guest controls stay unavailable until startup finishes: " + outcome, async t => {
    const dom = new JSDOM(source("landing.html"), { url: "https://example.test/#chat" });
    const { window } = dom;
    const { document } = window;
    t.after(() => window.close());
    for (const key of ["window", "document", "location"]) {
      const old = Object.getOwnPropertyDescriptor(globalThis, key);
      Object.defineProperty(globalThis, key, { configurable: true, value: window[key] });
      t.after(() => old ? Object.defineProperty(globalThis, key, old) : Reflect.deleteProperty(globalThis, key));
    }
    t.mock.method(globalThis, "fetch", async () => Response.json({ authenticated: false }));
    const scripts = [];
    const append = document.head.append.bind(document.head);
    document.head.append = tag => {
      append(tag);
      if (tag.tagName === "SCRIPT") scripts.push(tag);
      else if (tag.rel === "stylesheet") tag.onload();
    };
    await import("../../public/workspace/entry.js?" + outcome);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(scripts.length, 1);
    const tasks = document.querySelector('#rail [data-action="tasks"]');
    assert.ok(tasks.closest("[inert]"), "My tasks must not be interactive yet");
    assert.ok(document.querySelector("#entry [role=status]"));
    if (outcome === "load") {
      // Finish every dependency except the final script.
      const paths = document.querySelectorAll('link[rel="preload"][as="script"]');
      assert.ok(paths.length > 1);
      for (let i = 0; i < paths.length - 1; i++) {
        assert.equal(scripts[i].src, paths[i].href);
        scripts[i].onload();
        await Promise.resolve();
        assert.ok(tasks.closest("[inert]"));
      }
    }
    scripts.at(-1).dispatchEvent(new window.Event(outcome));
    await new Promise(resolve => setImmediate(resolve));
    if (outcome === "load") {
      assert.equal(document.querySelector("#entry"), null);
      assert.ok(tasks.isConnected && !tasks.closest("[hidden], [inert]"));
    } else {
      assert.equal(scripts.length, 1, "Do not run scripts after a failed dependency");
      assert.ok(document.querySelector('#entry [role="alert"]'));
      assert.equal(document.querySelector("#rail"), null);
      assert.ok(document.querySelector('#entry a[href="/sign-in"]'));
    }
  });
}

test("the homepage discovers all modules needed for the session check in one round trip", () => {
  const { document } = new JSDOM(source("landing.html")).window;
  const entry = document.querySelector('script[type="module"]').getAttribute("src");
  const origin = "https://example.test";
  const declared = new Set([entry, ...Array.from(document.querySelectorAll('link[rel="modulepreload"]'),
    link => link.getAttribute("href"))]);
  for (const path of declared) {
    const code = source(path.slice("/assets/".length));
    for (const [, specifier] of code.matchAll(/^(?:import|export)\s+(?:[^"'\n]*from\s+)?["']([^"']+)["']/gm)) {
      const dependency = new URL(specifier, origin + path).pathname;
      assert.ok(declared.has(dependency), `Late module request from ${path} to ${dependency}`);
    }
  }
  assert.ok(!declared.has("/assets/network.js"));
  assert.ok(!declared.has("/assets/member-profile.js"));
});
