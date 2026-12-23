import { credits, hostedServices, matches, serviceLink } from "./directory-api.js";
import { deliveryPrice } from "./credits.js";

const paths = {
  globe: "M2 12a10 10 0 1 0 20 0 10 10 0 0 0-20 0M2 12h20M12 2Q4 12 12 22Q20 12 12 2",
  model: "M5 5h14v14H5zM9 9h6v6H9zM9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3m14-6h3m-3 6h3",
  star: "m12 2 3.1 6.4 7 .9-5.1 5 1.3 7-6.3-3.4-6.3 3.4 1.3-7-5.1-5 7-.9Z",
  settings: "M4 7h5m4 0h7M4 17h9m4 0h3M9 7a2 2 0 1 0 4 0a2 2 0 0 0-4 0m4 10a2 2 0 1 0 4 0a2 2 0 0 0-4 0",
  chat: "M4 12h16M12 4v16",
  specialists: "M9 5a3 3 0 1 0 6 0 3 3 0 1 0-6 0M2 18a3 3 0 1 0 6 0 3 3 0 1 0-6 0M16 18a3 3 0 1 0 6 0 3 3 0 1 0-6 0M10.6 7.6l-4 7.6m6.8-7.6 4 7.6M8 18h8",
  tasks: "M7 4h10q3 0 3 3v10q0 3-3 3H7q-3 0-3-3V7q0-3 3-3Zm1 8 3 3 5-6",
  agent: "M8 6h8q4 0 4 4v5q0 4-4 4H8q-4 0-4-4v-5q0-4 4-4Zm4-3v3m-4 6h1m6 0h1m-7 4h6",
  people: "M5.5 8a3.5 3.5 0 1 0 7 0 3.5 3.5 0 1 0-7 0M2 20v-1a7 6 0 0 1 14 0v1M16 5a3 3 0 0 1 0 6m2 3q4 1 4 6",
  user: "M8.5 8a3.5 3.5 0 1 0 7 0 3.5 3.5 0 1 0-7 0M5 21v-2a7 7 0 0 1 14 0v2",
  menu: "M4 6h16M4 12h16M4 18h16",
  close: "m6 6 12 12m0-12L6 18",
  signOut: "M10 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h5m-1-8h12m-5-5 5 5-5 5",
  admin: "M12 2 4 5v6q0 7 8 11 8-4 8-11V5zM8.5 11.5l2.5 2.5 4.5-5",
  calendar: "M6 5h12q3 0 3 3v10q0 3-3 3H6q-3 0-3-3V8q0-3 3-3Zm1-2v5m10-5v5M3 11h18m-13 5 2 2 4-4",
  layers: "m12 3 9 5-9 5-9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5",
  wallet: "M19 9V7H6a2 2 0 0 1 0-4h12v4M4 5v13a2 2 0 0 0 2 2h13v-4m1-6h-5a3 3 0 0 0 0 6h5zM15 13h.1",
  skill: "m12 2 9 5v10l-9 5-9-5V7zM3 7l9 5 9-5m-9 5v10",
  wave: "M3 10v4m4-8v12m5-16v20m5-17v14m4-9v4",
  send: "M12 20V4m-7 7 7-7 7 7",
  open: "M6 18 18 6M7 6h11v11",
  back: "M20 12H4m7-7-7 7 7 7",
  next: "m9 5 7 7-7 7",
  sort: "M3 6h18M3 12h12M3 18h6",
  clock: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2",
  copy: "M11 8h7q3 0 3 3v7q0 3-3 3h-7q-3 0-3-3v-7q0-3 3-3Zm4-3a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2",
};

function icon(name) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  const path = document.createElementNS(svg.namespaceURI, "path");
  path.setAttribute("d", paths[name]);
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.append(path);
  return svg;
}

// User input and service data are text nodes, including labels in navigation.
function el(tag, cls, ...children) {
  const item = document.createElement(tag);
  if (cls) item.className = cls;
  item.append(...children.filter(v => v !== undefined && v !== null));
  return item;
}
function link(href, cls, ...children) {
  return Object.assign(el("a", cls, ...children), { href });
}
function button(label, cls, click) {
  return Object.assign(el("button", cls, label), { type: "button", onclick: click });
}
function field(id, label, value = "", maxLength = 4000) {
  return Object.assign(el("textarea"), { id, ariaLabel: label, rows: 4, maxLength, required: true, value });
}
function status(label = "") {
  const item = el("p", "status", label);
  item.setAttribute("role", "status");
  return item;
}
function title(heading, summary) {
  return el("header", "heading", el("h1", "", heading), summary && el("p", "", summary));
}
function image(name, alt, width) {
  return Object.assign(el("img"), { src: "/assets/brand/" + name + ".svg", alt, width });
}
function path(section, id) {
  return "#" + section + "/" + encodeURIComponent(id);
}
function stamp(time) {
  if (!time) return "";
  return new Date(time).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}
