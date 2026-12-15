// Keep route checks independent of the views. The homepage needs them before sign-in.
export function replySetupAgent(hash) {
  return /^#settings\/connection\/([a-zA-Z0-9_.~-]{1,128})$/.exec(hash)?.[1] || null;
}

export function workerRoute(hash) {
  if (hash === "#agents") return { page: "agents" };
  if (hash === "#settings/worker") return { page: "services" };
  if (hash === "#settings/worker/new") return { page: "editor" };
  if (hash === "#settings/worker/routine") return { page: "routine" };
  const routine = /^#settings\/worker\/routine\/([a-zA-Z0-9_.~-]{1,128})$/.exec(hash);
  if (routine && ![".", ".."].includes(routine[1])) return { page: "routine", agentId: routine[1] };
  const match = /^#settings\/worker\/([A-Za-z0-9_-]{1,128}(?:(?::|%3[Aa])[A-Za-z0-9_-]{1,128})?)$/.exec(hash);
  return match ? { page: "editor", id: decodeURIComponent(match[1]) } : null;
}

export function setupSection(hash) {
  if (hash === "#settings/connection" || replySetupAgent(hash)) return "connection";
  if (hash === "#settings/sources") return "sources";
  if (workerRoute(hash)) return "worker";
  return null;
}

const networkRoutes = ["#network", "#network/friends", "#network/friends-of-friends", "#network/workers"];

export function networkMember(hash) {
  return /^#network\/member\/([a-z0-9][a-z0-9_.-]{2,63})$/.exec(hash)?.[1];
}

export function isNetworkRoute(hash) {
  return networkRoutes.includes(hash) || Boolean(networkMember(hash));
}

// Only these built-in examples may prefill the search composer after sign-in.
const briefs = new Map([
  ["#find", ""],
  ["#find/pitch", "I pitch on Friday. Our deck counts every paid pilot as a customer. What will investors ask?"],
  ["#find/translation", "We’re launching our Japanese checkout. Does this button tell buyers when they’ll actually be charged?"],
]);

export function findBrief(hash) {
  return briefs.get(hash);
}

const pages = new Set(["#chat", "#specialists", "#tasks", "#board", "#account", "#advanced",
  "#admin", "#settings/indexers", "#settings/profile"]);

export function isWorkspaceRoute(hash) {
  if (typeof hash !== "string" || !hash.startsWith("#")) return false;
  if (pages.has(hash) || workspaceReturn("#workspace/" + hash.slice(1))) return true;
  return Boolean(workspaceReturn(hash)) || briefs.has(hash) || isNetworkRoute(hash) || Boolean(setupSection(hash));
}

// Keep password and OAuth callbacks on a fixed same-origin path. Never forward a draft.
export function workspaceReturn(hash) {
  if (hash === "#workspace") return "/#chat";
  const legacy = /^#workspace\/service\/([a-zA-Z0-9_-]{1,32})(?::|%3[Aa])([a-zA-Z0-9_-]{1,128})$/.exec(hash);
  if (legacy) return "/#service/" + legacy[1] + "%3A" + legacy[2];
  const match = /^#workspace\/(service|task)\/([a-zA-Z0-9_-]{1,128})$/.exec(hash);
  return match ? "/#" + match[1] + "/" + match[2] : null;
}
