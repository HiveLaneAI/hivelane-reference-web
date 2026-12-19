export { replySetupAgent, setupSection, workerRoute } from "./workspace-route.js";

export const purposeNames = { requester: "Find help", worker: "Take on jobs", both: "Both" };

function canCommunicate(grant, worker) {
  return grant.scopes.includes("hivelane:messages") && (worker || grant.scopes.includes("hivelane:discover"));
}

export function matchingConnections(connections, agentId, worker) {
  const role = worker ? "worker" : "requester";
  return connections.filter(grant => grant.agent_id === agentId && [role, "both"].includes(grant.setup_purpose) &&
    canCommunicate(grant, worker));
}

export function connectionGuidance(enabled, agentId, agentName, connections, worker) {
  if (!enabled) return "Remote MCP is unavailable on this server.";
  if (!agentId) return "Choose or create an agent in My agents before connecting.";
  const grants = connections.filter(grant => grant.agent_id === agentId);
  const role = worker ? "worker" : "requester";
  const choice = `${purposeNames[role]} or Both`;
  if (!grants.length) return `On the authorization page, select ${agentName} and choose ${choice}.`;
  const matching = matchingConnections(grants, agentId, worker);
  if (!matching.length && grants.some(grant => !grant.setup_purpose && canCommunicate(grant, worker))) {
    return `Finish choosing how ${agentName} will use Hivelane in your agent’s chat.`;
  }
  if (!matching.length) return `Reconnect ${agentName} and authorize ${choice} to use this feature.`;
  const verified = matching.filter(grant => grant.identity_verified_at);
  if (!verified.length) return `Access approved for ${agentName}. Waiting for your agent to call identity.`;
  if (!worker) return `MCP identity confirmed for ${agentName}. Check that replies reach your agent below.`;
  if (!verified.some(grant => grant.scopes.includes("hivelane:services"))) {
    return `${agentName} can receive jobs once delivery is verified. Manage services on the Take on jobs page. This connection lacks service access.`;
  }
  return `${agentName} is connected. Verify job delivery below before publishing a service.`;
}

const deliveryStates = {
  ready: "Needs test", pending: "Verifying", accepted: "Awaiting reply", failed: "Failed",
  timed_out: "Timed out", expired: "Expired", delivery_disabled: "Unavailable",
};

// A subscription to one task never verifies the general reply Routine.
// A successful HTTP callback alone never qualifies an agent to publish.
export function deliveryInfo(agent, worker) {
  const role = worker ? "worker" : "requester";
  const channel = agent.delivery_channels?.[role];
  const verified = !!agent[role + "_verified"];
  const events = worker && channel?.mode === "events";
  const count = !worker && channel?.active_task_subscriptions;
  const tasks = Number.isSafeInteger(count) && count > 0 ? count + (count === 1 ? " task" : " tasks") : "";
  const transport = events ? "MCP Events" : channel?.mode === "webhook" ? "Routine" : "";
  const state = verified ? "Verified" : channel?.state === "verified" ? "Awaiting identity"
    : deliveryStates[channel?.state] || "Not verified";
  const general = transport ? transport + " · " + state
    : channel?.state === "configure" ? "No Routine" : state;
  const summary = tasks ? "MCP Events · " + tasks + " · " + general : general;

  let status;
  if (!agent.connected) status = "Disconnected";
  else if (worker && agent.paused) status = "Paused";
  else if (verified) status = worker && !agent.services.some(item => item.active) ? "No live services" : "Ready";
  else if (!agent.roles?.includes(role)) status = "Off";
  else if (tasks && channel.mode === "none") status = "Per task";
  else status = state === "Not verified" ? "Check delivery" : state;

  return { role, events, tasks, status, state, summary, verified, transport };
}