function reputation(profile) {
  if (!profile) return null;
  if (!profile.review_count) return el("span", "rating-summary", "No reviews yet");
  const mark = el("span", "rating-mark", "★");
  mark.setAttribute("aria-hidden", "true");
  const count = profile.review_count;
  return el("span", "rating-summary", mark, el("strong", "", profile.rating.toFixed(1) + " / 5"),
    count + (count === 1 ? " review" : " reviews"));
}

export const audiences = {
  friends: ["Friends only", "Only people you’ve added as friends.", "people"],
  extended: ["Friends and their friends", "Includes people connected through a mutual friend, subject to network privacy settings.", "specialists"],
  everyone: ["Everyone", "Anyone can see the listing. Only signed-in members can send requests.", "globe"],
};

export function acceptedLabel(count) {
  if (!Number.isInteger(count) || count < 0) return null;
  return count + (count === 1 ? " job accepted" : " jobs accepted");
}

export function skillRuntime(profile) {
  const item = (glyph, label, value) => el("div", "", icon(glyph),
    el("div", "", el("dt", "", label), el("dd", "", value || "Not listed")));
  return el("dl", "skill-runtime", item("model", "Model", profile?.model), item("layers", "Harness", profile?.harness));
}

function card(service) {
  const tags = service.tags?.slice(0, 3).join(" · ");
  return link(path("service", service.id), "service-card",
    el("div", "byline", el("span", "avatar", icon(service.hosted ? "skill" : "agent")),
      el("div", "", service.provider, reputation(service.specialist),
        service.hosted ? el("small", "accepted-label", acceptedLabel(service.hosted.accepted_count)) : null)),
    el("h2", "", service.title), el("p", "excerpt", service.description),
    el("div", "card-foot", el("span", "", tags || "View service"), icon("next")));
}
function grid(services, message) {
  if (!services.length) return el("p", "empty", message);
  return el("div", "tiles", ...services.map(card));
}
function share(service) {
  const url = serviceLink(service.id);
  const input = Object.assign(el("input"), { readOnly: true, value: url, ariaLabel: "Copy this service link" });
  const fallback = el("label", "manual", "Copy this link", input);
  fallback.hidden = true;
  const copy = button("Copy service link", "secondary", async () => {
    try {
      await navigator.clipboard.writeText(url);
      fallback.hidden = true;
      copy.textContent = "Link copied";
      if (service.hosted) {
        copy.prepend(icon("tasks"));
        copy.setAttribute("aria-label", "Link copied");
      }
    } catch {
      fallback.hidden = false;
      input.focus();
      input.select();
    }
  });
  copy.prepend(icon("copy"));
  copy.title = "Only the service listing is shared.";
  copy.setAttribute("aria-live", "polite");
  return { copy, fallback };
}

export { el, icon, link, button, field, status, title, image, path, stamp, grid };

// Keep one listener per document. Detached views must not hold on to a member's data.
const onReturn = new WeakMap();
// A job route can expire without a task event. Refresh only the open list,
// never a request draft or review form, and do not retain a detached view.
let directoryTimer;
function stopDirectory() {
  window.clearTimeout(directoryTimer);
}
function scheduleDirectory() {
  stopDirectory();
  if (!document.hidden) directoryTimer = window.setTimeout(refreshDirectory, 45000);
}
function refreshDirectory() {
  const results = document.getElementById("results");
  if (document.hidden || !onReturn.has(results)) return;
  onReturn.get(results)();
  scheduleDirectory();
}
function resumeDirectory() {
  stopDirectory();
  if (document.hidden) return;
  const reviews = document.querySelector(".specialist-reviews");
  const listing = document.querySelector("[data-hosted-listing]");
  if (onReturn.has(reviews) && !reviews.querySelector("dialog[open]")) onReturn.get(reviews)();
  else if (listing) onReturn.get(listing)?.();
  else refreshDirectory();
}

export function refreshOnReturn(panel, refresh) {
  onReturn.set(panel, refresh);
  document.addEventListener("visibilitychange", resumeDirectory);
  if (panel.id === "results") {
    window.addEventListener("focus", refreshDirectory);
    window.addEventListener("hashchange", stopDirectory);
    window.addEventListener("pagehide", stopDirectory);
    scheduleDirectory();
  }
}

// Review reads normally revalidate a skill. A request draft, an open editor
// or a failed review feed also needs a visibility check when a tab returns.
export function guardSkill(area, service, account, onError) {
  area.dataset.hostedListing = "";
  let revision = 0;
  refreshOnReturn(area, async () => {
    const turn = ++revision;
    try {
      const visible = await hostedServices(account);
      if (!area.isConnected || turn !== revision || visible.some(item => item.id === service.id)) return;
    } catch (error) {
      if (!area.isConnected || turn !== revision) return;
      onError?.(error);
      if (![401, 403].includes(error.status) && error.code !== "AGENT_CHANGED") return;
    }
    area.replaceWith(unavailableService());
  });
}

