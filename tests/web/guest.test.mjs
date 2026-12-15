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

function guestApp(t, previous) {
  const dom = new JSDOM(source("landing.html"), {
    url: "https://example.test/#chat", runScripts: "outside-only",
  });
  const { window } = dom;
  t.after(() => window.close());
  const { document } = window;
  if (previous) window.sessionStorage.setItem("hivelane-guest-workspace-v12", JSON.stringify(previous));
  window.matchMedia = () => ({ matches: false, addEventListener() {} });
  window.HTMLElement.prototype.scrollIntoView = () => {};
  window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  window.HTMLDialogElement.prototype.close = function () { this.open = false; };
  document.body.replaceChildren(document.querySelector("#guest-workspace").content.cloneNode(true));
  const context = dom.getInternalVMContext();
  const run = code => runInContext(code, context);
  const scripts = source("workspace/entry.js").match(/const scripts = (\[[^;]+\]);/)[1];
  for (const name of JSON.parse(scripts)) run(source("guest/" + name + ".js"));
  return { run, document };
}

test("Guest is the initial identity on every demo path, with no account switch", t => {
  const { run, document } = guestApp(t);
  const get = selector => document.querySelector(selector);
  assert.equal(get("#account").textContent.trim(), "Guest");
  assert.equal(get("#meter").textContent, "8 of 8 guest tasks left");
  for (const path of ["account", "account/profile", "credits", "connect/both", "work/new",
    "board/new", "network/member/code", "settings/sources", "network/availability",
    "specialists/design/brief", "network/coordinate"]) {
    run("go")(path);
    assert.doesNotMatch(get("#view").textContent, /\bRiver\b|sample account|try as|continue as guest|starter credits|purchase/i);
    assert.equal(get("#modal").open, false);
    assert.equal(get("#account").textContent.trim(), "Guest");
    assert.ok(!get("#view [data-action=login], #view [data-action=authenticate]"));
  }
  assert.equal(get("#coord-request button").textContent, "Ask their agents");
  run("coordinateSubmit")(get("#coord-request"));
  assert.ok(get(".coord-options"));
  assert.equal(run("available()"), 8);
  run("go")("account");
  assert.ok(get('#view a[href="/sign-in#workspace"]'));
  assert.ok(get('#view a[href="/sign-in?mode=register#workspace"]'));
  assert.equal(run("'signed' in state || 'profile' in state"), false);
});

test("An old simulated login cannot change guest identity or balance", t => {
  const { run, document } = guestApp(t, {
    version: 1, signed: true, credits: 99, profile: { name: "River" }, threads: [{ id: "former" }],
  });
  assert.equal(run("available()"), 8);
  assert.equal(run("state.credits"), 0);
  assert.notEqual(run("thread().id"), "former");
  assert.equal(document.querySelector("#account").textContent.trim(), "Guest");
});

test("Anonymous drafts survive the update and a full guest quota only offers real authentication", t => {
  const { run, document } = guestApp(t, {
    version: 1, signed: false, guestUsed: 8, selected: "draft",
    threads: [{ id: "draft", messages: [], draft: "Remember me", topic: null }],
  });
  assert.equal(document.querySelector("#message").value, "Remember me");
  assert.equal(document.querySelector("#meter-action").hidden, false);
  document.querySelector("#meter-action").click();
  assert.ok(document.querySelector("dialog[open]"));
  assert.deepEqual([...document.querySelectorAll("#modal-body a")].map(a => a.getAttribute("href")),
    ["/sign-in#workspace", "/sign-in?mode=register#workspace"]);
  assert.equal(run("available()"), 0);
  assert.equal(document.querySelector("#modal-body button"), null);
});

test("Clarifications, edits and reopens use at most one guest task per accepted delivery", t => {
  const { run } = guestApp(t);
  const task = run("thread()");
  task.quote = run("serviceQuote()");
  const accept = run("acceptDelivery");
  for (let i = 0; i < 5; i++) {
    task.messages.push({ input: "Review the draft", needsInput: true });
    accept(task);
  }
  assert.equal(run("state.guestUsed"), 0);
  task.messages.push({ delivery: true }, { delivery: true });
  accept(task);
  task.completed = false;
  accept(task);
  assert.equal(run("state.guestUsed"), 1);
  run("state.guestUsed = limits.guest");
  const other = { messages: [{ delivery: true }], quote: run("serviceQuote()") };
  accept(other);
  assert.equal(run("available()"), 0);
  assert.equal(other.settled, undefined);
  assert.equal(run("state.ledger.length"), 0);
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
