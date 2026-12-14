import { setupSection } from "./agent-setup.js";
import { isNetworkRoute } from "./network.js";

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