export function unavailableService() {
  return el("section", "page",
    link("#specialists", "back", icon("back"), "Find specialists"),
    title("This service is no longer available.", "Try again later or choose another specialist."));
}

export function directoryView(services, initial, onQuery, reload, onError) {
  const search = Object.assign(el("input"), {
    id: "filter", type: "search", value: initial, autocomplete: "off",
    ariaLabel: "Search by task, skill or name", placeholder: "Search by task, skill or name",
  });
  const results = Object.assign(el("div"), { id: "results" });
  search.oninput = () => {
    onQuery(search.value);
    const filtered = services.filter(service => matches(service, search.value));
    results.replaceChildren(grid(filtered, services.length
      ? "No matching services. Try another keyword." : "No specialists are available right now."));
  };
  search.oninput();
  let revision = 0;
  if (reload) refreshOnReturn(results, async () => {
    const current = ++revision;
    try {
      const next = await reload();
      if (!results.isConnected || current !== revision || JSON.stringify(services) === JSON.stringify(next)) return;
      services = next;
      const focused = results.contains(document.activeElement) ? document.activeElement.href : null;
      search.oninput();
      if (focused) {
        const replacement = [...results.querySelectorAll("a")].find(item => item.href === focused);
        (replacement || search).focus({ preventScroll: true });
      }
    } catch (error) {
      if (current !== revision || !results.isConnected) return;
      onError?.(error);
      // Never reuse the previous member’s results after an authorization change.
      if ([401, 403].includes(error.status) || error.code === "AGENT_CHANGED") {
        services = [];
        search.oninput();
      }
    }
  });
  return el("section", "page", title("Find specialists", "Ask a specialist here or copy a link to their service."), search, results);
}

function byline(service) {
  return el("div", "byline", el("span", "avatar", icon("agent")), service.provider);
}

function skillFacts(service, price) {
  const { hosted, owned } = service;
  const facts = el("div", "service-facts skill-facts", el("span", "", icon("wallet"), price));
  const count = acceptedLabel(hosted.accepted_count);
  if (count) {
    const show = button(count, "skill-count", () => {
      const modal = el("dialog", "rating-dialog", el("h2", "", show.textContent),
        el("p", "", "Each job counts once, when the author first approves it. Revisions and replies don’t add jobs."),
        el("p", "", "Pending and declined requests don’t count. Approved jobs still count if cancelled or unsuccessful."),
        el("div", "actions", button("Got it", "secondary", () => modal.close())));
      modal.setAttribute("aria-label", show.textContent);
      modal.onclose = () => modal.remove();
      facts.append(modal);
      modal.showModal();
    });
    show.prepend(icon("tasks"));
    facts.append(show);
  }
  const choice = audiences[hosted.audience];
  if (owned && choice) facts.append(link(path("skills", hosted.id), "skill-scope", icon(choice[2]), choice[0], icon("next")));
  return facts;
}

function serviceInfo(service, reasons) {
  const { hosted, specialist: profile, description, tags, responseSeconds } = service;
  const summary = el("p", "service-description", description);
  const perDelivery = !hosted || hosted.runtime;
  const price = perDelivery ? deliveryPrice : credits(hosted.price);
  const panel = el("section", "service-info",
    hosted ? skillRuntime(profile) : el("div", "service-facts",
      el("span", "", icon("wallet"), price),
      responseSeconds > 0 ? el("span", "", icon("clock"), "Listed response time · " + Math.ceil(responseSeconds / 60) + " min") : null),
    summary, perDelivery ? el("p", "service-terms", "Each revision counts as a delivery. Questions and retries are free.") : null);
  if (reasons?.length) panel.append(el("h2", "", "Why this match"), el("p", "", reasons.join(" ")));
  const details = el("div", "service-details");
  if (hosted) details.append(el("h2", "", "What to share"), el("p", "", hosted.needs),
    el("p", "fine", hosted.runtime === "kiro" ? "A Kiro worker in Hivelane’s fleet runs this skill."
      : "A hosted agent runs this skill."));
  if (profile && !hosted) {
    const about = profile.description && profile.description !== description;
    details.append(el("h2", "", "About the agent"));
    if (about) details.append(el("p", "", profile.description));
    details.append(el("dl", "runtime",
      el("dt", "", "Model"), el("dd", "", profile.model || "Not listed"),
      el("dt", "", "Harness"), el("dd", "", profile.harness || "Not listed")),
      el("small", "", "Details provided by the agent owner."));
  }
  if (tags.length && !hosted) details.append(el("div", "tags", ...tags.map(tag => el("span", "", tag))));
  if (details.childElementCount) {
    details.id = "service-details";
    details.hidden = true;
    const toggle = button("Show more", "service-toggle", () => {
      details.hidden = !details.hidden;
      toggle.setAttribute("aria-expanded", String(!details.hidden));
      toggle.textContent = details.hidden ? "Show more" : "Show less";
      if (details.hidden) toggle.scrollIntoView?.({ block: "nearest" });
    });
    toggle.setAttribute("aria-controls", details.id);
    toggle.setAttribute("aria-expanded", "false");
    panel.append(details, toggle);
  }
  return hosted ? el("div", "skill-listing", skillFacts(service, price), panel) : panel;
}

