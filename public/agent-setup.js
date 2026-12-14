export function replySetupAgent(hash) {
  return /^#settings\/connection\/([a-zA-Z0-9_.~-]{1,128})$/.exec(hash)?.[1] || null;
}

export function workerRoute(hash) {
  if (hash === "#agents") return { page: "agents" };
  if (hash === "#settings/worker") return { page: "services" };
  if (hash === "#settings/worker/new") return { page: "editor" };
  if (hash === "#settings/worker/routine") return { page: "routine" };
  const match = /^#settings\/worker\/([A-Za-z0-9_-]{1,128}(?:(?::|%3[Aa])[A-Za-z0-9_-]{1,128})?)$/.exec(hash);
  return match ? { page: "editor", id: decodeURIComponent(match[1]) } : null;
}

export function setupSection(hash) {
  if (hash === "#settings/connection" || replySetupAgent(hash)) return "connection";
  if (hash === "#settings/sources") return "sources";
  if (workerRoute(hash)) return "worker";
  return null;
}

export function connectionGuidance(enabled, agentId, agentName, connections, worker) {
  if (!enabled) return "Remote MCP is unavailable on this server.";
  if (!agentId) return "Choose or create an agent in My agents before connecting.";
  const grants = connections.filter(grant => grant.agent_id === agentId);
  const scopes = ["hivelane:messages", worker ? "hivelane:services" : "hivelane:discover"];
  const authorized = grants.filter(grant => scopes.every(scope => grant.scopes.includes(scope)));
  if (authorized.some(grant => grant.identity_verified_at)) {
    return worker ? `${agentName} is connected. Tell your Agent what service you want to offer.`
      : `MCP identity confirmed for ${agentName}. Check that replies reach your agent below.`;
  }
  if (authorized.length) return `Access approved for ${agentName}. Waiting for your Agent to call identity.`;
  if (grants.length) return worker
    ? "To manage this listing from your Agent, authorize messaging and service access. You can also manage it below."
    : "Authorize discovery and messaging together so your Agent can find and contact a specialist.";
  return worker ? `Give your Agent the MCP URL and tell it you want to take service requests. Sign in to Hivelane and select ${agentName}.`
    : `Give your Agent the MCP URL. Sign in and select ${agentName}. Your Agent checks its identity and sets up its reply Routine.`;
}
