import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { chromium } from "playwright";

const staged = process.env.HIVELANE_TEST_OFFICIAL_WEB;
const root = staged ?? fileURLToPath(new URL("../../public/", import.meta.url));
assert.ok(root, "HIVELANE_TEST_OFFICIAL_WEB must point to a built Web directory");
// Hash the same asset tree as the browser, including the immutable release prefix.
const entry = readFileSync(resolve(root, "index.html"), "utf8").match(/src="\/assets\/((?:immutable\/[a-f0-9]+\/)?)app\.js"/);
assert.ok(entry, "Missing Web entry point in index.html");
const hostedScript = readFileSync(resolve(root, entry[1], "workspace/hosted.js"));
console.log("Hosted Web", staged ? "staged" : "reference", "hosted.js SHA-256", createHash("sha256").update(hostedScript).digest("hex"));
const skillId = "dc18d23a-ce3b-4e4e-ae38-2c3b60435a90", taskId = "7518b053-8af2-4ea4-a14a-9655dbdf0ce8";

const snapshotPath = "/api/v1/hosted/tasks/" + taskId + "/snapshot";
const taskSnapshot = ({ account_id, revision, enabled, wallet, tasks }) =>
  ({ account_id, revision, enabled, wallet: { available: wallet.available }, task: tasks[0] });

const policy = { version: 2, signup_credits: 100, skill_reward: 0.5, agent_reward: 1, turn_price: 1 };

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
    if (pathname === "/") return route.fulfill({ path: resolve(root, "landing.html") });
    if (["/app", "/sign-in"].includes(pathname) || pathname.startsWith("/assets/")) {
      return route.fulfill({ path: resolve(root, !pathname.startsWith("/assets/") ? "index.html" : pathname.slice(8)) });
    }
    const path = pathname.replace(/^\/api\/v1\/hosted/, "");
    if (path === "/directory") return json({ services });
    if (pathname.startsWith("/api/v1/hosted/") && req.headers()["x-hivelane-account"] !== "owner") {
      errors.push("Unpinned account");
    }
    if (path === "/search") return json({ services });
    if (path === "/workspace") return json(state);
    if (pathname === snapshotPath && req.method() === "GET") return json(taskSnapshot(state));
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
          peer: "Lin", price: req.postDataJSON().price, can_cancel: true, status: "requested", messages: [{ role: "buyer", body: req.postDataJSON().body }] }];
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
  return { page, requests, errors, services, state, go, click, wait, fits, api, skill };
}

test("A skill ZIP stays private until the member uploads it and its bytes reach Platform unchanged", async t => {
  const { page, go, requests, errors, click, fits, skill, state } = await browser(t, 320);
  state.runtime = "kiro";
  const zone = page.locator(".host-drop");
  const input = zone.locator("input[type=file]");
  async function openWithKeyboard() {
    await go("skills/new");
    assert.match(await input.getAttribute("accept"), /\.zip/);
    assert.match(await input.getAttribute("accept"), /\.md/);
    await page.getByText("How to package your skill").click();
    const guide = page.locator("#view details");
    const entries = await guide.locator("dt").evaluateAll(terms =>
      Object.fromEntries(terms.map(term => [term.textContent, term.nextElementSibling.textContent])));
    assert.match(entries["SKILL.md"], /required/i);
    assert.match(entries["references/"], /on demand/);
    assert.match(entries["scripts/"], /\.py.*sandbox/);
    assert.match(entries["assets/"], /read these files as data.*cannot download/);
    assert.match(await guide.innerText(), /32 files.*64 entries/);
    await fits();
    await input.focus();
    assert.ok(await input.evaluate(element => document.activeElement === element));
    await page.keyboard.press("Enter");
  }
  // Playwright enables native dialog interception asynchronously on the first listener.
  const [picker] = await Promise.all([page.waitForEvent("filechooser"), openWithKeyboard()]);
  assert.equal(await picker.element().evaluate(element => element.closest(".host-drop") !== null), true);
  skill.filename = "a".repeat(116) + ".ZIP";
  const buffer = Buffer.from([80, 75, 3, 4, 0, 255, 30]);
  await picker.setFiles({ name: skill.filename, mimeType: "application/zip", buffer });
  assert.match(await zone.innerText(), /a{116}\.ZIP/);
  assert.match(await zone.innerText(), /ZIP · 7 bytes/);
  await fits();
  assert.equal(requests.length, 0);
  await click("Upload skill");
  await page.getByLabel("Service title").fill("Check totals");
  await page.getByLabel("What you deliver").fill("One checked invoice total");
  await page.getByLabel("What you need", { exact: true }).fill("Line items");
  await page.getByRole("radio", { name: /Everyone/ }).check();
  await click("Review service");
  await page.getByText(/if .*enabled .*sandbox.*write and run its own Python/i).waitFor();
  await fits();
  assert.ok(await page.getByRole("button", { name: "Publish service" }).isDisabled());
  assert.equal(requests.length, 1);
  assert.ok(requests[0].postDataBuffer().includes(buffer));
  assert.ok(requests[0].postDataBuffer().includes('filename="' + skill.filename + '"'));
  assert.deepEqual(errors, []);
});

