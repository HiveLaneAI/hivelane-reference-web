// Keep route checks independent of the views. The homepage needs them before sign-in.
export function replySetupAgent(hash) {
  const id = /^#settings\/connection\/([a-zA-Z0-9_.~-]{1,128})$/.exec(hash)?.[1] || null;
  return id === "." || id === ".." ? null : id;
}

export function workerRoute(hash) {
  if (hash === "#agents") return { page: "agents" };
  if (hash === "#agents/connect") return { page: "connect" };
  if (hash.startsWith("#agents/")) {
    const [, agentId, section, detail, extra] = hash.split("/");
    if (!/^[a-zA-Z0-9_.~-]{1,128}$/.test(agentId) || [".", "..", "connect"].includes(agentId) || extra !== undefined) return null;
    if (section === undefined) return { page: "overview", agentId };
    if (detail === undefined && ["profile", "connection", "activity", "services"].includes(section)) {
      return { page: section, agentId };
    }
    if (section === "services" && detail) {
      if (detail === "new") return { page: "editor", agentId };
      if (/^[A-Za-z0-9_-]{1,128}(?:(?::|%3[Aa])[A-Za-z0-9_-]{1,128})?$/.test(detail)) {
        return { page: "editor", agentId, id: decodeURIComponent(detail) };
      }
    }
    if (section === "enable" && ["requester", "worker"].includes(detail)) return { page: section, agentId, role: detail };
    if (section === "activity" && ["sent", "received"].includes(detail)) return { page: section, agentId, filter: detail };
    return null;
  }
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

const networkRoutes = ["#network", "#network/friends", "#network/friends-of-friends", "#network/workers",
  "#network/add", "#network/requests", "#network/requests/sent", "#network/share", "#network/invite"];

const invitePrefix = "#network/invite/";
export const validInviteRef = ref => typeof ref === "string" && /^[A-Za-z0-9_-]{22}$/.test(ref);

function normalizeInviteCode(token) {
  if (/[^a-zA-Z2-9 -]/.test(token)) return null;
  const code = token.replace(/[ -]/g, "").toUpperCase();
  return /^[A-HJ-NP-Z2-9]{12}$/.test(code) ? code.match(/.{4}/g).join("-") : null;
}

// Only the receiving agent needs the private reference. Web uses the plain code.
export function browserInviteHash(hash) {
  if (!hash.startsWith(invitePrefix) || !hash.includes(".")) return hash;
  const [code, ref, extra] = hash.slice(invitePrefix.length).split(".");
  return extra === undefined && validInviteRef(ref) && normalizeInviteCode(code) === code
    ? invitePrefix + code : "#network/invite";
}

// Only parse the local share route. Never navigate to, or fetch, pasted URLs.
export function invitationCode(input, origin) {
  if (typeof input !== "string" || input.length > 512) return null;
  const text = input.replace(/^ +| +$/g, "");
  const path = origin + "/app";
  const token = origin && text.startsWith(path + invitePrefix)
    ? browserInviteHash(text.slice(path.length)).slice(invitePrefix.length) : text;
  return normalizeInviteCode(token);
}

export function networkInvite(hash) {
  return typeof hash === "string" && hash.startsWith(invitePrefix) ? invitationCode(hash.slice(invitePrefix.length)) : null;
}

export function networkMember(hash) {
  return /^#network\/member\/([a-z0-9][a-z0-9_.-]{2,63})$/.exec(hash)?.[1];
}

export function isNetworkRoute(hash) {
  return networkRoutes.includes(hash) || Boolean(networkMember(hash) || networkInvite(hash));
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
  "#tasks/me", "#tasks/hosted", "#tasks/sent", "#tasks/received", "#settings", "#settings/account", "#settings/privacy",
  "#settings/billing", "#settings/billing/monthly", "#settings/billing/yearly",
  "#settings/sources/google", "#settings/imports", "#settings/connectors", "#admin", "#settings/indexers", "#settings/profile"]);

export function isWorkspaceRoute(hash) {
  if (typeof hash !== "string" || !hash.startsWith("#")) return false;
  if (pages.has(hash) || workspaceReturn("#workspace/" + hash.slice(1))) return true;
  return Boolean(workspaceReturn(hash)) || briefs.has(hash) || isNetworkRoute(hash) || Boolean(setupSection(hash));
}

// Keep password and OAuth callbacks on a fixed same-origin path. Never forward a draft.
export function workspaceReturn(hash) {
  if (hash === "#workspace") return "/#chat";
  if (/^#workspace\/(skills(?:\/new)?|credits)$/.test(hash) ||
      /^#workspace\/credits\/top-up(?:\/zh-CN)?(?:\/(?:starter|standard|plus))?$/.test(hash) ||
      /^#workspace\/(skills|jobs|hosted-request|credits(?:\/return)?)\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(hash)) {
    return "/#" + hash.slice("#workspace/".length);
  }
  const legacy = /^#workspace\/service\/([a-zA-Z0-9_-]{1,32})(?::|%3[Aa])([a-zA-Z0-9_-]{1,128})$/.exec(hash);
  if (legacy) return "/#service/" + legacy[1] + "%3A" + legacy[2];
  const match = /^#workspace\/(service|task)\/([a-zA-Z0-9_-]{1,128})$/.exec(hash);
  return match ? "/#" + match[1] + "/" + match[2] : null;
}
