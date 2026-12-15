import assert from "node:assert/strict";
import test from "node:test";
import { connectionGuidance, setupSection } from "../../public/agent-setup.js";

test("settings links resume recognized local sections", () => {
  assert.equal(setupSection("#settings/sources"), "sources");
  assert.equal(setupSection("#settings/sources?next=https://elsewhere.test"), null);
  assert.equal(setupSection("#settings/worker"), "worker");
  assert.equal(setupSection("#settings/connection"), "connection");
  assert.equal(setupSection("#settings/connection/agent-b"), "connection");
  assert.equal(setupSection("#settings/connection/agent-b?url=https://elsewhere.test"), null);
  assert.equal(setupSection("#settings/admin"), null);
  assert.equal(setupSection("#settings/worker?next=https://example.org"), null);
});

test("a usable connector needs one verified grant for this Agent and this journey", () => {
  const requester = {
    agent_id: "agent-a", identity_verified_at: 1, setup_purpose: "requester",
    scopes: ["hivelane:messages", "hivelane:discover"],
  };
  const display = (grants, worker) => connectionGuidance(true, "agent-a", "My Agent", grants, worker);
  assert.match(display([requester], false), /MCP identity confirmed/);
  assert.match(display([], false), /authorization page.*Find help or Both/);
  assert.match(display([], true), /authorization page.*Take on jobs or Both/);
  const servicesOnly = { ...requester, setup_purpose: "worker", scopes: ["hivelane:services"] };
  assert.match(display([requester, servicesOnly], true), /Reconnect/);
  const worker = { ...requester, setup_purpose: "worker", scopes: ["hivelane:messages", "hivelane:services"] };
  assert.match(display([worker], true), /is connected/);
  assert.match(display([worker], false), /Reconnect/);
  const both = { ...worker, setup_purpose: "both", scopes: [...worker.scopes, "hivelane:discover"] };
  assert.match(display([both], true), /is connected/);
  assert.match(display([both], false), /MCP identity confirmed/);
  assert.match(display([{ ...requester, setup_purpose: "both" }], true), /lacks service access/);
  assert.match(display([{ ...both, setup_purpose: "requester" }], true), /Reconnect/);
  const pending = { ...both, setup_purpose: null };
  assert.match(display([pending], false), /in your agent’s chat/);
  assert.match(display([pending], true), /in your agent’s chat/);
  assert.match(display([pending, both], false), /MCP identity confirmed/);
  assert.match(display([{ ...pending, scopes: ["hivelane:discover"] }], false), /Reconnect/);
  assert.match(display([{ ...pending, scopes: ["hivelane:services"] }], true), /Reconnect/);
  assert.match(display([{ ...worker, identity_verified_at: null }], true), /call identity/);
  assert.match(display([{ ...worker, agent_id: "other" }], true), /select My Agent/);
});
