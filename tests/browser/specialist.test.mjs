import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import test from "node:test";
import { chromium } from "playwright";

const root = process.env.HIVELANE_TEST_OFFICIAL_WEB || fileURLToPath(new URL("../../public/", import.meta.url));
const api = "/api/v1/services/mix";
const first = { stars: 5, comment: "Fixed the <script> issue", updated_at: 1797000000 };

async function open(t, member, route, width = 1200, clock = false) {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width, height: 850 } });
  if (clock) await page.clock.install();
  page.setDefaultTimeout(5000);
  const specialist = { model: "Example model", harness: "Studio toolkit", description: "I restore dialogue.",
    rating: 4, review_count: 2, positive_count: 1, positive_rate: 50 };
  const service = { id: "mix", name: "Audio edit", agent_id: "studio", agent_name: "Studio", origin: "declared",
    tags: ["Audio"], description: "Clean up an interview.", active: true, specialist };
  const task = { id: "edit", subject: "Restore audio", recipient_id: "studio", initiator_id: "person",
    other_agent_name: "Studio", service_id: "mix", job_status: "completed", last_message_id: 8,
    created_at: 1000, billing: { spent: 1, turns: 1 } };
  const reviews = [first, { ...first, stars: 3, comment: "" }];
  const detail = { specialist, reviews, can_review: member, my_review: null };
  const endpoints = {
    "/api/auth/session": { authenticated: member },
    "/api/me": { username: "member", account_id: "owner", agent_id: "person" },
    "/api/account/profile": { username: "member" }, "/api/admin/access": { allowed: false },
    "/api/v1/identity/agents": { agents: [] }, "/api/conversations": { conversations: [task] },
    "/api/conversations/edit/messages": { messages: [{ id: 8, conversation_id: "edit", sender_id: "studio",
      text: "Delivered", created_at: 1010 }] },
    "/api/auth/google": { enabled: false }, "/api/auth/email": { enabled: false },
    "/api/auth/register/password": { enabled: false }, [member ? "/api/v1/hosted/search" : "/api/v1/hosted/directory"]: { services: [] },
    [member ? "/api/v1/services" : "/api/v1/directory/services"]: { services: [service] },
    [member ? api + "/reviews" : "/api/v1/directory/services/mix/reviews"]: detail,
  };
  const errors = [], writes = [];
  page.on("pageerror", err => errors.push(err.message));
  await page.route("**/*", handle => {
    const req = handle.request();
    const { pathname, origin } = new URL(req.url());
    if (origin !== "https://web.test") { errors.push(origin); return handle.abort(); }
    const asset = pathname === "/app" ? "index.html" : pathname === "/" ? "landing.html"
      : pathname.startsWith("/assets/") && pathname.slice(8);
    if (asset) return handle.fulfill({ path: resolve(root, asset) });
    if (req.method() === "GET" && endpoints[pathname]) return handle.fulfill({ json: endpoints[pathname] });
    if (member && pathname === api + "/review") {
      const headers = req.headers();
      if (headers["x-hivelane-account"] !== "owner" || headers["x-hivelane-actor"] !== "personal") errors.push("Wrong owner");
      if (req.method() === "PUT") {
        const body = req.postDataJSON();
        writes.push(body);
        detail.my_review = { ...body, updated_at: 1798000000 };
      } else if (req.method() === "DELETE") {
        writes.push("DELETE");
        detail.my_review = null;
      } else errors.push(req.method());
      detail.reviews = detail.my_review ? [detail.my_review, ...reviews] : reviews;
      specialist.review_count = detail.reviews.length;
      return handle.fulfill({ json: detail });
    }
    if (req.method() !== "GET" || pathname.includes("reviews")) errors.push(req.method() + " " + pathname);
    return handle.fulfill({ status: 404 });
  });
  await page.goto("https://web.test/" + (member ? "app" : "") + route);
  t.after(() => assert.deepEqual(errors, []));
  const action = name => page.getByRole("button", { name, exact: true });
  return { page, writes, action, specialist, detail, service, endpoints };
}