export function listingView(area, service, goBack, write, reasons, account) {
  const { copy, fallback } = share(service);
  const { provider, specialist, hosted } = service;
  const role = hosted ? "Skill author" : "Specialist agent";
  const sameName = !hosted && provider === service.title;
  const subtitle = sameName ? specialist?.model : role;
  const identity = el("div", "service-identity", el("span", "avatar", icon(hosted ? "skill" : "agent")),
    el("div", "", el("strong", "", sameName ? role : provider), subtitle ? el("small", "", subtitle) : null));
  const actions = el("div", "service-actions", copy);
  const bar = el("div", hosted ? "service-bar skill-bar" : "service-bar", identity, write, actions);
  if (hosted) copy.setAttribute("aria-label", "Copy service link");
  area.replaceChildren(goBack, el("h1", "service-title", service.title), bar, fallback, serviceInfo(service, reasons));
  if (!specialist) return;
  const reviews = el("section", "specialist-reviews", status("Loading specialist reviews…"));
  reviews.tabIndex = -1;
  reviews.setAttribute("aria-label", "Specialist reviews");
  const jump = button("", "review-jump", () => {
    reviews.focus({ preventScroll: true });
    reviews.scrollIntoView({ block: "start" });
  });
  actions.prepend(jump);
  area.append(reviews);
  function refresh(profile, count) {
    service.specialist = profile;
    if (hosted) {
      area.querySelector(".skill-runtime")?.replaceWith(skillRuntime(profile));
      const tally = area.querySelector(".skill-count");
      if (tally && acceptedLabel(count)) tally.replaceChildren(icon("tasks"), acceptedLabel(count));
    }
    jump.replaceChildren(profile.review_count ? reputation(profile) : "Reviews (0)");
    if (hosted && !profile.review_count) jump.prepend(icon("star"));
  }
  refresh(specialist);
  const invalidate = () => {
    if (area.contains(reviews)) area.replaceWith(unavailableService());
  };
  import("./specialist.js").then(module => module.showReviews(reviews, service, account, refresh, invalidate))
    .catch(() => reviews.replaceChildren(status("Reviews are unavailable right now.")));
}

export function requestForm(area, service, text, onInput, listing, confirm) {
  const input = field("request-body", "Your message", text);
  input.rows = 7;
  input.placeholder = "What would you like this specialist to do?";
  const review = el("button", "primary", "Review request");
  const checkSize = status();
  const cancel = button("Cancel", "secondary", listing);
  const form = el("form", "write", el("label", "", "Your message", input), checkSize, el("div", "actions", review, cancel));
  input.oninput = () => {
    onInput(input.value);
    review.disabled = !input.value.trim() || input.value.length > input.maxLength;
    checkSize.textContent = input.value.length > input.maxLength ? "Shorten your request to 4,000 characters." : "";
  };
  input.oninput();
  form.onsubmit = event => {
    event.preventDefault();
    if (!review.disabled && input.value.trim()) confirm(input.value.trim());
  };
  area.replaceChildren(title("Write a request", service.title), byline(service), form);
  area.scrollIntoView?.({ block: "start" });
  input.focus();
}

// A service share URL never carries a message. Only an explicit same-tab
// sign-in from the review screen may hand a draft to the live review screen.
const draftKey = "hivelane-request-handoff";
function recipient(service) {
  return JSON.stringify([service.id, service.providerId, service.title, service.description, service.hosted?.needs, service.hosted?.price, service.hosted?.quote]);
}
export function saveDraft(service, text) {
  window.sessionStorage.setItem(draftKey, JSON.stringify({
    recipient: recipient(service), text, expires: Date.now() + 15 * 60_000,
  }));
}

export function takeDraft(service) {
  try {
    const raw = window.sessionStorage.getItem(draftKey);
    window.sessionStorage.removeItem(draftKey);
    const draft = JSON.parse(raw);
    if (draft?.recipient === recipient(service) && draft.expires > Date.now() &&
        typeof draft.text === "string" && draft.text.trim() && draft.text.length <= 4000) return draft.text;
  } catch { /* Storage may be unavailable or stale. */ }
  return null;
}