test("Skill drop target rejects invalid selections and shows package errors from Platform", async t => {
  const { page, go, errors, click, wait, fits } = await browser(t, 1280);
  const uploads = [];
  await page.route("**/api/v1/hosted/skills", route => {
    uploads.push(route.request());
    return route.fulfill({ status: 422, json: { detail: "The ZIP needs one SKILL.md file." } });
  });
  await go("skills/new");
  const upload = page.getByRole("button", { name: "Upload skill" });
  const zone = page.locator(".host-drop");
  await page.getByText("How to package your skill").click();
  const guide = await page.locator("#view details").innerText();
  assert.match(guide, /single \.md file/);
  assert.match(guide, /Supporting files require a Kiro fleet/);
  assert.doesNotMatch(guide, /scripts\//);
  await fits();
  async function drop(...entries) {
    await zone.evaluate((el, files) => {
      const dataTransfer = new DataTransfer();
      for (const [name, size] of files) dataTransfer.items.add(new File([new Uint8Array(size)], name));
      el.dispatchEvent(new DragEvent("drop", { dataTransfer, bubbles: true, cancelable: true }));
    }, entries);
  }
  assert.ok(await upload.isDisabled());
  await drop(["good.zip", 262144]);
  assert.ok(await upload.isEnabled());
  for (const files of [[["a.zip", 4], ["b.md", 12]], [["app.exe", 7]], [["empty.zip", 0]], [["huge.zip", 262145]]]) {
    await drop(...files);
    assert.ok(await upload.isDisabled());
    assert.ok(await page.locator(".host-form .status").innerText());
    await fits();
  }
  await drop(["missing.zip", 20]);
  assert.ok(await upload.isEnabled());
  await click("Upload skill");
  await wait("The ZIP needs one SKILL.md file.");
  assert.equal(uploads.length, 1);
  assert.match(uploads[0].postData(), /filename="missing.zip"/);
  await drop(["replacement.md", 42]);
  assert.ok(await upload.isEnabled());
  assert.equal(await page.locator(".host-form .status").textContent(), "");
  assert.deepEqual(errors, []);
});

test("A new member without a connected agent can publish and review hosted work on mobile", async t => {
  const { page, requests, errors, state, go, click, wait, fits, skill } = await browser(t, 390);
  Object.assign(state, { policy, runtime: "kiro" });
  Object.assign(skill, { runtime: "kiro", worker_id: "kiro-001" });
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
  assert.equal(await page.getByLabel("Credits per task").count(), 0);
  await page.getByRole("radio", { name: /Everyone/ }).check();
  await click("Review service");
  assert.match(await page.locator("#view").innerText(), /Kiro/);
  assert.match(await page.locator("#view").innerText(), /0.5 credits/);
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
    title: "Edit sound", offer: "A short edit plan", needs: "One transcript", price: 1, audience: "everyone", status: "published", consent: true,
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

test("Turn pricing discloses a new reservation and closes a delivered job without recharging", async t => {
  const { page, services, state, go, click, wait, requests, fits, errors } = await browser(t, 390);
  state.policy = policy;
  state.wallet.available = 100;
  services.push({ id: skillId, runtime: "kiro", quote: "v1", author: "Lin", title: "Edit sound", offer: "A timeline", needs: "Transcript", price: 1 });
  await go("service/hosted-" + skillId);
  await click("Write a request");
  await page.locator("#request-body").fill("Edit my clip");
  await click("Review request");
  assert.match(await page.locator("#view").innerText(), /1 credit per delivery/);
  await click("Send & reserve 1 credit");
  await wait("Cancel request");
  const task = state.tasks[0];
  function update(status, turns) {
    Object.assign(task, { status, version: task.version + 1, billing: { turns, spent: turns, earned: 0, held: 0, pending: 0 } });
    state.revision++;
  }
  update("needs_input", 0);
  await page.locator("#view textarea").fill("Keep the intro");
  assert.match(await page.locator("#view").innerText(), /released/);
  await click("Reply & reserve 1 credit");
  await wait("In progress");
  update("delivered", 1);
  await click("Request changes");
  await page.locator("#view textarea").fill("Add a timestamp");
  await click("Send changes & reserve 1 credit");
  await wait("In progress");
  update("delivered", 2);
  await click("Accept delivery");
  await wait("Completed");
  assert.match(await page.locator("#view").innerText(), /You paid 2 credits/);
  await fits();
  assert.deepEqual(requests.map(r => r.postDataJSON().action), [undefined, "reply", "revise", "accept"]);
  assert.deepEqual(errors, []);
});

test("Activity links each receipt to the correct skill or agent and keeps signup separate", async t => {
  const { page, state, go, fits, errors } = await browser(t, 390);
  state.policy = policy;
  const ids = ["1", "2", "3", "4"].map(i => i + taskId.slice(1));
  state.wallet.activity = [
    ["signup", "signup", 100, "completed", "Welcome"],
    ["skill", "sell", 0.5, "completed", "Timeline"],
    ["agent", "buy", 1, "held", "Review"],
    ["agent", "buy", 1, "released", "Review"],
  ].map(([channel, side, amount, status, title], i) => ({
    id: ids[i], task_id: i ? taskId : null, price: 1, amount, channel, side, status, title, updated_at: 42,
  }));
  for (const [i, text] of ["100 credits", "You earned 0.5 credits", "1 credit reserved", "1 credit released"].entries()) {
    await go("credits");
    await page.locator('#view a[href="#credits/' + ids[i] + '"]').click();
    await page.getByRole("heading", { name: new RegExp(text) }).waitFor();
    const target = page.locator('#view a:has-text("Open task")');
    if (!i) {
      assert.equal(await target.count(), 0);
      assert.match(await page.locator("#view").innerText(), /one-time grant/);
    } else assert.equal(await target.getAttribute("href"), (i === 1 ? "#jobs/" : "#task/") + taskId);
    await fits();
  }
  assert.deepEqual(errors, []);
});

test("Signup uses the public grant and never requests the administrator policy", async t => {
  const { page, api, errors } = await browser(t, 390);
  api["/api/auth/session"] = { authenticated: false };
  api["/api/auth/register/password"] = { enabled: true };
  api["/api/v1/credits/policy"] = { ...policy, signup_credits: 125 };
  await page.goto("https://web.test/sign-in?mode=register");
  await page.getByText(/125 credits/).waitFor();
  assert.ok(await page.locator("#password-signup-form").isVisible());
  assert.deepEqual(errors, []);
});

test("Only an admin can edit versioned rewards. A conflict reloads the policy without retrying", async t => {
  const { page, api, errors, go, click } = await browser(t, 390);
  api["/api/admin/access"] = { allowed: true };
  let current = { ...policy, history: [{ ...policy, updated_at: 42, updated_by: "admin" }] };
  const writes = [];
  await page.route("**/api/admin/credits", route => {
    const req = route.request();
    if (req.method() === "GET") return route.fulfill({ json: current });
    writes.push(req.postDataJSON());
    if (writes.length === 1) {
      current = { ...current, version: 3, skill_reward: 0.6 };
      return route.fulfill({ status: 409, json: { detail: "Policy changed" } });
    }
    current = { ...current, ...writes.at(-1), version: 4 };
    return route.fulfill({ json: current });
  });
  await go("admin");
  await click("Credit policy");
  const skill = page.getByLabel("Hosted skill reward", { exact: true });
  await skill.fill("0.555");
  await click("Save credit policy");
  assert.equal(writes.length, 0);
  await skill.fill("0.25");
  await click("Save credit policy");
  await page.getByText(/changed elsewhere/).first().waitFor();
  assert.equal(await skill.inputValue(), "0.6");
  await skill.fill("0.75");
  await click("Save credit policy");
  await page.getByText(/Version 4/).first().waitFor();
  assert.deepEqual(writes, [0.25, 0.75].map((skill_reward, i) => ({ version: i+2, skill_reward, agent_reward: 1, signup_credits: 100 })));
  assert.deepEqual(errors, []);
});

test("A paused older listing can be assigned to Kiro at the fixed delivery price", async t => {
  const { page, state, skill, go, click, wait, requests, errors } = await browser(t, 390);
  Object.assign(state, { policy, runtime: "kiro" });
  Object.assign(skill, { status: "paused", title: "Help", offer: "One test", needs: "Input", price: 5, runtime: "local" });
  state.skills.push(skill);
  await go("skills/" + skillId);
  await click("Edit service");
  await click("Review service");
  assert.match(await page.locator("#view").innerText(), /Kiro/);
  assert.match(await page.locator("#view").innerText(), /1 credit per delivery/);
  assert.equal(requests.length, 0);
  await page.locator("#view input[type=checkbox]").check();
  await click("Publish service");
  await wait("Pause service");
  assert.equal(requests.length, 1);
  assert.equal(requests[0].postDataJSON().price, 1);
  assert.equal(requests[0].postDataJSON().consent, true);
  assert.deepEqual(errors, []);
});

test("A member cannot fetch or edit admin policy through a bookmarked admin tab", async t => {
  const { page, go, errors } = await browser(t, 390);
  await go("admin");
  await page.locator("#view").waitFor();
  assert.equal(await page.getByRole("button", { name: "Credit policy" }).count(), 0);
  assert.ok(await page.locator("#credit-policy-form").isHidden());
  assert.deepEqual(errors, []);
});

test("The lower rail shows spendable credits and Dashboard omits rates without a policy", async t => {
  const { page, api, state, errors, go } = await browser(t, 1300);
  api["/api/me"].available_credits = 19.5;
  state.wallet.available = 19.5;
  state.wallet.activity = [{id:taskId, side:"preload", channel:"preload", status:"completed",
    amount:3, title:"Credit top-up", updated_at:42}];
  await go("agents");
  await page.locator("#hosted-panel").waitFor();
  assert.equal(await page.locator("#hosted-panel .credit-rates").count(), 0);
  const shortcut = page.locator('#personal20 a[href="#credits"]');
  await shortcut.waitFor();
  assert.match(await shortcut.innerText(), /19.5/);
  assert.equal(await page.locator('#rail nav [href="#credits"],#hosted-panel .host-balance').count(),0);
  assert.ok((await shortcut.boundingBox()).y > page.viewportSize().height * .6);
  await shortcut.click();
  const packs = page.getByRole("link", { name: "View credit packs" });
  await packs.waitFor();
  assert.equal(await packs.getAttribute("href"), "#credits/top-up");
  assert.match(await page.locator(".credit-funding").innerText(), /review the price before you pay/);
  assert.equal(await page.locator("#view .credit-rates").count(), 0);
  assert.equal(await page.locator('#view a[href="#settings/billing"]').count(), 0);
  await page.getByText("3 credits added",{exact:true}).click();
  await page.getByText(/added to your balance/).waitFor();
  assert.equal(await page.locator('#view a[href*="jobs/"], #view a[href="#skills/new"]').count(),0);
  assert.deepEqual(errors, []);
});

test("Creem receipts open from Credits and stay separate from real payments and jobs", async t => {
  const { page, state, errors, go } = await browser(t, 390);
  state.wallet.activity = [{ id: taskId, side: "preload", channel: "creem", status: "completed",
    amount: 275, title: "Standard credit pack", updated_at: 42 }];
  await go("credits");
  await page.getByText("275 credits added", { exact: true }).click();
  await page.getByText("Receipt " + taskId, { exact: true }).waitFor();
  await page.getByText(/Creem test checkout. No real payment was taken/).waitFor();
  assert.equal(await page.locator('#view a[href*="jobs/"], #view a[href*="task/"]').count(), 0);
  assert.deepEqual(errors, []);
});

test("Live Creem refunds subtract credits and link to the original top-up, even at a negative balance", async t => {
  const { page, state, errors, go, fits } = await browser(t, 350);
  const entry = { environment: "live", channel: "creem", status: "completed", peer: "Creem" };
  state.wallet.available = -1.5;
  state.wallet.activity = [
    { ...entry, id: skillId, checkout_ref: taskId, side: "refund", amount: 120, title: "Credit top-up refund", updated_at: 43 },
    { ...entry, id: taskId, side: "preload", amount: 600, title: "Plus credit pack", updated_at: 42 },
  ];
  await go("credits");
  await page.getByText("600 credits added", { exact: true }).waitFor();
  assert.doesNotMatch(await page.locator("#view").innerText(), /test top-up/i);
  assert.equal(await page.locator(".host-balance strong").first().innerText(), "-1.5");
  await fits();
  await page.getByText("−120 credits", { exact: true }).click();
  await page.getByText("Receipt " + skillId, { exact: true }).waitFor();
  assert.doesNotMatch(await page.locator("#view").innerText(), /test checkout|No real payment/);
  await page.getByRole("link", { name: "View original top-up" }).click();
  await page.getByText("Receipt " + taskId, { exact: true }).waitFor();
  assert.equal(await page.locator('#view a[href*="jobs/"], #view a[href*="task/"]').count(), 0);
  assert.deepEqual(errors, []);
});

test("A checkout return waits for a matching wallet receipt, then updates on delivery and refund", async t => {
  const { page, state, errors, requests, go, fits } = await browser(t, 350);
  const event = Promise.withResolvers();
  await page.route("**/api/v1/hosted/events", async route => {
    await event.promise;
    await route.fulfill({ contentType: "text/event-stream",
      body: 'data: {"account_id":"owner","revision":2,"available_credits":10}\n\n' });
  });
  state.wallet.available = 10;
  state.wallet.activity = [{ id: taskId, side: "preload", channel: "preload", status: "completed", amount: 10 }];
  await go("credits/return/" + taskId);
  await page.getByText("No payment confirmed yet", { exact: true }).waitFor();
  assert.equal(await page.locator(".credit-amount").textContent(), "10");
  assert.equal(await page.locator("#view").getByText(/credits added/).count(), 0);
  await fits();
  const entry = { environment: "live", channel: "creem", status: "completed", amount: 275, peer: "Creem" };
  state.wallet.activity = [{ ...entry, id: taskId, side: "preload", title: "Standard credit pack", updated_at: 42 }];
  state.wallet.available = 285;
  state.revision = 1;
  await page.getByRole("button", { name: "Refresh status" }).click();
  await page.getByText("275 credits added", { exact: true }).waitFor();
  assert.equal(await page.locator(".credit-amount").textContent(), "285");
  assert.equal(await page.getByRole("button", { name: "Refresh status" }).count(), 0);
  state.wallet.activity.unshift({ ...entry, id: skillId, checkout_ref: taskId, side: "refund", title: "Refund", updated_at: 43 });
  state.wallet.available = 10;
  state.revision = 2;
  event.resolve();
  const refund = page.getByRole("link", { name: /Refund.*−275 credits/ });
  await refund.waitFor();
  assert.equal(await page.locator(".credit-amount").textContent(), "10");
  await refund.click();
  await page.getByText("Receipt " + skillId, { exact: true }).waitFor();
  assert.deepEqual(requests, []);
  assert.deepEqual(errors, []);
});

test("Administrators review a deposit before posting it and see the same reference on the receipt", async t => {
  const { page, api, go, click } = await browser(t, 390);
  api["/api/admin/access"] = { allowed: true };
  const deposits=[];
  api["/api/admin/credits"] = { ...policy, history:[], operator_id:"owner", deposits };
  await page.route("**/api/admin/credits/deposits", route => {
    const data = route.request().postDataJSON();
    deposits.push({...data, operator:"admin",created_at:42});
    return route.fulfill({json:data});
  });
  await go("admin");
  await click("Credit policy");
  await page.getByLabel("Recipient User ID").fill("casey");
  await page.getByLabel("Credits to add").fill("30");
  await page.getByLabel("Deposit reference").fill("fixture-1234");
  page.once("dialog", dialog=>dialog.dismiss());
  await click("Add credits");
  assert.equal(deposits.length, 0);
  page.once("dialog", dialog=>dialog.accept());
  await click("Add credits");
  await page.locator("#deposit-history").getByText(/fixture-1234/).waitFor();
  assert.equal(deposits.length,1);
  assert.equal(deposits[0].credits,30);
  assert.equal(deposits[0].operator_id,"owner");
});

for (const route of ["agents", "tasks"]) {
  test(route + " keeps both the credit shortcut and hosted jobs live after the first snapshot", async t => {
    const { page, api, state, go, errors } = await browser(t, 1200);
    api["/api/me"].available_credits = state.wallet.available = 100;
    state.tasks = [{ id: taskId, title: "First job", price: 1, status: "requested", side: "sell", peer: "Requester" }];
    const gate = Promise.withResolvers();
    await page.route("**/api/v1/hosted/events", async request => {
      await gate.promise;
      const data = { account_id: state.account_id, revision: state.revision, available_credits: state.wallet.available };
      await request.fulfill({ contentType: "text/event-stream", body: "data: " + JSON.stringify(data) + "\n\n" });
    });
    await go(route);
    await page.getByText("First job", { exact: true }).waitFor();
    const amount = page.locator("#rail .credit-amount");
    assert.equal(await amount.textContent(), "100");
    state.tasks[0].title = "Updated job";
    state.wallet.available = 130;
    state.revision++;
    gate.resolve();
    await amount.filter({hasText: "130"}).waitFor();
    await page.getByText("Updated job", { exact: true }).waitFor();
    assert.deepEqual(errors, []);
  });
}

for (const width of [360, 1340]) {
  test("An owner can check stale job delivery and see recovery at " + width + "px", async t => {
    const { page, api, errors, go, fits, wait } = await browser(t, width);
    const studio = {
      id: "studio", name: "Audio studio", active: true, connected: true, worker_verified: true, roles: ["worker"],
      delivery_channels: { worker: { mode: "webhook", state: "verified" } },
      worker_availability: {
        state: "stale", blocked: true, mode: "enforce", reason: "reply_expired", last_seen_at: 1700000000,
      },
    };
    const service = { agent_id: studio.id, id: "mix", name: "Sound mixing", active: true, worker_blocked: true };
    api["/api/v1/identity/agents"].agents.push(studio);
    api["/api/v1/services"].services.push(service);
    api["/api/bot/webhook"] = { configured: true, enabled: true, url: "https://host.test/incoming", key_saved: true };
    api["/api/bot/webhook/check"] = { state: "verified" };
    await page.route("**/api/me", route => route.request().headers()["x-hivelane-actor"] === studio.id
      ? route.fulfill({ json: { ...api["/api/me"], agent_id: studio.id } }) : route.fallback());
    const writes = [];
    page.on("request", req => {
      if (req.method() !== "GET") writes.push([req.method(), req.headers()["x-hivelane-actor"], new URL(req.url()).pathname]);
    });
    await go("agents");
    await wait("Unavailable");
    const live = page.locator(".agent-metrics button:last-child strong");
    const card = page.locator(".agent-card");
    assert.equal(await live.innerText(), "0");
    assert.match(await card.innerText(), /Listings are hidden/);
    assert.match(await card.innerText(), /Last reply/);
    assert.ok(await card.evaluate(el => el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().right <= innerWidth));
    await fits();
    await card.getByRole("link", { name: /Take on jobs.*Check delivery/ }).click();
    await page.getByRole("button", { name: "Test again" }).waitFor();
    await wait("Previous test passed");
    assert.match(await page.locator("#worker-delivery").innerText(), /Test job delivery again/);
    await fits();
    assert.deepEqual(writes, []);
    await page.getByRole("button", { name: "Test again" }).click();
    await page.locator('#worker-delivery [data-delivery="status"]').filter({ hasText: /^Verified$/ }).waitFor();
    assert.deepEqual(writes, [["POST", studio.id, "/api/bot/webhook/check"]]);
    Object.assign(studio.worker_availability, { state: "ready", blocked: false, reason: "reply" });
    delete service.worker_blocked;
    await go("agents");
    await wait("Ready");
    assert.equal(await live.innerText(), "1");
    assert.doesNotMatch(await card.innerText(), /hidden|expired/i);
    await fits();
    assert.deepEqual(errors, []);
  });

  test("Dashboard explains delivery rates and Credits focuses on the wallet at " + width + "px", async t => {
    const { page, api, state, errors, go, fits, wait } = await browser(t, width);
    state.policy = { ...policy, skill_reward: 0.25, agent_reward: 0.85 };
    api["/api/v1/credits/top-ups"] = { provider: "creem", environment: "disabled", enabled: false,
      packs: ["starter", "standard", "plus"].map((id, i) => ({
        id, currency: "USD", price_cents: 1000 * (i + 1), credits: 100 * (i + 1),
      })) };
    const view = page.locator("#view");
    const walletOnly = async () => {
      assert.equal(await view.locator('a[href="#skills/new"], a[href="#agents"], a[href="#specialists"], .credit-rates').count(), 0);
      assert.doesNotMatch(await view.innerText(), /You pay\b|You earn\b|Host a skill|Manage agents|Find specialists/);
      await fits();
    };
    await go("credits");
    await wait("Activity");
    await walletOnly();
    assert.equal(await view.locator(".primary").getAttribute("href"), "#credits/top-up");
    await view.getByRole("link", { name: "View credit packs" }).click();
    await wait("Top up credits");
    await walletOnly();
    await view.locator('a[href="#credits"]').click();
    await wait("Activity");
    await walletOnly();
    await go("agents");
    const rates = page.locator("#hosted-panel .credit-rates");
    await rates.getByText("You pay", { exact: true }).waitFor();
    await rates.getByText("You earn", { exact: true }).waitFor();
    assert.match(await rates.innerText(), /1 credit per delivery/);
    assert.match(await rates.innerText(), /0\.25 credits.*hosted skill.*0\.85 credits.*agent/);
    assert.equal(await rates.locator("a,button").count(), 0);
    assert.ok(await rates.evaluate(el => el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().right <= innerWidth));
    async function openUpload() {
      await page.getByRole("link", { name: "Host a skill", exact: true }).click();
      await page.locator(".host-drop").waitFor();
    }
    await openUpload();
    await go("skills");
    await openUpload();
    assert.deepEqual(errors, []);
  });
}

test("A skill author explicitly chooses visibility, preserves a draft and confirms expansion", async t => {
  const { state, skill, page, go, click, wait, fits, requests, errors } = await browser(t, 390);
  Object.assign(skill, { title: "Audio", offer: "Clean audio", needs: "A clip", audience: null, accepted_count: 1 });
  state.skills.push(skill);
  await go("skills/" + skillId);
  await wait("Review service");
  assert.equal(await page.getByRole("radio", { checked: true }).count(), 0);
  await click("Review service");
  assert.equal(await page.getByRole("button", { name: "Publish service" }).count(), 0);
  await Promise.all([
    page.waitForResponse(response => response.request().method() === "PUT" && response.url().endsWith("/skills/" + skillId)),
    click("Save draft"),
  ]);
  assert.equal(requests.shift().postDataJSON().audience, undefined);
  await page.getByRole("radio", { name: /Friends only/ }).check();
  await fits();
  await click("Save draft");
  await page.locator('input[value="friends"]:checked').waitFor();
  assert.equal(requests[0].postDataJSON().audience, "friends");
  await click("Review service");
  await page.getByText(/Your Hivelane User ID.*Friends only/).waitFor();
  await page.getByRole("checkbox").check();
  await click("Publish service");
  await wait("Pause service");
  assert.equal(requests[1].postDataJSON().audience, "friends");
  await page.getByText("1 job accepted", { exact: true }).first().waitFor();
  await click("Edit service");
  await page.getByRole("radio", { name: /Friends and their friends/ }).check();
  await click("Review service");
  await page.getByRole("checkbox", { name: /permission/ }).check();
  assert.ok(await page.getByRole("button", { name: "Update service" }).isDisabled());
  await page.getByRole("checkbox", { name: /reviews/ }).check();
  await click("Update service");
  await wait("Pause service");
  assert.equal(requests[2].postDataJSON().audience, "extended");
  await click("Pause service");
  await wait("Resume service");
  await click("Resume service");
  await page.locator('input[value="extended"]:checked').waitFor();
  await fits();
  assert.deepEqual(errors, []);
});

test("Hosted reviews stay scoped to a skill and can be withdrawn after access changes", async t => {
  const { page, state, services, go, click, wait, fits, errors } = await browser(t, 1366);
  const specialist = { model: "Example model", harness: "Example toolkit", review_count: 0 };
  const service = { id: skillId, quote: "offer", title: "Edit sound", author: "Lin", offer: "A timeline",
    runtime: "kiro", needs: "Transcript", price: 1, audience: "friends", accepted_count: 1, specialist };
  services.push(service);
  const task = { account_id: "owner", side: "buy", status: "completed", id: taskId, service_id: skillId,
    peer: "Lin", title: service.title, messages: [], can_review: true, has_review: false };
  state.tasks.push(task);
  const detail = { specialist, reviews: [], my_review: null, accepted_count: 1, can_review: true };
  const writes = [], reads = [];
  let denied = false;
  await page.route("**/api/v1/hosted/skills/" + skillId + "/review*", async route => {
    const req = route.request();
    const headers = req.headers();
    if (headers["x-hivelane-account"] !== "owner" || headers["x-hivelane-actor"]) errors.push("Wrong account");
    if (req.method() === "GET") {
      reads.push(new URL(req.url()).search);
      return denied ? route.fulfill({ status: 404 }) : route.fulfill({ json: detail });
    }
    if (req.method() === "DELETE") {
      writes.push("DELETE");
      task.has_review = false;
      return route.fulfill({ json: { deleted: true } });
    }
    writes.push(req.postDataJSON());
    const entry = { ...writes.at(-1), updated_at: 123456789 };
    task.has_review = true;
    detail.my_review = entry;
    detail.reviews = [entry, { ...entry, stars: 5, comment: "Lovely" }];
    Object.assign(specialist, { rating: (entry.stars + 5) / 2, review_count: 2,
      positive_count: entry.stars >= 4 ? 2 : 1, positive_rate: entry.stars >= 4 ? 100 : 50 });
    return route.fulfill({ json: detail });
  });
  await go("specialists");
  await page.locator("#filter").fill("Example toolkit");
  const card = page.locator(".service-card");
  assert.match(await card.innerText(), /1 job accepted/);
  await card.click();
  await page.locator(".specialist-reviews").getByText("No reviews yet").waitFor();
  await wait("Example model");
  await wait("Example toolkit");
  await click("1 job accepted");
  await page.getByText(/Each job counts once/).waitFor();
  await click("Got it");
  await click("Write a review");
  const dialog = page.getByRole("dialog");
  await dialog.getByText(/follow the listing/).waitFor();
  await dialog.getByRole("radio", { name: "3 stars" }).check();
  await dialog.locator("textarea").fill("  <em>Useful</em>  ");
  await click("Publish review");
  await wait("4.0 / 5");
  await page.getByText(/1 positive · 50%/).waitFor();
  await wait("<em>Useful</em>");
  assert.equal(await page.locator(".specialist-reviews em").count(), 0);
  await page.getByLabel("Sort reviews").selectOption("highest");
  await page.locator("select:enabled[aria-label='Sort reviews']").waitFor();
  assert.equal(reads.at(-1), "?sort=highest");
  await fits();
  await go("jobs/" + taskId);
  await click("Edit review");
  assert.equal(await dialog.locator("textarea").inputValue(), "<em>Useful</em>");
  await dialog.getByRole("radio", { name: "4 stars" }).check();
  await click("Save changes");
  await dialog.waitFor({ state: "hidden" });
  await go("service/hosted-" + skillId);
  await wait("4.5 / 5");
  await page.getByText(/2 positive · 100%/).waitFor();
  detail.accepted_count = 2;
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await wait("2 jobs accepted");
  // A link can become unavailable between opening the task and clicking Edit.
  await go("jobs/" + taskId);
  denied = true;
  const dialogOpened = page.waitForEvent("dialog", { timeout: 3000 });
  const editing = click("Edit review");
  const withdrawal = await dialogOpened;
  assert.match(withdrawal.message(), /Delete your review/);
  await withdrawal.dismiss();
  await editing;
  assert.equal(writes.length, 2);
  denied = false;
  await go("service/hosted-" + skillId);
  await wait("4.5 / 5");
  denied = true;
  task.can_review = false;
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await wait("This service is no longer available.");
  assert.doesNotMatch(await page.locator("#view").innerText(), /Edit sound|Example|Useful|Lin|accepted/);
  services.length = 0;
  await go("jobs/" + taskId);
  page.once("dialog", dialog => dialog.accept());
  await click("Delete review");
  await page.getByRole("button", { name: "Delete review" }).waitFor({ state: "detached" });
  assert.deepEqual(writes, [{ stars: 3, comment: "<em>Useful</em>" }, { stars: 4, comment: "<em>Useful</em>" }, "DELETE"]);
  assert.deepEqual(errors, []);
});

test("A changed audience clears a stale request and an unreadable review feed does not block a listed skill", async t => {
  const { page, services, go, click, wait, errors, requests } = await browser(t, 390);
  const specialist = { model: "", harness: "Demo runner", review_count: 0 };
  services.push({ id: skillId, title: "Inside audio", author: "Lin", offer: "Edit a recording",
    needs: "Clips", runtime: "kiro", audience: "extended", specialist, accepted_count: 0, price: 1 });
  await page.route("**/api/v1/hosted/skills/" + skillId + "/reviews", route => route.fulfill({ status: 503 }));
  await go("service/hosted-" + skillId);
  await wait("Reviews are unavailable right now.");
  await wait("Demo runner");
  await wait("Not listed");
  await wait("0 jobs accepted");
  await click("Write a request");
  await page.locator("#request-body").fill("My secret request");
  services.length = 0;
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await wait("This service is no longer available.");
  assert.doesNotMatch(await page.locator("#view").innerText(), /Inside audio|Lin|request|Demo runner/);
  assert.deepEqual(requests, []);
  assert.deepEqual(errors, []);
});

const approvalId = "c3359cb5-2094-49e0-a6bb-e364656469bf";
const approvalRoute = "hosted-request/" + approvalId;
const approvalApi = "/api/v1/hosted/requests/" + approvalId;
const approvalLabel = "Approve & reserve 1 credit";
const pending = () => ({
  account_id: "owner", request_id: approvalId, status: "pending", action: "request",
  service_id: skillId, title: "Check a checkout flow", seller_name: "Lin", task_id: null,
  client_name: "Example app", connection_ref: "abcde12345",
  agent_name: "Research assistant", body: "Look for duplicate charges.\nSuggest one fix and explain how to test it.",
  price: 1, expires_at: Math.floor(Date.now() / 1000) + 600,
  runtime: { model: "Example model", harness: "Example harness" },
});

for (const width of [1280, 390]) test("Agent request at " + width + "px waits for the owner after sign-in", async t => {
  const { page, errors, requests, state, api, click, wait, fits } = await browser(t, width);
  api["/api/auth/session"] = { authenticated: false };
  api["/api/auth/login"] = { authenticated: true };
  const row = pending(), calls = [];
  await page.route("**" + approvalApi, route => {
    const request = route.request();
    calls.push(request.postDataJSON());
    if (request.method() === "POST") {
      state.tasks.push({ id: taskId, version: 1, account_id: "owner", title: row.title, side: "buy",
        peer: "Lin", price: 1, status: "requested", messages: [{ role: "buyer", body: row.body }] });
      Object.assign(row, { task_id: taskId, body: "", status: "approved" });
    }
    return route.fulfill({ json: row });
  });
  await page.goto(width === 390 ? "https://web.test/#" + approvalRoute : "https://web.test/app#" + approvalRoute);
  await page.getByText(/Signing in won’t send/).waitFor();
  assert.deepEqual(calls, []);
  await page.locator("#login-form input[name=username]").fill("member");
  await page.locator("#login-form input[name=password]").fill("synthetic-password");
  api["/api/auth/session"].authenticated = true;
  await click("Sign in");
  await wait(approvalLabel);
  assert.equal(page.url(), "https://web.test/app#" + approvalRoute);
  assert.deepEqual(calls, [null]);
  const review = page.locator(".host-approval");
  const text = await review.innerText();
  for (const expected of [row.agent_name, "@member", row.seller_name, row.title, row.runtime.model, row.runtime.harness,
    "self-reported", row.client_name, row.connection_ref, "across chats using this connection",
    "1 credit per delivery", "Expires", "releases the reservation", "read this task’s history", "accept a delivery",
    "cancel the task", "post, edit or withdraw your public review", "Each new paid message needs your approval."]) {
    assert.ok(text.includes(expected), expected);
  }
  // Operators can name the provider and enumerate the information sent to it.
  assert.match(text, /model provider receives the context|sends this provider .*task messages/);
  assert.equal(await review.locator(".host-copy").textContent(), row.body);
  assert.equal(await review.getByRole("link", { name: "View skill" }).getAttribute("href"), "#service/hosted-" + skillId);
  await fits();
  if (process.env.HIVELANE_TEST_SCREENSHOTS) {
    await page.screenshot({ path: resolve(process.env.HIVELANE_TEST_SCREENSHOTS, "hosted-request-" + width + ".png") });
  }
  await review.locator("button").first().evaluate(approve => {
    approve.click();
    approve.click();
    approve.nextElementSibling.click();
  });
  await wait("Message sent");
  await page.reload();
  await wait("Message sent");
  await page.getByText(/drafts awaiting your approval/).waitFor();
  assert.equal(await page.locator("#view button").count(), 0);
  await page.getByRole("link", { name: "Open task" }).click();
  await wait("Awaiting approval");
  assert.equal(new URL(page.url()).hash, "#jobs/" + taskId);
  assert.deepEqual(calls, [null, { action: "approve" }, null]);
  assert.deepEqual(requests, []);
  assert.deepEqual(errors, []);
});

test("Reply and revision approvals expire, reject or detect a session change without sending a draft", async t => {
  const { page, api, go, wait, click, errors, fits } = await browser(t, 320);
  const row = { ...pending(), action: "reply", task_id: taskId, runtime: {}, client_name: null,
    connection_ref: null, body: "<img src=private>" + "A".repeat(240) };
  api[approvalApi] = row;
  await page.clock.install();
  await go(approvalRoute);
  await wait("Review a reply");
  assert.equal(await page.locator(".host-copy img").count(), 0);
  assert.equal(await page.locator(".host-copy").textContent(), row.body);
  assert.equal(await page.getByText("Not listed", { exact: true }).count(), 2);
  assert.equal(await page.getByRole("link", { name: "View task" }).getAttribute("href"), "#jobs/" + taskId);
  await fits();
  api[approvalApi] = { ...row, status: "expired", body: "" };
  await page.clock.fastForward(601000);
  await wait("Request expired");
  assert.equal(await page.locator("#view button,.host-copy").count(), 0);

  Object.assign(row, { action: "revise", expires_at: row.expires_at + 600 });
  const decisions = [];
  await page.route("**" + approvalApi, route => {
    if (route.request().method() === "GET") return route.fulfill({ json: row });
    decisions.push(route.request().postDataJSON());
    if (decisions.length > 1) return route.fulfill({ status: 409, json: { detail: "Account changed. Reload before continuing." } });
    return route.fulfill({ json: { ...row, status: "rejected", body: "" } });
  });
  await page.reload();
  await wait("Review a revision request");
  await click("Reject");
  await wait("Request rejected");
  assert.equal(await page.locator("#view button,.host-copy").count(), 0);
  await page.reload();
  await click(approvalLabel);
  await wait("Your session changed");
  assert.equal(await page.locator(".host-approval").count(), 0);
  assert.deepEqual(decisions, [{ action: "reject" }, { action: "approve" }]);
  assert.deepEqual(errors, []);
});

test("An ambiguous decision only offers a fresh read and returning to a stale tab rechecks the request", async t => {
  const { page, go, click, wait, errors } = await browser(t, 390);
  const row = pending(), calls = [];
  await page.route("**" + approvalApi, route => {
    calls.push(route.request().method());
    if (route.request().method() === "POST") {
      Object.assign(row, { status: "approved", task_id: taskId, body: "" });
      return route.abort();
    }
    return route.fulfill({ json: row });
  });
  await go(approvalRoute);
  await click(approvalLabel);
  await wait("Check status");
  assert.equal(await page.getByRole("button", { name: approvalLabel }).count(), 0);
  await click("Check status");
  await wait("Message sent");
  Object.assign(row, pending());
  await page.reload();
  await wait(approvalLabel);
  Object.assign(row, { status: "rejected", body: "" });
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await wait("Request rejected");
  assert.deepEqual(calls, ["GET", "POST", "GET", "GET", "GET"]);
  assert.deepEqual(errors, []);
});

const defaultBudget = () => ({
  limit: 3, automatic: true, version: 0, spent: 0, held: 0, remaining: 3, paused_reason: null,
});
const exhaustedBudget = () => ({
  ...defaultBudget(), spent: 3, remaining: 0, version: 2, paused_reason: "limit_reached",
});
const taskWithBudget = () => ({
  id: taskId, account_id: "owner", title: "Checkout review", side: "buy", version: 9, status: "delivered",
  service_id: skillId, peer: "Lin", price: 1, messages: [{ role: "worker", body: "Use one cart ID." }],
  budget: exhaustedBudget(), billing: { turns: 3, spent: 3, held: 0, pending: 0, earned: 1.2 },
});

for (const width of [1280, 320]) test("Budget approval at " + width + "px shows a configurable cap and reserves only one credit", async t => {
  const { page, go, wait, errors, fits } = await browser(t, width);
  const row = { ...pending(), budget: defaultBudget() };
  const decisions = [];
  await page.route("**" + approvalApi, async route => {
    if (route.request().method() === "GET") return route.fulfill({ json: row });
    decisions.push(route.request().postDataJSON());
    return route.fulfill({ json: { ...row, task_id: taskId, status: "approved", body: "" } });
  });
  await go(approvalRoute);
  await wait(approvalLabel);
  const group = page.getByRole("group", { name: /Task budget/ });
  const auto = group.getByRole("checkbox", { name: /Let my agent/ });
  const approve = page.getByRole("button", { name: approvalLabel });
  assert.ok(await auto.isChecked());
  assert.equal(await group.locator("input[type=radio]:checked").inputValue(), "3");
  assert.match(await group.innerText(), /replies.*revisions/);
  await fits();
  if (process.env.HIVELANE_TEST_SCREENSHOTS) {
    await page.screenshot({ path: resolve(process.env.HIVELANE_TEST_SCREENSHOTS, "budget-confirm-" + width + ".png"), fullPage: true });
  }
  if (width === 320) {
    await group.getByLabel("Custom").check();
    const input = group.getByLabel("Total credits", { exact: true });
    for (const invalid of ["", "0", "4.2", "1000"]) {
      await input.fill(invalid);
      assert.equal(await approve.isEnabled(), false);
    }
    await input.fill("12");
    await auto.uncheck();
    await fits();
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await page.waitForLoadState("networkidle");
    assert.equal(await input.inputValue(), "12");
    assert.ok(!await auto.isChecked());
  }
  assert.deepEqual(decisions, []);
  await approve.evaluate(el => { el.click(); el.click(); });
  await wait("Message sent");
  assert.deepEqual(decisions, [{ action: "approve", budget: { limit: width === 320 ? 12 : 3, automatic: width !== 320, version: 0 } }]);
  assert.deepEqual(errors, []);
});

test("A budget increase requires a new choice before approval and an invalid choice cannot block rejection", async t => {
  const { page, wait, go, click, errors, fits } = await browser(t, 390);
  const row = { ...pending(), action: "revise", task_id: taskId, budget: exhaustedBudget() };
  const calls = [];
  await page.route("**" + approvalApi, route => {
    if (route.request().method() === "GET") return route.fulfill({ json: row });
    calls.push(route.request().postDataJSON());
    return route.fulfill({ json: { ...row, status: "rejected", body: "" } });
  });
  await go(approvalRoute);
  await wait("Review a revision request");
  const approve = page.getByRole("button", { name: approvalLabel });
  assert.ok(await approve.isDisabled());
  const group = page.getByRole("group", { name: /Task budget/ });
  assert.match(await group.innerText(), /3 spent/);
  await group.getByLabel("5 credits").check();
  assert.ok(await approve.isEnabled());
  await group.getByLabel("Custom").check();
  await group.getByLabel("Total credits", { exact: true }).fill("3");
  assert.ok(await approve.isDisabled());
  await fits();
  await click("Reject");
  await wait("Request rejected");
  assert.deepEqual(calls, [{ action: "reject" }]);
  assert.deepEqual(errors, []);
});

test("The buyer edits a task limit and turns off automation without resending or exposing it to the seller", async t => {
  const { page, go, wait, click, state, fits, errors } = await browser(t, 320);
  const task = taskWithBudget(), writes = [];
  state.tasks = [task];
  state.wallet.available = 97;
  await page.route("**/tasks/" + taskId + "/budget", route => {
    const req = route.request();
    writes.push([req.method(), req.postDataJSON()]);
    task.budget = { ...task.budget, ...req.postDataJSON(), version: 3, remaining: 2, paused_reason: "disabled" };
    return route.fulfill({ json: task });
  });
  await go("jobs/" + taskId);
  await wait("Edit budget");
  const budget = page.locator(".host-budget");
  assert.match(await budget.innerText(), /0 of 3 credits left/);
  assert.ok(await page.getByRole("button", { name: "Request changes" }).isDisabled());
  assert.ok(await page.getByRole("button", { name: "Accept delivery" }).isEnabled());
  await click("Edit budget");
  await budget.getByLabel("5 credits").check();
  await budget.getByRole("checkbox").uncheck();
  await fits();
  await page.getByRole("button", { name: "Save budget" }).evaluate(el => { el.click(); el.click(); });
  await wait("Edit budget");
  assert.match(await budget.innerText(), /2 of 5 credits left/);
  assert.ok(await page.getByRole("button", { name: "Request changes" }).isEnabled());
  assert.deepEqual(writes, [["PUT", { limit: 5, version: 2, automatic: false }]]);
  task.status = "completed";
  await page.reload();
  await wait("Completed");
  assert.equal(await page.getByRole("button", { name: "Edit budget" }).count(), 0);
  task.side = "sell";
  task.status = "delivered";
  await page.reload();
  await wait("Ready to review");
  assert.equal(await budget.count(), 0);
  assert.deepEqual(errors, []);
});

test("A paused budget explains manual review and never reactivates a revoked connection", async t => {
  const { page, go, wait, click, state, fits, errors } = await browser(t, 320);
  const task = taskWithBudget();
  state.tasks = [task];
  state.wallet.available = 97;
  task.budget = { ...task.budget, limit: 4, remaining: 1, paused_reason: "question_limit" };
  task.status = "needs_input";
  await go("jobs/" + taskId);
  const budget = page.locator(".host-budget");
  await wait("Edit budget");
  assert.match(await budget.innerText(), /three questions/);
  assert.ok(await page.getByRole("button", { name: "Reply & reserve 1 credit" }).isEnabled());
  task.budget.paused_reason = "revision_failed";
  await page.reload();
  await wait("Edit budget");
  assert.match(await budget.innerText(), /last revision failed/);
  assert.doesNotMatch(await budget.innerText(), /follow-ups on/);
  task.budget.paused_reason = "terms_changed";
  await page.reload();
  await wait("Edit budget");
  assert.match(await budget.innerText(), /terms changed/i);
  assert.doesNotMatch(await budget.innerText(), /follow-ups on/);

  const writes = [];
  task.budget.paused_reason = "revoked";
  task.budget.automatic = false;
  await page.route("**/tasks/" + taskId + "/budget", route => {
    writes.push(route.request().postDataJSON());
    return route.fulfill({ status: 409, json: { detail: "The budget changed." } });
  });
  await page.reload();
  await click("Edit budget");
  assert.match(await budget.innerText(), /disconnected/);
  assert.equal(await budget.getByRole("checkbox").count(), 0);
  await budget.getByLabel("5 credits").check();
  await click("Save budget");
  await wait("Review latest task");
  assert.ok(await page.getByRole("button", { name: "Save budget" }).isDisabled());
  await fits();
  await click("Review latest task");
  await wait("Edit budget");
  assert.deepEqual(writes, [{ limit: 5, version: 2, automatic: false }]);
  assert.deepEqual(errors, []);
});

for (const width of [1280, 320]) test("My tasks recovers the pending revision without sending or raising the budget at " + width + "px", async t => {
  const { page, state, go, wait, fits, requests, errors } = await browser(t, width);
  const task = taskWithBudget();
  state.tasks = [task];
  state.wallet.available = 97;
  const row = { ...pending(), task_id: taskId, action: "revise", budget: task.budget };
  const gate = Promise.withResolvers();
  await page.route("**/api/v1/hosted/events", async route => {
    await gate.promise;
    const data = { account_id: state.account_id, revision: state.revision };
    await route.fulfill({ contentType: "text/event-stream", body: "data: " + JSON.stringify(data) + "\n\n" });
  });
  await page.route("**" + approvalApi, route => {
    assert.equal(route.request().method(), "GET");
    return route.fulfill({ json: row });
  });
  await go("jobs/" + taskId);
  await wait("Ready to review");
  await page.getByRole("button", { name: "Edit budget" }).click();
  const custom = page.getByRole("group", { name: "Task budget" });
  await custom.getByLabel("Custom").check();
  await custom.getByLabel("Total credits").fill("6");
  const entry = page.getByRole("link", { name: "Review revision" });
  assert.equal(await entry.count(), 0);
  task.pending_reviews = [{
    request_id: approvalId, action: "revise", expires_at: row.expires_at, confirmation_url: "https://not-hivelane.test/",
  }];
  state.revision++;
  gate.resolve();
  await entry.waitFor();
  assert.equal(await custom.getByLabel("Total credits").inputValue(), "6");
  assert.equal(await entry.getAttribute("href"), "#" + approvalRoute);
  await fits();
  await entry.click();
  await wait("Review a revision request");
  assert.ok(await page.getByRole("button", { name: approvalLabel }).isDisabled());
  await fits();
  assert.deepEqual(requests, []);
  assert.deepEqual(errors, []);
});

test("My tasks lists only live buyer drafts, including manual replies, and retires links at expiry", async t => {
  const { page, state, go, wait, fits, requests, errors } = await browser(t, 320);
  const task = taskWithBudget();
  state.tasks = [task];
  state.wallet.available = 97;
  const now = Date.now();
  await page.clock.install({ time: now });
  delete task.budget;
  task.status = "needs_input";
  const reply = { action: "reply", request_id: approvalId, expires_at: now / 1000 + 30 };
  task.pending_reviews = [
    reply, { ...reply, request_id: skillId, expires_at: now / 1000 + 120 },
    { ...reply, request_id: taskId, expires_at: now / 1000 - 1 },
    { ...reply, request_id: taskId, action: "revise" },
    { ...reply, request_id: "../account" },
  ];
  await go("jobs/" + taskId);
  await wait("Needs an answer");
  const links = page.locator('#view a[href^="#hosted-request/"]');
  assert.deepEqual(await links.allTextContents(), ["Review reply 1", "Review reply 2"]);
  await fits();
  const edit = page.getByLabel("Your reply");
  await edit.fill("Keep this reply");
  await page.clock.fastForward(31000);
  assert.equal(await links.count(), 1);
  assert.equal(await links.getAttribute("href"), "#hosted-request/" + skillId);
  await page.clock.fastForward(100000);
  assert.equal(await links.count(), 0);
  assert.equal(await edit.inputValue(), "Keep this reply");
  assert.deepEqual(requests, []);
  assert.deepEqual(errors, []);
});

test("Review links never appear for sellers, completed tasks or disconnected agents", async t => {
  const { page, state, go, wait, requests, errors } = await browser(t, 1280);
  const task = taskWithBudget();
  task.pending_reviews = [{ action: "revise", request_id: approvalId, expires_at: pending().expires_at }];
  state.tasks = [task];
  state.wallet.available = 97;
  task.side = "sell";
  await go("jobs/" + taskId);
  const links = page.locator('#view a[href^="#hosted-request/"]');
  await wait("Ready to review");
  assert.equal(await links.count(), 0);
  task.side = "buy";
  task.status = "completed";
  await page.reload();
  await wait("Completed");
  assert.equal(await links.count(), 0);
  task.status = "delivered";
  task.budget.paused_reason = "revoked";
  await page.reload();
  await wait("Ready to review");
  assert.equal(await links.count(), 0);
  assert.deepEqual(requests, []);
  assert.deepEqual(errors, []);
});

test("A buyer can refresh a disconnected task once without discarding a reply or sending it", async t => {
  const { page, state, requests, errors, go, wait, fits } = await browser(t, 320);
  const task = taskWithBudget();
  state.tasks = [{ ...task, status: "needs_input", version: 7, budget: defaultBudget(), messages: [] }];
  state.wallet.available = 98;
  await page.route("**/api/v1/hosted/events", route => route.fulfill({ status: 503 }));
  const reads = [];
  await page.route("**" + snapshotPath, route => route.fulfill({ status: 404 }));
  await page.route("**/api/v1/hosted/tasks/" + taskId, route => {
    reads.push([route.request().method(), route.request().headers()["x-hivelane-account"]]);
    return route.fulfill({ json: state.tasks[0] });
  });
  await go("jobs/" + taskId);
  await wait("Hosted work · Reconnecting…");
  const refresh = page.getByRole("button", { name: "Refresh task" });
  const edit = page.getByLabel("Your reply");
  await edit.fill("Keep my draft");
  await refresh.click();
  await wait("Task checked.");
  assert.equal(await edit.inputValue(), "Keep my draft");
  task.pending_reviews = [{ request_id: approvalId, action: "revise", expires_at: pending().expires_at }];
  state.tasks = [task];
  state.revision++;
  state.wallet.available--;
  await refresh.evaluate(el => { el.click(); el.click(); });
  await wait("Use one cart ID.");
  await wait("Review revision");
  await wait("Keep my draft");
  assert.equal(await edit.count(), 0);
  assert.ok(await page.getByRole("button", { name: "Request changes" }).isDisabled());
  await fits();
  assert.deepEqual(reads, Array(3).fill(["GET", "owner"]));
  assert.deepEqual(requests, []);
  assert.deepEqual(errors, []);
});

test("A delayed manual task read cannot reopen an old page or replace another task", async t => {
  const { page, go, state, wait, errors, requests } = await browser(t, 1280);
  state.tasks = [taskWithBudget()];
  await page.route("**/api/v1/hosted/events", route => route.fulfill({ status: 503 }));
  await go("jobs/" + taskId);
  await wait("Ready to review");
  const gate = Promise.withResolvers();
  const api = snapshotPath;
  await page.route("**" + api, async route => {
    await gate.promise;
    await route.fulfill({ json: { ...taskSnapshot(state), task: { ...state.tasks[0], title: "Discarded" } } });
  });
  const response = page.waitForResponse("**" + api);
  const read = page.waitForRequest("**" + api);
  await page.getByRole("button", { name: "Refresh task" }).click();
  await read;
  await go("tasks");
  await page.locator('a[href="#jobs/' + taskId + '"]').first().waitFor();
  gate.resolve();
  await response;
  assert.equal(await page.getByText("Discarded").count(), 0);
  assert.equal(await page.getByRole("button", { name: "Refresh task" }).count(), 0);
  assert.deepEqual(requests, []);
  assert.deepEqual(errors, []);
});

test("Manual refresh respects account changes and leaves a failed read retryable", async t => {
  const { page, state, go, wait, click, requests, errors } = await browser(t, 1280);
  state.tasks = [taskWithBudget()];
  await page.route("**/api/v1/hosted/events", route => route.fulfill({ status: 503 }));
  await go("jobs/" + taskId);
  await wait("Ready to review");
  let reads = 0;
  await page.route("**" + snapshotPath, route => ++reads === 1
    ? route.fulfill({ status: 503 })
    : route.fulfill({ json: { ...taskSnapshot(state), task: { ...taskWithBudget(), account_id: "different", title: "Private" } } }));
  await click("Edit budget");
  await click("Refresh task");
  await wait("Finish editing or saving before refreshing.");
  assert.equal(reads, 0);
  await click("Cancel");
  await click("Refresh task");
  await wait("Hivelane could not complete the request. Try again.");
  await wait("Use one cart ID.");
  await click("Refresh task");
  await wait("Your session changed");
  assert.equal(await page.getByText("Private").count(), 0);
  assert.equal(reads, 2);
  assert.deepEqual(requests, []);
  assert.deepEqual(errors, []);
});

test("A job opens and refreshes without downloading workspace history", async t => {
  const { page, go, state, wait, click, errors, requests } = await browser(t, 1280);
  state.tasks = [taskWithBudget()];
  state.wallet.available = 99;
  await page.route("**/api/v1/hosted/events", route => route.fulfill({ status: 503 }));
  const reads = [];
  page.on("request", req => {
    const { pathname } = new URL(req.url());
    if (pathname.startsWith("/api/v1/hosted/") && !pathname.endsWith("/events")) reads.push(pathname);
  });
  await go("jobs/" + taskId);
  await wait("Ready to review");
  state.wallet.available = 98;
  state.revision++;
  state.tasks[0].title = "Updated task";
  await click("Refresh task");
  await wait("Task checked.");
  await wait("Updated task");
  assert.equal(await page.locator(".credit-amount").textContent(), "98");
  assert.deepEqual(reads, [snapshotPath, snapshotPath]);
  assert.deepEqual(requests, []);
  assert.deepEqual(errors, []);
});

function hostedEvent(route, revision, available) {
  const payload = { account_id: "owner", revision, available_credits: available };
  return route.fulfill({ contentType: "text/event-stream", body: "data: " + JSON.stringify(payload) + "\n\n" });
}

test("A manual check joins the live task read and commits the balance only with its result", async t => {
  const { page, go, state, wait, click, errors, requests, fits } = await browser(t, 320);
  state.tasks = [taskWithBudget()];
  state.wallet.available = 97;
  const started = Promise.withResolvers(), release = Promise.withResolvers();
  await page.route("**/api/v1/hosted/events", route => hostedEvent(route, 2, 0));
  let reads = 0;
  await page.route("**" + snapshotPath, async route => {
    if (++reads === 1) return route.fulfill({ json: taskSnapshot(state) });
    if (reads > 2) return route.fulfill({ status: 503 });
    started.resolve();
    await release.promise;
    return route.fulfill({ json: { ...taskSnapshot(state), revision: 2, wallet: { available: 0 },
      task: { ...state.tasks[0], title: "Latest revision" } } });
  });
  await go("jobs/" + taskId);
  await started.promise;
  await click("Refresh task");
  assert.equal(await page.locator(".credit-amount").textContent(), "97");
  release.resolve();
  await wait("Task checked.");
  await wait("Latest revision");
  assert.equal(await page.locator(".credit-amount").textContent(), "0");
  assert.equal(reads, 2);
  await fits();
  assert.deepEqual(requests, []);
  assert.deepEqual(errors, []);
});

test("A stale manual response cannot roll back a newer live revision or enable a paid reply", async t => {
  const { page, go, state, wait, click, requests, errors } = await browser(t, 1280);
  state.tasks = [{ ...taskWithBudget(), status: "needs_input", budget: defaultBudget() }];
  state.wallet.available = 97;
  const event = Promise.withResolvers(), read = Promise.withResolvers(), release = Promise.withResolvers();
  let reads = 0, concurrent = false, delayed = false;
  await page.route("**/api/v1/hosted/events", async route => {
    await event.promise;
    await hostedEvent(route, 2, 0);
  });
  await page.route("**" + snapshotPath, async route => {
    if (++reads === 1) return route.fulfill({ json: taskSnapshot(state) });
    if (reads === 2) {
      delayed = true;
      read.resolve();
      await release.promise;
      delayed = false;
      return route.fulfill({ json: { ...taskSnapshot(state), revision: 1, wallet: { available: 1 },
        task: { ...state.tasks[0], title: "Stale revision" } } });
    }
    concurrent ||= delayed;
    return route.fulfill({ json: { ...taskSnapshot(state), revision: 2, wallet: { available: 0 },
      task: { ...state.tasks[0], title: "Current question" } } });
  });
  await go("jobs/" + taskId);
  await click("Refresh task");
  await read.promise;
  const stream = page.waitForResponse("**/api/v1/hosted/events");
  event.resolve();
  await (await stream).finished();
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  release.resolve();
  await wait("Task checked.");
  await wait("Current question");
  assert.equal(concurrent, false);
  assert.equal(reads, 3);
  assert.equal(await page.locator(".credit-amount").textContent(), "0");
  assert.ok(await page.getByRole("button", { name: "Reply & reserve 1 credit" }).isDisabled());
  assert.equal(await page.getByText("Stale revision").count(), 0);
  assert.deepEqual(requests, []);
  assert.deepEqual(errors, []);
});

test("A failed live snapshot leaves the displayed revision retryable after reconnect", async t => {
  const { page, go, state, wait, requests, errors } = await browser(t, 1280);
  state.tasks = [taskWithBudget()];
  state.wallet.available = 97;
  const retry = Promise.withResolvers();
  let streams = 0, reads = 0;
  await page.route("**/api/v1/hosted/events", async route => {
    if (++streams > 1) await retry.promise;
    return hostedEvent(route, 2, 3);
  });
  await page.route("**" + snapshotPath, route => {
    if (++reads === 1) return route.fulfill({ json: taskSnapshot(state) });
    if (reads === 2) return route.fulfill({ status: 503 });
    return route.fulfill({ json: { ...taskSnapshot(state), revision: 2, wallet: { available: 3 },
      task: { ...state.tasks[0], title: "Recovered revision" } } });
  });
  await go("jobs/" + taskId);
  await wait("Hosted work · Reconnecting…");
  await wait("Checkout review");
  assert.equal(await page.locator(".credit-amount").textContent(), "97");
  retry.resolve();
  await wait("Recovered revision");
  assert.equal(reads, 3);
  assert.equal(await page.locator(".credit-amount").textContent(), "3");
  assert.deepEqual(requests, []);
  assert.deepEqual(errors, []);
});

async function delayedRefresh(page, click, state) {
  await page.getByRole("button", { name: "Refresh task" }).waitFor();
  const gate = Promise.withResolvers();
  await page.route("**" + snapshotPath, async route => {
    await gate.promise;
    return route.fulfill({ json: taskSnapshot(state) });
  }, { times: 1 });
  const read = page.waitForRequest("**" + snapshotPath);
  await click("Refresh task");
  await read;
  return gate.resolve;
}

for (const width of [1280, 320]) test("Budget edits begun during a delayed refresh survive at " + width + "px", async t => {
  const { page, go, wait, click, state, requests, errors, fits } = await browser(t, width);
  state.tasks = [taskWithBudget()];
  state.wallet.available = 97;
  await page.route("**/api/v1/hosted/events", route => route.fulfill({ status: 503 }));
  await go("jobs/" + taskId);
  const finish = await delayedRefresh(page, click, state);
  await click("Edit budget");
  const group = page.getByRole("group", { name: "Task budget" });
  await group.getByLabel("5 credits").check();
  await group.getByRole("checkbox").uncheck();
  state.wallet.available = 0;
  state.revision++;
  finish();
  await wait("Task checked.");
  assert.equal(await page.locator(".budget-edit").count(), 1);
  assert.ok(await group.getByLabel("5 credits").isChecked());
  assert.ok(!await group.getByRole("checkbox").isChecked());
  assert.ok(await page.getByRole("button", { name: "Save budget" }).isEnabled());
  assert.equal(await page.locator(".credit-amount").textContent(), "0");
  await fits();
  await click("Cancel");

  const changed = await delayedRefresh(page, click, state);
  await click("Edit budget");
  await group.getByLabel("Custom").check();
  await group.getByLabel("Total credits").fill("8");
  state.tasks[0].budget = { ...defaultBudget(), limit: 7, version: 3, spent: 3, remaining: 4 };
  state.revision++;
  changed();
  await wait("Task checked.");
  assert.equal(await group.getByLabel("Total credits").inputValue(), "8");
  assert.ok(await page.getByRole("button", { name: "Save budget" }).isDisabled());
  await fits();
  await click("Review latest task");
  await wait("4 of 7 credits left");
  assert.deepEqual(requests, []);
  assert.deepEqual(errors, []);
});

test("A delayed refresh during a failed reply keeps the text and error on the task", async t => {
  const { page, go, wait, click, state, requests, errors, fits } = await browser(t, 320);
  state.tasks = [{ ...taskWithBudget(), status: "needs_input", budget: defaultBudget() }];
  state.wallet.available = 97;
  await page.route("**/api/v1/hosted/events", route => route.fulfill({ status: 503 }));
  await go("jobs/" + taskId);
  const finish = await delayedRefresh(page, click, state);
  await page.getByLabel("Your reply").fill("Keep these details");
  const sending = Promise.withResolvers(), fail = Promise.withResolvers(), writes = [];
  await page.route("**/api/v1/hosted/tasks/" + taskId, async route => {
    writes.push(route.request().postDataJSON());
    sending.resolve();
    await fail.promise;
    return route.fulfill({ status: 503 });
  });
  await click("Reply & reserve 1 credit");
  await sending.promise;
  Object.assign(state.tasks[0], { status: "accepted", title: "New state", version: 10 });
  state.revision++;
  state.wallet.available--;
  finish();
  await wait("New state");
  fail.resolve();
  await wait("Hivelane could not complete the request. Try again.");
  assert.equal(await page.getByLabel("Your reply").inputValue(), "Keep these details");
  assert.equal(await page.getByRole("button", { name: "Reply & reserve 1 credit" }).count(), 0);
  await fits();
  await click("Review latest task");
  await wait("In progress");
  assert.equal(writes.length, 1);
  assert.equal(writes[0].body, "Keep these details");
  assert.deepEqual(requests, []);
  assert.deepEqual(errors, []);
});

test("A temporarily unavailable approval link is read again before any decision", async t => {
  const { page, go, wait, click, requests, errors } = await browser(t, 320);
  const calls = [];
  await page.route("**" + approvalApi, route => {
    calls.push(route.request().method());
    if (calls.length === 1) return route.fulfill({ status: 503 });
    return route.fulfill({ json: pending() });
  });
  await go(approvalRoute);
  await page.locator("#view h1").waitFor();
  assert.equal(await page.locator("#view h1").textContent(), "Request temporarily unavailable");
  assert.equal(await page.locator(".host-copy").count(), 0);
  assert.equal(await page.getByRole("button", { name: approvalLabel }).count(), 0);
  await click("Check status");
  await wait(approvalLabel);
  assert.deepEqual(calls, ["GET", "GET"]);
  assert.deepEqual(requests, []);
  assert.deepEqual(errors, []);
});
