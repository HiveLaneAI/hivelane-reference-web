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
