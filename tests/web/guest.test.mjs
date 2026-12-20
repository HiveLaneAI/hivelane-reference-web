import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { runInContext } from "node:vm";
import test from "node:test";
import { JSDOM } from "jsdom";

const assets = new URL("../../public/", import.meta.url);
const source = name => readFileSync(new URL(name, assets), "utf8");

test("the guest UI identifies sample work and links to real sign-in and settings", () => {
  const doc = new JSDOM(source("landing.html")).window.document;
  const guest = doc;
  assert.match(guest.querySelector(".welcome").textContent, /Sign in when you’re ready to send/);
  assert.match(guest.querySelector(".meter").textContent, /No real charges/);
  assert.ok(guest.querySelector('a[href="/sign-in#workspace"]'));
  assert.ok(guest.querySelector('a[href="/sign-in?mode=register#workspace"]'));
  assert.ok(guest.querySelector('.shortcuts a[href="/sign-in?mode=register#agents/connect"]'));
  assert.match(guest.querySelector('#rail').textContent, /Dashboard/);
  assert.ok(guest.querySelector('#rail a[href="/sign-in#skills"]'));
  assert.ok(guest.querySelector('#rail a[href="/sign-in#credits"]'));
  assert.ok(guest.querySelector('.shortcuts a[href="/sign-in#skills/new"]'));
  assert.equal(guest.querySelector('.private-skill a[href="#host"]'), null);
  assert.equal(guest.querySelectorAll('.shortcuts a[href*="#settings/"]').length, 0);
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
  const context = dom.getInternalVMContext();
  const run = code => runInContext(code, context);
  const scripts = source("workspace/entry.js").match(/const scripts = (\[[^;]+\]);/)[1];
  run(source("guest/shell.js"));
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
  test("Home is interactive before demo modules or the bee load: " + outcome, async t => {
    const dom = new JSDOM(source("landing.html"), { url: "https://example.test/?demo=sample", runScripts: "outside-only" });
    const { window } = dom;
    const { document } = window;
    t.after(() => window.close());
    for (const key of ["window", "document", "location"]) {
      const old = Object.getOwnPropertyDescriptor(globalThis, key);
      Object.defineProperty(globalThis, key, { configurable: true, value: window[key] });
      t.after(() => old ? Object.defineProperty(globalThis, key, old) : Reflect.deleteProperty(globalThis, key));
    }
    window.matchMedia = () => ({ matches: false, addEventListener() {} });
    runInContext(source("guest/shell.js"), dom.getInternalVMContext());
    const session = Promise.withResolvers();
    const fetch = t.mock.method(globalThis, "fetch", async url => {
      assert.equal(url, "/api/auth/session");
      return session.promise;
    });
    let observed;
    window.IntersectionObserver = class {
      observe(target) { observed = target; }
    };
    const scripts = [];
    const append = document.head.append.bind(document.head);
    document.head.append = tag => {
      append(tag);
      if (tag.tagName === "SCRIPT") scripts.push(tag);
      else if (tag.rel === "stylesheet") tag.onload();
    };
    const next = () => new Promise(resolve => setImmediate(resolve));
    await import("../../public/workspace/entry.js?" + outcome);
    assert.equal(fetch.mock.callCount(), 1);
    const input = document.querySelector("#message");
    assert.equal(input.closest("[inert],[hidden]"), null);
    input.value = "A task typed on a slow network";
    input.dispatchEvent(new window.Event("input"));
    assert.equal(document.querySelector("#send").disabled, false);
    session.resolve(Response.json({ authenticated: false }));
    await next();
    assert.equal(scripts.length, 0);
    assert.equal(document.querySelectorAll('link[href*="/guest/"]').length, 1);
    assert.ok(observed && observed === document.querySelector(".flight canvas"));
    document.querySelector("[data-idea=design]").click();
    await next();
    assert.equal(scripts.length, 1);
    const paths = document.querySelectorAll('link[rel="preload"][as="script"]');
    assert.ok(paths.length > 1);
    if (outcome === "load") {
      for (const [i, link] of Array.from(paths).entries()) {
        assert.equal(scripts[i].src, link.href);
        scripts[i].onload();
        await next();
      }
      assert.equal(document.body.inert, false);
      assert.equal(input.value, "A task typed on a slow network");
    } else {
      scripts[0].dispatchEvent(new window.Event("error"));
      await next();
      assert.equal(scripts.length, 1, "Do not load scripts after a failed dependency");
      assert.ok(document.querySelector('#notice a[href="/sign-in"]'));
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

test("A home search loads real listings on demand and never sends the search or starts the demo", async t => {
  const dom = new JSDOM(source("landing.html"), {
    url: "https://example.test/", runScripts: "outside-only",
  });
  const { window } = dom;
  const { document } = window;
  t.after(() => window.close());
  for (const key of ["window", "document", "location"]) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value: window[key] });
    t.after(() => old ? Object.defineProperty(globalThis, key, old) : Reflect.deleteProperty(globalThis, key));
  }
  window.IntersectionObserver = class { observe() {} };
  window.matchMedia = () => ({ matches: false, addEventListener() {} });
  runInContext(source("guest/shell.js"), dom.getInternalVMContext());
  const calls = [];
  let offline = true;
  t.mock.method(globalThis, "fetch", async (url, init) => {
    calls.push(url);
    assert.equal(init.body, undefined);
    if (url === "/api/auth/session") return Response.json({ authenticated: false });
    if (url === "/api/v1/hosted/directory") return Response.json({ services: [] });
    assert.equal(url, "/api/v1/directory/services");
    assert.equal(init.method, "GET");
    if (offline) return new Response("", { status: 503 });
    return Response.json({ services: ["Kiro Math", "Studio"].map((name, i) =>
      ({ id: String(i), name, agent_id: "agent" + i, agent_name: name, description: "", tags: [] })) });
  });
  const append = document.head.append.bind(document.head);
  document.head.append = tag => {
    append(tag);
    if (tag.rel === "stylesheet") tag.onload();
  };
  const waitFor = async selector => {
    for (let i = 0; i < 100 && !document.querySelector(selector); i++) {
      await new Promise(resolve => setTimeout(resolve, 5));
    }
    assert.ok(document.querySelector(selector), selector);
    return document.querySelector(selector);
  };
  await import("../../public/workspace/entry.js?directory");
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(calls, ["/api/auth/session"]);
  document.querySelector("#message").value = "Kiro";
  document.querySelector("#composer").requestSubmit();
  const retry = await waitFor("#directory button");
  assert.equal(retry.textContent, "Try again");
  assert.equal(window.location.hash, "#specialists");
  assert.equal(document.querySelector(".service-card"), null);
  offline = false;
  retry.click();
  const card = await waitFor("#directory .service-card");
  assert.equal(card.hash, "#service/0");
  assert.equal(document.querySelectorAll(".service-card").length, 1);
  card.click();
  await waitFor("#directory .detail");
  assert.deepEqual(calls, ["/api/auth/session", ...Array(3).fill(["/api/v1/directory/services", "/api/v1/hosted/directory"]).flat()]);
  assert.equal(document.querySelector('script[src$="/pages.js"],script[src$="/landing-flight.js"]'), null);
});
