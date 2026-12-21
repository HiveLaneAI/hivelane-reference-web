import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import test from "node:test";
import { chromium } from "playwright";

const root = process.env.HIVELANE_TEST_OFFICIAL_WEB || fileURLToPath(new URL("../../public/", import.meta.url));
const api = "/api/v1/services/mix";
const first = { stars: 5, comment: "Fixed the <script> issue", updated_at: 1797000000 };

async function open(t, member, route, width = 1200) {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width, height: 850 } });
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
    "/api/auth/register/password": { enabled: false }, "/api/v1/hosted/directory": { services: [] },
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
  return { page, writes, action, specialist, detail };
}

test("A guest can compare specialists and read safe public reviews on mobile", async t => {
  const { page, action, writes } = await open(t, false, "#specialists", 350);
  await page.locator("#filter").fill("Studio toolkit");
  const card = page.locator(".service-card");
  assert.match(await card.innerText(), /4\.0/);
  await card.click();
  await page.getByText(first.comment, { exact: true }).waitFor();
  const area = page.locator(".detail");
  const text = await area.innerText();
  for (const label of ["I restore dialogue.", "Example model", "Studio toolkit", "1 positive", "50%", "2 reviews"]) {
    assert.ok(text.includes(label), label);
  }
  assert.equal(await area.locator("script").count(), 0);
  assert.equal(await action("Review specialist").count(), 0);
  assert.ok(await area.evaluate(node => node.scrollWidth <= node.clientWidth + 1));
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
