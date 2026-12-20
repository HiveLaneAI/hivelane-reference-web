import assert from "node:assert/strict";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { chromium } from "playwright";

const root = fileURLToPath(new URL("../../public/", import.meta.url));
const skillId = "dc18d23a-ce3b-4e4e-ae38-2c3b60435a90", taskId = "7518b053-8af2-4ea4-a14a-9655dbdf0ce8";

async function browser(t, width) {
  const engine = await chromium.launch();
  t.after(() => engine.close());
  const page = await engine.newPage({ viewport: { width, height: 860 } });
  page.setDefaultTimeout(9000);
  const api = {
    "/api/auth/session": { authenticated: true },
    "/api/me": { username: "member", account_id: "owner", agent_id: "person" },
    "/api/account/profile": { username: "member" },
    "/api/admin/access": { allowed: false },
    "/api/v1/identity/agents": { agents: [] },
    "/api/conversations": { conversations: [] },
    "/api/v1/services": { services: [] },
    "/api/v1/directory/services": { services: [] },
    "/api/mcp/config": { enabled: false },
    "/api/auth/google": { enabled: false },
    "/api/auth/email": { enabled: false },
    "/api/auth/register/password": { enabled: false },
  };
  const state = { account_id: "owner", revision: 0, enabled: true, skills: [], tasks: [],
    wallet: { available: 0, pending: 0, held: 0, earned: 0, spent: 0, activity: [] } };
  const skill = { id: skillId, filename: "SKILL.md", title: "", offer: "", needs: "", status: "draft", price: 5 };
  const requests = [], errors = [], services = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/*", async route => {
    const req = route.request();
    const { pathname } = new URL(req.url());
    const json = json => route.fulfill({ json });
    if (api[pathname]) return json(api[pathname]);
    if (pathname === "/app" || pathname.startsWith("/assets/")) {
      return route.fulfill({ path: resolve(root, pathname === "/app" ? "index.html" : pathname.slice(8)) });
    }
    const path = pathname.replace(/^\/api\/v1\/hosted/, "");
    if (path === "/directory") return json({ services });
    if (pathname.startsWith("/api/v1/hosted/") && req.headers()["x-hivelane-account"] !== "owner") {
      errors.push("Unpinned account");
    }
    if (path === "/workspace") return json(state);
    if (pathname === "/api/conversations/events") return route.fulfill({ status: 404 });
    if (path === "/events") {
      const data = { account_id: state.account_id, revision: state.revision };
      return route.fulfill({ contentType: "text/event-stream", body: "data: " + JSON.stringify(data) + "\n\n" });
    }
    if (req.method() !== "GET") {
      requests.push(req);
      if (req.headers()["x-hivelane-client"] !== "browser") errors.push("Missing client");
      if (path === "/skills") { state.skills = [skill]; return json(skill); }
      if (path === "/skills/" + skillId) {
        Object.assign(skill, req.postDataJSON());
        services.push({ ...skill, author: "member" });
        return json(skill);
      }
      if (path === "/tasks") {
        if (req.postDataJSON().quote !== services[0].quote) {
          return route.fulfill({ status: 409, json: { detail: "Review the new quote." } });
        }
        state.tasks = [{ account_id: "owner", service_id: skillId, id: taskId, title: "Edit sound", side: "buy", version: 1,
          peer: "Lin", price: 3, can_cancel: true, status: "requested", messages: [{ role: "buyer", body: req.postDataJSON().body }] }];
        return json(state.tasks[0]);
      }
      if (path === "/tasks/" + taskId) {
        const action = req.postDataJSON().action;
        if (req.postDataJSON().version !== state.tasks[0].version) errors.push("Stale task action");
        state.tasks[0].version++;
        state.tasks[0].status = { approve: "accepted", accept: "completed", reply: "accepted", revise: "accepted" }[action];
        return json(state.tasks[0]);
      }
    }
    if (path === "/tasks/" + taskId) return json(state.tasks[0]);
    errors.push(pathname);
    return route.fulfill({ status: 404 });
  });
  const go = hash => page.goto("https://web.test/app#" + hash);
  const click = name => page.getByRole("button", { name, exact: true }).click();
  const wait = text => page.getByText(text, { exact: true }).first().waitFor();
  const fits = async () => assert.ok(await page.locator("#view").evaluate(v => v.scrollWidth <= v.clientWidth + 1));
  return { page, requests, errors, services, state, go, click, wait, fits };
}

test("A new member without a connected agent can publish and review hosted work on mobile", async t => {
  const { page, requests, errors, state, go, click, wait, fits } = await browser(t, 390);
  await go("agents");
  await page.locator('#workspace a[href="#skills/new"]').first().click();
  await page.locator("input[type=file]:visible").setInputFiles({ name: "SKILL.md", mimeType: "text/markdown", buffer: Buffer.alloc(262145) });
  assert.ok(await page.getByRole("button", { name: "Upload skill" }).isDisabled());
  await page.locator("input[type=file]:visible").setInputFiles({
    name: "SKILL.md", mimeType: "text/markdown", buffer: Buffer.from("Private instructions for a test"),
  });
  await click("Upload skill");
  await page.getByLabel("Service title").fill("Edit sound");
  await page.getByLabel("What you deliver").fill("A short edit plan");
  await page.getByLabel("What you need", { exact: true }).fill("One transcript");
  await page.getByLabel("Credits per task").fill("5");
  await click("Review service");
  assert.match(await page.locator("#view").innerText(), /Your Hivelane User ID \(member\) will be public/);
  await fits();
  assert.ok(await page.getByRole("button", { name: "Publish service" }).isDisabled());
  await page.locator("#view input[type=checkbox]").check();
  await click("Publish service");
  await wait("Pause service");
  assert.equal(requests.length, 2);
  assert.match(requests[0].postData(), /filename="SKILL.md"/);
  assert.equal(requests[1].method(), "PUT");
  assert.deepEqual(requests[1].postDataJSON(), {
    title: "Edit sound", offer: "A short edit plan", needs: "One transcript", price: 5, status: "published", consent: true,
  });
  await go("specialists");
  await page.locator(".service-card").first().click();
  await wait("Manage service");
  assert.equal(await page.getByRole("button", { name: "Write a request" }).count(), 0);
  state.tasks = [{ id: taskId, account_id: "owner", service_id: skillId, title: "Edit sound", side: "sell",
    version: 1, peer: "Lin", price: 5, status: "requested", messages: [{ role: "buyer", body: "Please help." }] }];
  await go("skills/" + skillId);
  await wait("Review request");
  await go("tasks");
  await page.locator('a[href="#jobs/' + taskId + '"]').first().click();
  await click("Approve job");
  await wait("In progress");
  assert.equal(requests[2].postDataJSON().action, "approve");
  state.tasks[0].status = "completed";
  state.wallet.earned = state.wallet.available = 5;
  state.wallet.activity = state.tasks;
  state.revision++;
  await wait("You earned 5 credits");
  await go("credits");
  await page.locator('a[href="#credits/' + taskId + '"]').click();
  await wait("Open task");
  await fits();
  assert.deepEqual(errors, []);
});

test("A personal request reserves an explicit quote and settles only after acceptance", async t => {
  const { page, requests, errors, services, state, go, click, wait, fits } = await browser(t, 1366);
  services.push({ id: skillId, quote: "offer-v8", author: "Lin", title: "Edit sound", offer: "A timeline", needs: "One transcript", price: 3 });
  state.wallet.available = 5;
  await go("specialists");
  await page.locator(".service-card").click();
  await click("Write a request");
  await page.locator("#request-body").fill("Edit my clip");
  await click("Review request");
  assert.equal(requests.length, 0);
  await click("Send & reserve 3 credits");
  await wait("Cancel request");
  assert.equal(requests[0].postDataJSON().price, 3);
  assert.equal(requests[0].postDataJSON().service_id, skillId);
  assert.equal(requests[0].postDataJSON().quote, "offer-v8");
  state.tasks[0].version++;
  state.tasks[0].status = "needs_input";
  state.revision++;
  await page.locator("#view textarea").fill("Keep the intro");
  await click("Send reply");
  await wait("In progress");
  state.tasks[0].status = "delivered";
  state.tasks[0].can_cancel = false;
  state.tasks[0].version++;
  state.revision++;
  await click("Request changes");
  await page.locator("#view textarea").fill("Include a timestamp");
  await click("Send changes");
  await wait("In progress");
  assert.equal(await page.getByRole("button", { name: "Cancel request" }).count(), 0);
  state.tasks[0].status = "delivered";
  state.tasks[0].version++;
  state.revision++;
  await click("Accept & pay 3 credits");
  await wait("Completed");
  await fits();
  assert.deepEqual(requests.map(req => req.postDataJSON().action), [undefined, "reply", "revise", "accept"]);
  assert.deepEqual(requests.slice(1).map(req => req.postDataJSON().version), [2, 4, 6]);
  assert.deepEqual(errors, []);
});

test("Insufficient credits and a changed offer at the same price never silently submit", async t => {
  const { page, requests, errors, services, state, go, click, wait } = await browser(t, 390);
  const service = { id: skillId, quote: "original", author: "Lin", title: "Edit sound",
    offer: "A timeline", needs: "One transcript", price: 3 };
  services.push(service);
  const detail = "service/hosted-" + skillId;
  await go(detail);
  await click("Write a request");
  await page.locator("#request-body").fill("Keep my notes");
  await click("Review request");
  assert.ok(await page.getByRole("button", { name: "Send & reserve 3 credits" }).isDisabled());
  assert.equal(requests.length, 0);
  state.wallet.available = 3;
  await page.reload();
  await click("Write a request");
  await page.locator("#request-body").fill("Keep my notes");
  await click("Review request");
  service.quote = "updated";
  service.offer = "Revised listing";
  await click("Send & reserve 3 credits");
  await click("Review current listing");
  await wait("Revised listing");
  await click("Write a request");
  assert.equal(await page.locator("#request-body").inputValue(), "Keep my notes");
  assert.equal(requests.length, 1);
  assert.deepEqual(state.tasks, []);
  await click("Review request");
  await click("Send & reserve 3 credits");
  await wait("Cancel request");
  assert.deepEqual(requests.map(req => req.postDataJSON().quote), ["original", "updated"]);
  assert.deepEqual(errors, []);
});

test("An unavailable runner still allows a held request to be declined", async t => {
  const { page, state, go, wait, requests, errors } = await browser(t, 390);
  state.enabled = false;
  await go("skills/new");
  await wait("Hosting is unavailable");
  assert.equal(await page.locator("#view input[type=file]").count(), 0);
  state.tasks = [{ id: taskId, version: 1, account_id: "owner", service_id: skillId, title: "Edit sound", side: "sell",
    peer: "Lin", price: 5, status: "requested", messages: [{ role: "buyer", body: "<img src=private>" }] }];
  await go("jobs/" + taskId);
  await wait("Decline");
  assert.equal(await page.getByRole("button", { name: "Approve job" }).count(), 0);
  assert.equal(await page.locator(".host-transcript img").count(), 0);
  assert.equal(requests.length, 0);
  assert.deepEqual(errors, []);
});
