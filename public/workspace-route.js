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

export function isWorkspaceRoute(hash) {
  return briefs.has(hash) || isNetworkRoute(hash) || Boolean(setupSection(hash));
}
