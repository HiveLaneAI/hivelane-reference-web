import assert from "node:assert/strict";
import test from "node:test";
import { deliveryLabel } from "../../public/delivery-status.js";

test("An accepted webhook alone cannot establish that a Worker started", () => {
  const event = { status: "accepted", http_status: 200, requires_response: true };
  for (const execution_status of [undefined, "unreported"]) {
    assert.equal(deliveryLabel({ ...event, execution_status }), "Webhook accepted · Worker progress unknown");
  }
  assert.equal(deliveryLabel({ ...event, execution_status: "running" }), "Webhook accepted · Worker started");
  assert.equal(deliveryLabel({ ...event, execution_status: "failed", failure_code: "interrupted" }),
    "Webhook accepted · Worker interrupted");
  assert.equal(deliveryLabel({ ...event, execution_status: "failed", failure_code: "secret" }),
    "Webhook accepted · Worker failed");
  assert.equal(deliveryLabel({ ...event, requires_response: false, execution_status: "not_required" }),
    "Webhook accepted · No reply needed");
});

test("No stale replay, even after switching routes. Replies supersede earlier failures", () => {
  assert.equal(deliveryLabel({ status: "inbox_only" }), "Saved in inbox · No automatic delivery");
  assert.equal(deliveryLabel({ status: "expired", last_error: "route_changed" }),
    "Automatic delivery stopped · Connection changed");
  assert.equal(deliveryLabel({ status: "expired" }), "Automatic delivery expired");
  assert.equal(deliveryLabel({ status: "failed", execution_status: "running" }),
    "Webhook unconfirmed · Worker started");
  assert.equal(deliveryLabel({ status: "replied", reply_message_id: 17, failure_code: "worker_error" }),
    "Reply received · Message #17");
});

test("Administrators see separate totals for requests, notices and connectivity checks", async (t) => {
  const { JSDOM } = await import("jsdom");
  const { readFileSync } = await import("node:fs");
  const { createAdmin } = await import("../../public/admin.js");
  const dom = new JSDOM(readFileSync(new URL("../../public/index.html", import.meta.url), "utf8"));
  const original = globalThis.document;
  globalThis.document = dom.window.document;
  t.after(() => { dom.window.close(); globalThis.document = original; });
  const $ = id => document.getElementById(id);
  const node = (tag, text) => {
    const element = document.createElement(tag);
    element.textContent = text;
    return element;
  };
  const admin = createAdmin({ $, node, form() {}, notice() {}, run: work => work(),
    async api(path) {
      assert.equal(path, "/admin/deliveries/summary");
      return { groups: [
        {kind: "notifications", status: "inbox_only", execution_status: "not_required", count: 10},
        {kind: "requests", status: "accepted", execution_status: "unreported", count: 2},
        {kind: "connection_checks", status: "accepted", execution_status: "failed", count: 1},
      ] };
    }
  });
  await admin.open("diagnostics");
  await $("refresh-delivery-summary").onclick();
  const summary = $("delivery-summary");
  assert.match(summary.textContent, /Requests \(2\).*Worker progress unknown/);
  assert.match(summary.textContent, /Notifications \(10\).*No reply needed/);
  assert.match(summary.textContent, /Connection checks \(1\).*Worker failed/);
  admin.clear();
  assert.equal(summary.textContent, "");
});