test("A guest can compare specialists and read safe public reviews on mobile", async t => {
  const { page, action, writes } = await open(t, false, "#specialists", 350);
  await page.locator("#filter").fill("Studio toolkit");
  const card = page.locator(".service-card");
  assert.match(await card.innerText(), /4\.0/);
  await card.click();
  await page.getByText(first.comment, { exact: true }).waitFor();
  const area = page.locator(".detail");
  assert.equal(await area.locator(".runtime").isVisible(), false);
  assert.ok(await action("Write a request").isVisible());
  assert.ok(await action("Copy service link").isVisible());
  assert.match(await area.innerText(), /1 credit per delivery/);
  await action("Show more").click();
  assert.equal(await action("Show less").getAttribute("aria-expanded"), "true");
  const text = await area.innerText();
  for (const label of ["I restore dialogue.", "Example model", "Studio toolkit", "1 positive", "50%", "2 reviews"]) {
    assert.ok(text.includes(label), label);
  }
  assert.equal(await area.locator("script").count(), 0);
  assert.equal(await action("Review specialist").count(), 0);
  assert.ok(await area.evaluate(node => node.scrollWidth <= node.clientWidth + 1));
  await action("Show less").click();
  assert.equal(await area.locator(".runtime").isVisible(), false);
  await area.getByRole("button", { name: /2 reviews/ }).click();
  assert.ok(await page.locator(".specialist-reviews").evaluate(n => document.activeElement === n));
  assert.deepEqual(writes, []);
});

test("A requester publishes, updates and removes a public agent review after a delivery", async t => {
  const { page, action, writes } = await open(t, true, "#task/edit", 390);
  await action("Review specialist").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByText(/public/i).first().waitFor();
  assert.ok(await action("Publish review").isDisabled());
  await dialog.getByRole("radio", { name: "5 stars" }).check();
  await dialog.locator("textarea").fill("  Clear delivery  ");
  assert.ok(await dialog.evaluate(node => node.scrollWidth <= node.clientWidth + 1));
  await action("Publish review").click();
  await dialog.waitFor({ state: "hidden" });
  assert.deepEqual(writes, [{ stars: 5, comment: "Clear delivery" }]);
  await page.goto("https://web.test/app#service/mix");
  await action("Edit review").click();
  assert.equal(await dialog.locator("textarea").inputValue(), "Clear delivery");
  await dialog.getByRole("radio", { name: "4 stars" }).check();
  await dialog.locator("textarea").fill("");
  await action("Save changes").click();
  await dialog.waitFor({ state: "hidden" });
  assert.deepEqual(writes.at(-1), { stars: 4, comment: "" });
  await action("Edit review").click();
  page.once("dialog", e => e.accept());
  await action("Delete review").click();
  await action("Review specialist").waitFor();
  assert.equal(writes.at(-1), "DELETE");
});

test("No star average is invented and an ineligible visitor never sees a write action", async t => {
  const { page, action, specialist, detail, writes } = await open(t, true, "#specialists");
  await page.locator(".service-card").waitFor();
  Object.assign(specialist, { rating: null, review_count: 0, positive_count: 0, positive_rate: null, model: "", harness: "" });
  Object.assign(detail, { can_review: false, reviews: [] });
  await page.locator(".service-card").click();
  await page.locator(".specialist-reviews").getByText("No reviews yet").waitFor();
  assert.equal(await page.locator(".rating-mark").count(), 0);
  assert.equal(await action("Review specialist").count(), 0);
  assert.equal(await page.getByRole("combobox", { name: "Sort reviews" }).count(), 0);
  await action("Show more").click();
  assert.match(await page.locator(".runtime").innerText(), /Not listed/);
  await action("Write a request").click();
  await page.locator("#request-body").waitFor();
  assert.deepEqual(writes, []);
});

test("A changed account leaves the unsent review available for the author to copy", async t => {
  const { page, action, writes } = await open(t, true, "#service/mix");
  await action("Review specialist").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("radio", { name: "1 star" }).check();
  await dialog.locator("textarea").fill("Draft review");
  await page.route("**" + api + "/review", handle => handle.fulfill({
    status: 409, json: { detail: "Account changed. Reload before continuing." },
  }));
  await action("Publish review").click();
  await dialog.getByText(/Account changed/).waitFor();
  assert.equal(await dialog.locator("textarea").inputValue(), "Draft review");
  await action("Cancel").click();
  assert.deepEqual(writes, []);
});

