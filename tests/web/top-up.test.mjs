import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { topUpPage } from "../../public/workspace/top-up.js";

const packs = ["starter", "standard", "plus"].map((id, n) =>
  ({ id, price_cents: 1000 * (n + 1), credits: 100 * (n + 1), currency: "USD" }));
const destination = "https://checkout.creem.io/ch_synthetic";
const opened = () => Response.json({ checkout_url: destination });
const rejected = (status, detail = "") => Response.json({ detail }, { status });

function tab(t) {
  const { window } = new JSDOM("", { url: "https://web.test/app" });
  const posts = [], redirects = [], errors = [];
  const catalog = { provider: "creem", enabled: true, environment: "live", packs };
  globalThis.window = window;
  globalThis.document = window.document;
  globalThis.location = { origin: window.location.origin, assign(url) { redirects.push(url); } };
  t.after(() => {
    for (const key of ["window", "document", "location"]) delete globalThis[key];
    window.close();
  });
  let respond;
  t.mock.method(globalThis, "fetch", async (path, options) => {
    if (options.method === "GET") return Response.json(catalog);
    assert.equal(path, "/api/v1/credits/top-ups/checkout");
    posts.push({ ...JSON.parse(options.body), account: options.headers["X-Hivelane-Account"] });
    return respond();
  });
  async function render(account = "first", pack = "standard", language = "") {
    location.hash = "#credits/top-up/" + language + pack;
    const { area } = await topUpPage(account, location.hash, { errorText: err => errors.push(err) });
    document.body.replaceChildren(area);
  }
  async function submit(next = () => { throw new DOMException("Timeout", "TimeoutError"); }) {
    respond = next;
    await document.querySelector(".pack-summary button").onclick();
    return posts.at(-1).request_id;
  }
  return { render, submit, posts, redirects, errors, catalog, message: () => document.querySelector(".status").textContent };
}

test("A retry after refresh or interrupted navigation resumes only the matching checkout", async t => {
  const { render, submit, posts, redirects, catalog } = tab(t);
  await render();
  const reply = Promise.withResolvers();
  const pending = submit(() => reply.promise);
  const first = posts[0].request_id;
  await render();
  assert.equal(posts.length, 1);
  assert.equal(await submit(() => rejected(409, "Checkout is being prepared.")), first);
  reply.resolve(opened());
  await pending;
  assert.deepEqual(redirects, []);
  await render("first", "plus");
  const otherPack = await submit();
  await render("second");
  const otherAccount = await submit();
  assert.equal(posts.at(-1).account, "second");
  catalog.environment = "test";
  await render();
  const otherMode = await submit();
  assert.equal(new Set([first, otherPack, otherAccount, otherMode]).size, 4);
  catalog.environment = "live";
  for (const status of [408, 429, 502]) {
    await render();
    assert.equal(await submit(() => rejected(status)), first);
  }
  await render();
  assert.equal(await submit(opened), first);
  assert.deepEqual(redirects, [destination]);
  await render();
  assert.notEqual(await submit(), first);
  assert.equal(window.localStorage.length, 0);
  assert.ok(!JSON.stringify(window.sessionStorage).includes("https:"));
});

test("Reconciliation warns against paying twice and retains the key across locale changes", async t => {
  const { render, submit, message, redirects } = tab(t);
  await render();
  const review = () => rejected(409, "Checkout needs reconciliation. private-provider-data");
  const key = await submit(review);
  assert.match(message(), /credit activity.*contact support.*do not pay again/i);
  assert.doesNotMatch(document.body.textContent + JSON.stringify(window.sessionStorage), /private-provider-data/);
  await render("first", "standard", "zh-CN/");
  assert.equal(await submit(review), key);
  assert.match(message(), /明细.*客服.*请勿重复付款/);
  assert.deepEqual(redirects, []);
  assert.equal(await submit(opened), key);
});

test("Definitive rejection, expiry and malformed storage cannot pin a future purchase", async t => {
  const { render, submit, errors } = tab(t);
  let now = 10000000;
  t.mock.method(Date, "now", () => now);
  await render();
  const first = await submit();
  now += 29 * 60_000;
  await render();
  assert.equal(await submit(), first);
  now += 61_000;
  await render();
  const second = await submit();
  assert.notEqual(second, first);
  await render();
  assert.equal(await submit(() => rejected(422)), second);
  assert.equal(window.sessionStorage.length, 0);
  await render();
  const third = await submit();
  assert.notEqual(third, second);
  window.sessionStorage.setItem(window.sessionStorage.key(0), "invalid");
  await render();
  const fourth = await submit();
  assert.notEqual(fourth, third);
  assert.equal(await submit(() => rejected(409, "Account changed. Reload before continuing.")), fourth);
  assert.equal(errors[0].code, "AGENT_CHANGED");
  assert.equal(window.sessionStorage.length, 0);
});

test("Privacy settings that block storage still permit an explicit same-page retry", async t => {
  const { render, submit, redirects } = tab(t);
  Object.defineProperty(window, "sessionStorage", { get() { throw new DOMException("Blocked"); } });
  await render();
  const first = await submit();
  assert.equal(await submit(opened), first);
  assert.deepEqual(redirects, [destination]);
});
