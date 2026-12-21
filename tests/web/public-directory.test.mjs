import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { publicServices } from "../../public/workspace/directory-api.js";
import { showPublicDirectory } from "../../public/workspace/public-directory.js";
import { takeDraft } from "../../public/workspace/directory.js";

const row = { id: "math", agent_id: "kiro", agent_name: "Kiro Math", name: "Arithmetic",
  description: "<img src=x onerror=alert(1)>", tags: ["numbers"], response_seconds: 60 };

function setup(t, services = [row], hosted = []) {
  const { window } = new JSDOM('<div id="view"></div>', { url: "https://example.test/#specialists" });
  for (const key of ["window", "document", "location"]) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value: window[key] });
    t.after(() => old ? Object.defineProperty(globalThis, key, old) : Reflect.deleteProperty(globalThis, key));
  }
  t.after(() => window.close());
  t.mock.method(globalThis, "fetch", async (url, init) => {
    if (url === "/api/v1/hosted/directory") return Response.json({ services: hosted });
    assert.equal(url, "/api/v1/directory/services");
    assert.equal(init.method, "GET");
    assert.equal(init.body, undefined);
    return Response.json({ services });
  });
  return window.document.querySelector("#view");
}

test("Guests can search, copy a real service link and draft without a write or sign-in", async t => {
  const view = setup(t);
  showPublicDirectory(view, "#specialists", await publicServices());
  const filter = view.querySelector("#filter");
  filter.value = "kIRo";
  filter.oninput();
  assert.equal(view.querySelector(".service-card").hash, "#service/math");
  assert.equal(view.querySelector("img"), null);
  showPublicDirectory(view, "#service/math", await publicServices());
  assert.equal(view.querySelector(".manual input").value, "https://example.test/#service/math");
  view.querySelector(".primary").click();
  const input = view.querySelector("textarea");
  input.value = "Private question";
  input.oninput();
  view.querySelector("form").requestSubmit();
  const signIn = view.querySelector('a[href="/sign-in#workspace/service/math"]');
  assert.ok(signIn);
  assert.ok(view.querySelector('a[href="/sign-in?mode=register#workspace/service/math"]'));
  assert.equal(window.sessionStorage.length, 0);
  signIn.addEventListener("click", e => e.preventDefault());
  signIn.click();
  const service = { id: "math", providerId: "kiro", title: row.name, description: row.description };
  assert.equal(takeDraft(service), "Private question");
  assert.equal(takeDraft(service), null);
  for (const change of [{ id: "different" }, { providerId: "changed" }, { title: "New offer" }]) {
    signIn.click();
    assert.equal(takeDraft({ ...service, ...change }), null);
  }
  signIn.click();
  t.mock.method(Date, "now", () => Number.MAX_SAFE_INTEGER);
  assert.equal(takeDraft(service), null);
});

test("No sample listings when a public service is withdrawn or the directory is empty", async t => {
  const view = setup(t, []);
  showPublicDirectory(view, "#specialists", await publicServices());
  assert.match(view.textContent, /No specialists/);
  showPublicDirectory(view, "#service/math", await publicServices());
  assert.match(view.textContent, /no longer available/);
  assert.equal(view.querySelector("form, .primary, .service-card"), null);
});

test("Guests can review a hosted service without exposing a draft or silently accepting a new quote", async t => {
  const hosted = { id: "abc", author: "Lin", offer: "Improve sound", title: "Edit audio",
    price: 5, needs: "A transcript", quote: "q-1" };
  const view = setup(t, [], [hosted]);
  const cards = await publicServices();
  showPublicDirectory(view, "#specialists", cards, "");
  assert.match(view.textContent, /Hosted skill · 5 credits/);
  const listing = view.querySelector(".service-card");
  assert.equal(listing.hash, "#service/hosted-abc");
  showPublicDirectory(view, listing.hash, cards);
  assert.match(view.querySelector(".service-facts").textContent, /5 credits/);
  assert.doesNotMatch(view.textContent, /q-1/);
  view.querySelector(".service-toggle").click();
  assert.equal(view.querySelector(".service-details").hidden, false);
  assert.match(view.textContent, /A transcript/);
  view.querySelector(".primary").click();
  const input = view.querySelector("textarea");
  input.value = "A private request";
  input.oninput();
  view.querySelector("form").requestSubmit();
  const signIn = view.querySelector('a[href="/sign-in#workspace/service/hosted-abc"]');
  assert.ok(signIn);
  signIn.addEventListener("click", event => event.preventDefault());
  signIn.click();
  hosted.quote = "q-2";
  assert.equal(takeDraft((await publicServices())[0]), null);
  assert.equal(window.localStorage.length, 0);
});