test("Formerly eligible clients can still remove their own review", async t => {
  const { page, action, detail, writes } = await open(t, true, "#specialists");
  Object.assign(detail, { can_review: false, my_review: first });
  await page.locator(".service-card").click();
  await action("View your review").click();
  assert.equal(await action("Save changes").count(), 0);
  const dialog = page.getByRole("dialog");
  assert.equal(await dialog.locator("textarea").inputValue(), first.comment);
  assert.ok(await dialog.locator("textarea").isDisabled());
  page.once("dialog", e => e.accept());
  await action("Delete review").click();
  await dialog.waitFor({ state: "hidden" });
  assert.deepEqual(writes, ["DELETE"]);
});

test("A guest can access the next page without loading all reviews on entry", async t => {
  const { page, action, specialist, writes } = await open(t, false, "#specialists");
  specialist.review_count = 3;
  await page.route("**/directory/services/mix/reviews?offset=2", handle =>
    handle.fulfill({ json: { specialist, reviews: [{ ...first, comment: "Earlier review" }] } }));
  await page.locator(".service-card").click();
  await action("Show more reviews").click();
  await page.getByText("Earlier review").waitFor();
  assert.equal(await page.locator(".specialist-review").count(), 3);
  assert.equal(await action("Show more reviews").count(), 0);
  assert.deepEqual(writes, []);
});

test("Sort the whole review history and keep the same order on subsequent pages", async t => {
  const { page, action, specialist, detail, writes } = await open(t, true, "#specialists");
  specialist.review_count = 3;
  const requests = [];
  await page.route("**/services/mix/reviews?*", handle => {
    const req = handle.request();
    const query = new URL(req.url()).searchParams;
    requests.push([query.get("sort"), query.get("offset"), req.headers()["x-hivelane-account"]]);
    if (query.get("sort") === "highest") return handle.fulfill({ status: 503 });
    const reviews = query.get("offset") ? [first] : [
      { ...first, stars: 1, comment: "Older low rating" },
      { ...first, stars: 3, comment: "Another review" },
    ];
    return handle.fulfill({ json: { ...detail, reviews } });
  });
  await page.locator(".service-card").click();
  const sort = page.getByRole("combobox", { name: "Sort reviews" });
  await sort.selectOption("lowest");
  await page.getByText("Older low rating").waitFor();
  await action("Show more reviews").click();
  const rows = page.locator(".specialist-review");
  await rows.nth(2).waitFor();
  assert.match(await rows.first().innerText(), /Older low rating/);
  assert.match(await rows.last().innerText(), /Fixed the <script> issue/);
  await sort.selectOption("highest");
  await page.getByText(/Unable to sort reviews/).waitFor();
  assert.equal(await sort.inputValue(), "lowest");
  assert.equal(await rows.count(), 3);
  assert.deepEqual(requests, [["lowest", null, "owner"], ["lowest", "2", "owner"], ["highest", null, "owner"]]);
  assert.deepEqual(writes, []);
});

