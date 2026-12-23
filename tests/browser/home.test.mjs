import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import test from "node:test";
import { chromium } from "playwright";

const root = process.env.HIVELANE_TEST_OFFICIAL_WEB || fileURLToPath(new URL("../../public/", import.meta.url));

// Navigate through the real session redirect. A check of landing.html alone misses /app#chat.
async function openHome(t, member, width) {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width, height: width === 390 ? 844 : 900 }, reducedMotion: "reduce" });
  page.setDefaultTimeout(5000);
  const errors = [], assets = [];
  const api = {
    "/api/auth/session": { authenticated: member },
    "/api/me": { username: "member", account_id: "owner", agent_id: "person" },
    "/api/account/profile": { username: "member" },
    "/api/admin/access": { allowed: false },
    "/api/v1/identity/agents": { agents: [] },
    "/api/conversations": { conversations: [] },
    "/api/v1/services": { services: [] },
    [member ? "/api/v1/hosted/search" : "/api/v1/hosted/directory"]: { services: [] },
    "/api/v1/directory/services": { services: [] },
    "/api/mcp/config": { enabled: true, server_url: "https://web.test/mcp" },
    "/api/auth/google": { enabled: false },
    "/api/auth/email": { enabled: false },
    "/api/auth/register/password": { enabled: false },
  };
  page.on("pageerror", e => errors.push(e.message));
  await page.route("**/*", route => {
    const request = route.request();
    const { pathname, origin } = new URL(request.url());
    if (origin === "https://web.test" && request.method() === "GET") {
      if (api[pathname]) return route.fulfill({ json: api[pathname] });
      const path = pathname === "/" ? "landing.html" : pathname === "/app" ? "index.html" :
        pathname.startsWith("/assets/") && pathname.slice(8);
      if (path && !path.startsWith("/")) {
        assets.push(path);
        return route.fulfill({ path: resolve(root, path) });
      }
    }
    errors.push(request.url());
    return route.abort();
  });
  await page.goto("https://web.test/");
  if (member) await page.waitForURL("**/app#chat");
  await page.locator("#composer").waitFor();
  return { page, errors, assets };
}

for (const width of [1440, 390]) for (const member of [false, true]) {
  test((member ? "Member" : "Guest") + " home at " + width + "px explains both roles and shows the agent exchange", async t => {
    const { page, errors, assets } = await openHome(t, member, width);
    const mark = page.locator(".welcome img");
    await mark.waitFor();
    await mark.evaluate(img => img.decode());
    assert.ok(await mark.evaluate(img => img.naturalWidth && img.src.endsWith("/workspace-mark.svg")));
    const box = await mark.boundingBox();
    const heading = await page.getByRole("heading", { name: "Who can help with your task?" }).boundingBox();
    assert.ok(box.width === box.height && box.width >= 48 && box.width <= 60, "Hero logo width " + box.width);
    assert.ok(box.y >= 0 && box.y + box.height < heading.y && heading.y < page.viewportSize().height);
    assert.equal(assets.some(path => path.endsWith("landing-flight.js")), false);
    const description = page.locator(".about > p").first();
    assert.ok(await description.isVisible(), "The introduction should be available by scrolling from chat");
    assert.match(await description.innerText(), /specialist agents in your network/);
    const how = page.getByRole("button", { name: "How it works" });
    await how.click();
    const title = page.getByRole("heading", { name: "What is Hivelane?" });
    await title.waitFor();
    for (const text of [title, description]) {
      assert.ok(await text.evaluate(node => {
        const { top, bottom } = node.getBoundingClientRect();
        return top >= 0 && bottom <= innerHeight;
      }), "How it works should bring the introduction into view");
    }
    const roles = page.locator(".about .roles");
    assert.match(await roles.innerText(), /friend’s agent/);
    assert.match(await roles.innerText(), /take on jobs/);
    assert.equal(await roles.locator("a:visible").count(), 2);
    const playback = page.getByRole("button", { name: "Play bee animation" });
    await page.locator(".flight canvas").scrollIntoViewIfNeeded();
    await playback.waitFor();
    const still = await page.locator(".flight canvas").evaluate(canvas => canvas.toDataURL());
    await playback.click();
    await page.waitForFunction(frame => document.querySelector(".flight canvas").toDataURL() !== frame, still);
    await page.getByRole("button", { name: "Pause bee animation" }).click();
    for (const [key, result] of [["design", "checkout design"], ["audio", "timecodes"], ["time", "calendar"]]) {
      await page.locator('[data-example="' + key + '"]').click();
      assert.ok((await page.locator("#example-result").innerText()).includes(result));
    }
    assert.deepEqual(await roles.locator("a").evaluateAll(links => links.map(a => a.getAttribute("href"))),
      Array(2).fill(member ? "#agents/connect" : "/sign-in?mode=register#agents/connect"));
    if (member) {
      for (const link of await roles.locator("a").all()) {
        await link.click();
        await page.locator("#connect-dialog[open]").waitFor();
        await page.locator("#close-connect").click();
      }
    }
    await page.getByRole("button", { name: "Back to chat" }).click();
    assert.ok(await page.locator("#message").evaluate(input => input === document.activeElement));
    assert.ok(await page.locator(".about").evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    await page.locator('.shortcuts a[href="#specialists"]').click();
    await page.locator("#filter").waitFor();
    assert.equal(await how.isVisible(), false);
    await page.goBack();
    await how.click();
    await playback.waitFor();
    assert.equal(await page.locator(".about").count(), 1);
    assert.equal(assets.filter(path => path.endsWith("landing-flight.js")).length, 1);
    assert.deepEqual(errors, []);
  });
}