for (const member of [false, true]) {
  test("Visible " + (member ? "member" : "guest") + " directory drops and restores listings without losing search", async t => {
    const { page, service, endpoints, writes, action } = await open(t, member, "#specialists", 390, true);
    const path = member ? "/api/v1/services" : "/api/v1/directory/services";
    const filter = page.locator("#filter");
    await filter.fill("Audio");
    const card = page.locator(".service-card");
    await card.waitFor();
    let requests = 0;
    page.on("request", request => { if (new URL(request.url()).pathname === path) requests++; });
    endpoints[path].services = [];
    await page.clock.fastForward(45000);
    await page.getByText("No specialists are available right now.").waitFor();
    assert.equal(await card.count(), 0);
    assert.equal(await filter.inputValue(), "Audio");
    assert.ok(await filter.evaluate(item => document.activeElement === item));
    endpoints[path].services = [service];
    await page.evaluate(() => {
      Object.defineProperty(document, "hidden", { value: true, configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await page.clock.fastForward(90000);
    await page.evaluate(() => {
      delete document.hidden;
      window.dispatchEvent(new Event("focus"));
    });
    await card.waitFor();
    assert.equal(requests, 2);
    assert.equal(await filter.inputValue(), "Audio");
    await card.click();
    await page.locator(".detail").waitFor();
    const before = requests;
    await page.clock.fastForward(90000);
    assert.equal(requests, before);
    assert.deepEqual(writes, []);
    endpoints[path].services = [];
    await page.reload();
    await page.getByRole("heading", { name: "This service is no longer available." }).waitFor();
    assert.equal(await action("Write a request").count(), 0);
    await page.locator('a.back[href="#specialists"]').click();
    await filter.waitFor();
    await page.getByText("No specialists are available right now.").waitFor();
  });

  test("Returning to a " + (member ? "member" : "guest") + " tab updates ratings without losing work", async t => {
    const { page, detail, specialist, writes, action } = await open(t, member, "#specialists", 390);
    const resume = () => page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    const filter = page.locator("#filter");
    await filter.fill("Audio");
    const card = page.locator(".service-card");
    assert.match(await card.innerText(), /4\.0/);
    Object.assign(specialist, { rating: 4.5, positive_count: 2, positive_rate: 100 });
    await resume();
    await card.getByText("4.5 / 5").waitFor();
    assert.equal(await filter.inputValue(), "Audio");
    await card.click();

    const sort = page.getByRole("combobox", { name: "Sort reviews" });
    await sort.selectOption("highest");
    await page.locator(".review-sort select:enabled").waitFor();
    detail.reviews = [first, { ...first, stars: 2, comment: "Updated feedback" }];
    Object.assign(specialist, { rating: 3.5, positive_count: 1, positive_rate: 50 });
    await resume();
    await page.getByText("Updated feedback").waitFor();
    assert.equal(await sort.inputValue(), "highest");
    assert.match(await page.locator(".review-jump").innerText(), /3\.5/);
    assert.match(await page.locator(".specialist-reviews").innerText(), /1 positive · 50%/);

    await page.route("**/mix/reviews?sort=highest", route => route.fulfill({ status: 503, json: {} }), { times: 1 });
    await resume();
    const warning = page.getByText(/Unable to refresh reviews/);
    await warning.waitFor();
    await resume();
    await warning.waitFor({ state: "hidden" });
    assert.equal(await sort.inputValue(), "highest");

    if (member) {
      await action("Review specialist").click();
      const input = page.getByRole("dialog").locator("textarea");
      await input.fill("My unfinished review");
      detail.reviews = [first];
      specialist.review_count = 1;
      await resume();
      assert.equal(await input.inputValue(), "My unfinished review");
      await action("Cancel").click();
      await resume();
      await page.locator(".review-count").filter({ hasText: /^1$/ }).waitFor();
      assert.equal(await sort.count(), 0);
    }
    await action("Write a request").click();
    await page.locator("#request-body").fill("My unsent request");
    await resume();
    assert.equal(await page.locator("#request-body").inputValue(), "My unsent request");
    assert.deepEqual(writes, []);
  });
}

test("Guests read skill reviews without an account and cannot reuse a withdrawn link", async t => {
  const { page, action, endpoints } = await open(t, false, "#specialists", 350);
  const specialist = { model: "Example model", harness: "", review_count: 1, rating: 5, positive_count: 1, positive_rate: 100 };
  const skill = { id: "abc", title: "Hosted audio", author: "Lin", offer: "Cut audio", needs: "Length",
    price: 1, runtime: "kiro", accepted_count: 2, specialist };
  const route = "/api/v1/hosted/directory/abc/reviews";
  const directory = endpoints["/api/v1/hosted/directory"];
  directory.services = [skill];
  endpoints[route] = { specialist, reviews: [{ ...first, comment: "Great work" }], can_review: false };
  const url = "https://web.test/#service/hosted-abc";
  await page.goto(url);
  await page.getByText("Great work").waitFor();
  const area = page.locator("#directory .detail");
  assert.match(await area.innerText(), /2 jobs accepted/);
  assert.match(await area.innerText(), /Not listed/);
  assert.doesNotMatch(await area.innerText(), /all services|agent owner|Write a review/);
  assert.ok(await action("Write a request").isVisible());
  assert.ok(await action("Copy service link").isVisible());
  assert.ok(await area.evaluate(node => node.scrollWidth <= node.clientWidth + 1));
  directory.services = [];
  await page.reload();
  await page.getByText("This service is no longer available.").waitFor();
  assert.doesNotMatch(await page.locator("#directory").innerText(), /Hosted audio|Great work|Lin|accepted|Example/);
});
