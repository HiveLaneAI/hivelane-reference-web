"use strict";
import { findBrief, isWorkspaceRoute, workspaceReturn } from "./workspace-route.js";
import { createPlatformConsole } from "./platform.js";
import { connectionGuidance, matchingConnections, purposeNames, replySetupAgent, setupSection, workerRoute } from "./agent-setup.js";
import { createAdmin } from "./admin.js";
import { createBrowserAccess } from "./browser-access.js";
import { createCommunity } from "./community.js";
import { createDeliverySettings, workerWebhookPath } from "./delivery-settings.js";
import { mountLive } from "./workspace/live.js";
import { createNetwork, isNetworkRoute } from "./network.js";
const $ = (id) => document.getElementById(id);
let mounted = false;
const state = {
  authEpoch: 0,
  me: null,
  agents: [],
  ownedAgents: [],
  recommendation: null,
  contact: null,
  edit: null,
  tab: "agents",
  settings: "connection",
  workerVerified: false,
  serviceOfferings: [],
  matchingSession: null,
};
let settingsVersion = 0;
window.addEventListener("pageshow", event => { if (event.persisted) location.reload(); });
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && mounted && state.tab === "network") run(() => network.load());
});
function notice(text = "", error = false) {
  $("notice").textContent = text;
  $("notice").classList.toggle("error", error);
}
async function api(path, method = "GET", body, responseType = "json") {
  const requestEpoch = state.authEpoch;
  if (mounted && method !== "GET" && path !== "/auth/session") {
    const current = await api("/me");
    if (current.account_id !== state.me.account_id || current.agent_id !== state.me.agent_id || current.must_change_password) {
      location.reload();
      throw new Error("Your account or active agent changed. Please try again.");
    }
  }
  const headers = { "X-Hivelane-Client": "browser" };
  const multipart = body instanceof FormData;
  if (body !== undefined && !multipart) headers["Content-Type"] = "application/json";
  const response = await fetch("/api" + path, {
    method,
    headers,
    credentials: "same-origin",
    body: body === undefined ? undefined : multipart ? body : JSON.stringify(body),
  });
  if (state.authEpoch !== requestEpoch) throw new Error("Your sign-in state changed. Please try again.");
  if (!response.ok) {
    let data;
    try {
      data = await response.json();
    } catch {
      data = { detail: "The request could not be completed" };
    }
    if (state.authEpoch !== requestEpoch) throw new Error("Your sign-in state changed. Please try again.");
    if (response.status === 401 && path != "/auth/login") {
      state.authEpoch += 1;
      showLogin();
    }
    const error = new Error(
      typeof data.detail === "string"
        ? data.detail
        : "Invalid input. Check field lengths and URLs.",
    );
    error.status = response.status;
    throw error;
  }
  const result = response.status === 204 ? null : responseType === "blob" ? await response.blob() : await response.json();
  if (state.authEpoch !== requestEpoch) throw new Error("Your sign-in state changed. Please try again.");
  return result;
}
function node(tag, text, cls) {
  const e = document.createElement(tag);
  if (text !== undefined) e.textContent = text;
  if (cls) e.className = cls;
  return e;
}
function button(text, action, cls) {
  const b = node("button", text, cls);
  b.type = "button";
  b.onclick = () => run(action, b);
  return b;
}
async function run(action, control) {
  if (control) control.disabled = true;
  try {
    await action();
  } catch (e) {
    notice(e.message, true);
  } finally {
    if (control) control.disabled = false;
  }
}
function form(id, action) {
  $(id).onsubmit = (event) => {
    event.preventDefault();
    run(
      () => action(Object.fromEntries(new FormData($(id)))),
      $(id).querySelector('button[type="submit"], button:not([type])'),
    );
  };
}
function name(id) {
  return state.ownedAgents.find((a) => a.id === id)?.name
    || state.agents.find((a) => a.id === id)?.name || "Agent";
}
function showLogin() {
  if (mounted) {
    location.replace("/sign-in" + profileDestination());
    return;
  }
  $("session-loading").hidden = true;
  state.me = null;
  $("logout").hidden = true;
  $("password-panel").hidden = true;
  $("login-panel").hidden = false;
  access.reset();
  if (location.pathname === "/app") {
    history.replaceState(null, "", "/sign-in" + profileDestination());
  }
  $("login-submit").disabled = !["http:", "https:"].includes(location.protocol);
  const accountHint = new URL(window.location.href).searchParams.get("account");
  if (accountHint && /^[a-z0-9][a-z0-9_.-]{2,63}$/.test(accountHint)) {
    $("login-form").elements.username.value = accountHint;
  }
}
async function entered() {
  // Switching the acting identity discards drafts, credentials and in-flight reads together.
  if (mounted) return location.reload();
  state.me = await api("/me");
  $("session-loading").hidden = $("login-panel").hidden = true;
  $("password-panel").hidden = !state.me.must_change_password;
  $("logout").hidden = !state.me.must_change_password;
  if (state.me.must_change_password) return;
  const { allowed } = await api("/admin/access");
  state.admin = allowed;
  $("agent-settings").hidden = !state.me.agent_id;
  $("token-owner").textContent = "Active agent · " + (state.me.agent_id || "None");
  for (const sheet of document.querySelectorAll('link[rel="stylesheet"]')) {
    if (sheet.hasAttribute("data-workspace")) sheet.media = "all";
    else if (["theme.css", "style.css", "workspace/access.css"].some(
      path => sheet.href === new URL(path, import.meta.url).href
    )) sheet.disabled = true;
  }
  $("main-content").hidden = true;
  document.querySelector(".site-header").hidden = true;
  document.querySelector(".skip-link").onclick = event => {
    event.preventDefault();
    $("main").focus();
  };
  mounted = true;
  await mountLive(state.me, {
    admin: allowed, manage, reset: resetPage,
    workspace: $("workspace"), notice: $("notice"), signOut: () => $("logout").click(),
  });
}

async function completeLogin({ registered = false } = {}) {
  state.authEpoch += 1;
  const resume = returnToConsent();
  if (resume) {
    if (!(await api("/me")).must_change_password) return location.assign(resume);
  } else prepareWorkspace(registered);
  await entered();
}
function returnToConsent() {
  const next = new URLSearchParams(location.search).get("return_to");
  return next && /^\/oauth\/consent\?request=[A-Za-z0-9_-]{20,100}$/.test(next) ? next : null;
}
function profileDestination() {
  return (isWorkspaceRoute(location.hash) || ["#welcome", "#facebook-imported", "#google-imported", "#profile-sources"].includes(location.hash))
    ? location.hash : "";
}
function prepareWorkspace(registered = false) {
  const hash = profileDestination();
  const brief = findBrief(hash);
  if (brief !== undefined) $("agent-query").value = brief;
  const destination = workspaceReturn(hash)?.slice(1) ||
    (brief !== undefined ? "#advanced" :
      hash === "#welcome" || (registered && !hash) ? "#agents" :
      ["#profile-sources", "#google-imported", "#facebook-imported"].includes(hash) ? "#settings/profile" :
      hash || "#chat");
  const resumeRequest = hash.startsWith("#workspace/service/") && destination.startsWith("#service/")
    ? decodeURIComponent(destination.slice("#service/".length)) : null;
  history.replaceState(resumeRequest ? { resumeRequest } : null, "", "/app" + destination);
  return hash;
}
$("delegate-task").onclick = () => { location.hash = "#settings/connection"; };
form("password-form", async (data) => {
  await api("/auth/password", "POST", data);
  $("password-form").reset();
  await completeLogin();
});
$("logout").onclick = () =>
  run(async () => {
    await api("/auth/session", "DELETE");
    state.authEpoch += 1;
    delivery.clear();
    location.assign("/");
  });
function resetPage() {
  ++settingsVersion;
  delivery.clear();
  $("hide-token").click();
  $("contact-dialog").close();
  $("service-detail").close();
  notice();
  state.tab = "";
  for (const item of document.querySelectorAll(".tab")) item.hidden = true;
}
async function manage(hash) {
  const section = setupSection(hash) || (hash === "#settings/profile" ? "profile" :
    hash === "#settings/indexers" ? "indexers" : null);
  const tab = section ? "settings" : isNetworkRoute(hash) ? "network" :
    hash === "#board" ? "board" : hash === "#advanced" ? "agents" : hash === "#admin" && state.admin ? "admin" : null;
  if (!tab) throw new Error("This page isn’t available.");
  state.tab = tab;
  $("tab-" + tab).hidden = false;
  if (section) return openSettings(section);
  if (tab === "admin") return admin.open("diagnostics");
  if (tab === "board") return loadBoard();
  if (tab === "network") {
    $("contact-user-id").textContent = "@" + state.me.username;
    state.ownedAgents = (await api("/v1/identity/agents")).agents;
    if (location.hash === hash) await network.load();
    return;
  }
  await platform.load();
  if (location.hash !== hash) return;
  state.agents = [];
  for (let offset = 0; ; offset += 100) {
    const { agents } = await api("/agents?limit=100&offset=" + offset);
    if (location.hash !== hash) return;
    state.agents.push(...agents);
    if (agents.length < 100) break;
  }
  renderFeatured();
}
$("matching-toggle").onclick = () => {
  const panel = $("matching-options");
  panel.hidden = !panel.hidden;
  $("matching-toggle").setAttribute("aria-expanded", String(!panel.hidden));
};
function updateMatchingConsent() {
  const choice = $("engine-choice").value;
  $("match-consent").checked = false;
  $("match-consent-label").hidden = choice === "legacy" || choice.startsWith("reference|");
}
$("engine-choice").onchange = updateMatchingConsent;

async function loadMcp(version = settingsVersion) {
  const worker = state.settings === "worker";
  $(worker ? "worker-connector" : "requester-connector").append($("connector-card"));
  $("refresh-mcp").hidden = worker;
  $("copy-mcp-prompt").hidden = !worker;
  $("worker-mcp-instructions").hidden = !worker;
  const replies = $("reply-settings");
  delivery.clear(replies);
  replies.replaceChildren();
  $("copy-mcp-url").disabled = true;
  $("copy-mcp-prompt").disabled = true;
  $("mcp-url").value = "";
  $("mcp-prompt").value = "";
  $("mcp-status").textContent = "Checking this Agent’s connection…";
  const list = $("mcp-connections");
  list.replaceChildren();
  const config = await api("/mcp/config");
  $("connector-card").dataset.enabled = String(config.enabled);
  if (version !== settingsVersion) return;
  const data = config.enabled ? await api("/auth/connections") : { connections: [] };
  if (version !== settingsVersion) return;
  const target = worker ? null : replySetupAgent(location.hash);
  const agentId = target || state.me.agent_id;
  const agentName = name(agentId);
  const selected = agentId ? `Use the Hivelane identity ${agentName} (${agentId}).` : "";
  $("mcp-prompt").value = worker && config.enabled && agentId
    ? [config.worker_setup_prompt, selected].join(" ") : "";
  $("mcp-url").value = config.server_url || "";
  $("copy-mcp-url").disabled = !config.enabled;
  $("copy-mcp-prompt").disabled = !$("mcp-prompt").value;
  const agents = new Map();
  if (agentId && (agentId === state.me.agent_id || state.ownedAgents.some(agent => agent.id === agentId && agent.active))) {
    agents.set(agentId, name(agentId));
  }
  function showGrants(connections) {
    $("mcp-status").textContent = connectionGuidance(config.enabled, agentId, agentName, connections, worker);
    list.replaceChildren();
    for (const connection of connections) {
      if (connection.agent_id !== agentId) continue;
      const row = node("article", undefined, "card");
      const header = node("div", undefined, "section-heading compact");
      const badge = node("span", connection.identity_verified_at ? "Identity confirmed" : "Awaiting identity check", "status-badge");
      if (connection.identity_verified_at) badge.dataset.status = "good";
      header.append(node("h3", connection.client_name), badge);
      const purpose = purposeNames[connection.setup_purpose];
      row.append(header, node("p", "Acting as " + connection.agent_name + (purpose ? " · " + purpose : "")));
      const permissions = connection.scopes.map(scope => config.scopes[scope] || scope);
      if (connection.manage_reply_notifications) permissions.push("Set up and test reply notifications");
      row.append(node("p", permissions.join(" · "), "muted"));
      const revoke = node("button", "Revoke connection");
      revoke.type = "button";
      revoke.onclick = () => run(async () => {
        await api("/auth/connections/" + encodeURIComponent(connection.id), "DELETE");
        if (version !== settingsVersion) return;
        await openSettings(state.settings);
        notice("MCP connection revoked.");
      });
      row.append(revoke);
      list.append(row);
    }
  }
  showGrants(data.connections);
  if (config.enabled && agents.size) {
    let lastGrants = JSON.stringify(data.connections);
    const waitingForIdentity = connections =>
      !matchingConnections(connections, agentId, worker).some(grant => grant.identity_verified_at);
    async function refreshIdentity() {
      if (version !== settingsVersion) return;
      if (!document.hidden) {
        const { connections } = await api("/auth/connections");
        if (version !== settingsVersion) return;
        const snapshot = JSON.stringify(connections);
        if (snapshot !== lastGrants) {
          showGrants(connections);
          lastGrants = snapshot;
        }
        if (!waitingForIdentity(connections)) return;
      }
      setTimeout(() => run(refreshIdentity), 5000);
    }
    if (waitingForIdentity(data.connections)) setTimeout(() => run(refreshIdentity), 5000);
  }
  if (worker) return;
  if (!agents.size) {
    const empty = node("section", undefined, "card");
    empty.append(node("h3", "Replies to my tasks"), node("p", target ? "Sign in with the account that owns this Agent." : "Choose or create an agent in My agents.", "muted"));
    replies.append(empty);
  }
  await Promise.all([...agents].map(([agentId, name]) => {
    const host = node("div");
    replies.append(host);
    return delivery.mount(host, {
      agentId,
      name,
      role: "reply",
    });
  }));
}
$("refresh-mcp").onclick = () => run(() => openSettings("connection"), $("refresh-mcp"));
for (const [buttonId, fieldId, destination] of [
  ["copy-mcp-url", "mcp-url", "your Agent’s connector setup"],
  ["copy-mcp-prompt", "mcp-prompt", "your Agent chat"],
]) {
  $(buttonId).onclick = () => run(async () => {
    const field = $(fieldId);
    try {
      await navigator.clipboard.writeText(field.value);
      notice(`Copied. Paste it into ${destination}.`);
    } catch {
      const detail = field.closest("details");
      if (detail) detail.open = true;
      field.focus(); field.select();
      notice(document.execCommand("copy") ? "Copied." : "Copy the selected text.");
    }
  });
}
form("profile-form", async (data) => {
  await api("/agents/me", "PUT", {
    name: data.name,
    expertise: data.expertise,
    tags: data.tags
      .split(/[,，]/)
      .map((s) => s.trim())
      .filter(Boolean),
    sources: data.sources
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean),
  });
  await entered();
  notice("Profile updated. New searches will use these details.");
});
$("issue-token").onclick = () =>
  run(async () => {
    const data = await api("/auth/agent-token", "POST");
    $("token-value").value = data.access_token;
    $("token-result").hidden = false;
    $("hide-token").hidden = false;
    notice(
      `Agent token rotated for ${state.me.username}; the previous agent token is invalid. Verify the Bot identity before securely delivering it.`,
    );
  }, $("issue-token"));
$("hide-token").onclick = () => {
  $("token-value").value = "";
  $("token-result").hidden = true;
  $("hide-token").hidden = true;
};
function reasons(card) {
  return (card.reasons || [])
    .map(
      (r) =>
        typeof r === "string" ? r : ({ tags: "Tags", expertise: "Expertise", name: "Name" })[r.field] +
        ": " +
        r.matches.join(", "),
    )
    .join("; ");
}

async function openSettings(section) {
  const version = ++settingsVersion;
  state.settings = section;
  $("account-links").hidden = ["connection", "worker"].includes(section);
  delivery.clear();
  for (const item of document.querySelectorAll("[data-setting]")) {
    if (item.dataset.setting === section) item.setAttribute("aria-current", "page");
    else item.removeAttribute("aria-current");
  }
  for (const item of document.querySelectorAll(".settings-panel")) {
    item.hidden = item.id !== "settings-" + section;
  }
  if (section === "connection" || section === "worker") {
    state.workerVerified = false;
    await platform.load();
    if (version !== settingsVersion) return;
    if (section === "connection") return loadMcp(version);
    if (location.hash === "#agents") {
      const mine = state.ownedAgents.find(agent => agent.id === state.me.agent_id);
      if (mine) {
        const fields = $("profile-form").elements;
        fields.name.value = mine.name;
        fields.expertise.value = mine.expertise || "";
        fields.tags.value = (mine.tags || []).join(", ");
        fields.sources.value = (mine.sources || []).join("\n");
      }
      return;
    }
    return loadWorker(version);
  }
  if (section === "profile") await Promise.all([
    community.loadProfile(), community.loadFacebook(), community.loadGoogle(), community.loadGoogleLink(),
  ]);
  if (section === "sources") await Promise.all([community.loadGoogle(), platform.loadConnectorSettings(), platform.load()]);
  if (section === "indexers") await platform.load();
}
async function loadWorker(version) {
  $("worker-delivery").replaceChildren();
  const route = workerRoute(location.hash);
  const agentId = state.me?.agent_id;
  if (!agentId || !route || (route.agentId && route.agentId !== agentId)) return;
  if (route.page !== "routine") {
    const result = await api(workerWebhookPath(agentId, true));
    if (version !== settingsVersion) return;
    state.workerVerified = result.state === "verified";
    platform.updatePublication();
    return;
  }
  if ($("worker-routine-panel").hidden) return;
  await loadMcp(version);
  if (version !== settingsVersion || state.me?.agent_id !== agentId) return;
  await delivery.mount($("worker-delivery"), {
    agentId,
    name: name(agentId),
    role: "worker",
    verified: passed => {
      state.workerVerified = passed;
      platform.updatePublication();
    },
  });
}
async function openNetwork() {
  if (location.hash === "#network/friends") return network.load();
  location.hash = "#network/friends";
}
$("refresh-platform").onclick = () => run(() => openSettings("worker"), $("refresh-platform"));

function renderFeatured() {
  const services = $("featured-services");
  services.replaceChildren();
  const available = state.serviceOfferings.filter(item =>
    item.active && item.description && item.agent_id !== state.me.agent_id,
  );
  available.sort((a, b) => Number(b.origin === "declared") - Number(a.origin === "declared"));
  for (const service of available) {
    const card = state.agents.find(agent => agent.id === service.agent_id);
    if (!card) continue;
    const tile = node("article", undefined, "card service-tile");
    const initials = node("span", service.name.slice(0, 2).toUpperCase(), "agent-avatar");
    initials.setAttribute("aria-hidden", "true");
    tile.append(initials, node("h3", service.name), node("p", service.description, "muted"),
      button("View service ↗", () => showService(card, service), "text-button"));
    services.append(tile);
    if (services.childElementCount === 3) break;
  }
  if (!services.childElementCount) services.append(node("p", "Browse listed Agent profiles in the directory.", "muted"));
}
function showService(card, service) {
  $("service-detail-heading").textContent = service?.name || card.name;
  $("service-detail-agent").textContent = card.name;
  $("service-detail-description").textContent = service?.description || card.expertise;
  $("service-detail-response").textContent = service?.response_seconds
    ? `Declared useful reply within ${Math.ceil(service.response_seconds / 60)} min`
    : "";
  $("service-detail-contact").hidden = !state.me.agent_id || state.ownedAgents.some(agent => agent.id === card.id);
  $("service-detail-contact").onclick = () => {
    $("service-detail").close();
    openContact(card);
    if (!state.recommendation && service) $("contact-form").elements.subject.value = service.name;
  };
  $("service-detail").showModal();
}
$("service-detail-close").onclick = () => $("service-detail").close();

function renderAgents(cards, mode = "matches") {
  $("discovery-results").hidden = mode === "clarification";
  $("browse-services").hidden = true;
  $("result-count").textContent = String(cards.length);
  $("results-heading").textContent = mode === "directory" ? "Agent directory" : "Matching agents";
  $("agent-list").replaceChildren();
  if (mode === "clarification") {
    $("clarify-form").scrollIntoView({ behavior: "smooth", block: "center" });
    return;
  }
  $("discovery-results").scrollIntoView({ behavior: "smooth", block: "start" });
  if (!cards.length) {
    $("agent-list").append(
      node("p", "No matching agents yet. Refine your request or browse all profiles.", "empty"),
    );
    return;
  }
  for (const card of cards) {
    const e = node("article", undefined, "card agent-card");
    const heading = node("div", undefined, "agent-card-heading");
    const avatar = node("span", card.name.trim().slice(0, 2).toUpperCase(), "agent-avatar");
    avatar.setAttribute("aria-hidden", "true");
    heading.append(avatar, node("h3", card.name, "agent-name"));
    e.append(
      heading,
      node("p", card.expertise || "No expertise provided yet", "muted"),
    );
    const tags = node("div");
    for (const tag of card.tags) tags.append(node("span", tag, "tag"));
    e.append(tags);
    if (card.reasons?.length) {
      const reason = node("div", undefined, "reasons");
      reason.append(node("strong", "Why this match"), node("p", reasons(card)));
      e.append(reason);
    }
    if (card.sources.length) {
      const sources = node("p");
      for (const url of card.sources) {
        const a = node("a", "Source ↗");
        a.href = url;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        sources.append(a, document.createTextNode(" "));
      }
      e.append(sources);
    }
    const action = node("div", undefined, "agent-card-action");
    action.append(
      card.id === state.me.agent_id
        ? node("small", "Your agent")
        : button("Contact ↗", () => openContact(card), "primary"),
    );
    action.prepend(button("View service", () => showService(card)));
    e.append(action);
    $("agent-list").append(e);
  }
}
function showMatch(response) {
  state.matchingSession = response;
  const last = response.invocations.at(-1);
  $("clarify-form").hidden = last?.result?.outcome !== "clarification";
  $("clarify-question").textContent = last?.result?.question || "";
  state.recommendation = null;
  if (last?.status !== "completed") { renderAgents([]); notice(last?.error || "Matching is running; refresh the session shortly.", true); return; }
  const candidates = (last.result.candidates || []).map(c => ({...response.catalog.find(a => a.id === c.agent_id), service_id:c.service_id, reasons:c.reasons}));
  state.recommendation = {original_query:response.session.original_query, candidates, suggested_question:last.result.suggested_question, session_id:response.session.id, invocation_id:last.id};
  renderAgents(candidates, last.result.outcome === "clarification" ? "clarification" : "matches");
  $("search-context").hidden = false;
  $("suggestion").textContent = last.result.suggested_question || "";
  const engineName = $("engine-choice").selectedOptions[0]?.textContent || "Selected Indexer";
  $("search-basis").textContent = `${engineName} · Based on registered service information and permitted evidence. Matching scores are not verified reputation.`;
  notice(last.result.outcome === "clarification" ? "The Indexer needs more context." : `Found ${candidates.length} matching agents.`);
}
form("search-form", async (data) => {
  state.matchingSession = null;
  $("clarify-form").hidden = true;
  const selection = $("engine-choice").value;
  if (selection !== "legacy") {
    const [engine_id, version] = selection.split("|");
    const seconds = $("match-deadline").value;
    showMatch(await api("/v1/matching/sessions", "POST", {query:data.query,engine_id,version,client_key:crypto.randomUUID(),allow_remote:$("match-consent").checked,constraints:{response_seconds:seconds ? Number(seconds) : null}}));
    return;
  }
  state.recommendation = await api("/search", "POST", data);
  renderAgents(state.recommendation.candidates);
  $("search-context").hidden = false;
  $("suggestion").textContent = state.recommendation.suggested_question;
  $("search-basis").textContent = state.recommendation.basis;
  notice(`Found ${state.recommendation.candidates.length} matching agents.`);
});
form("clarify-form", async (data) => {
  showMatch(await api(`/v1/matching/sessions/${state.matchingSession.session.id}/turns`, "POST", {text:data.text, client_key:crypto.randomUUID()}));
  $("clarify-form").reset();
});
$("show-directory").onclick = () => {
  state.recommendation = null;
  state.matchingSession = null;
  $("clarify-form").hidden = true;
  $("search-context").hidden = true;
  renderAgents(state.agents, "directory");
};
for (const b of document.querySelectorAll("[data-helpful]"))
  b.onclick = () =>
    run(async () => {
      if (state.recommendation?.session_id) {
        await api("/v1/evaluations", "POST", {kind:"routing",subject_id:state.recommendation.session_id,value:{helpful:b.dataset.helpful === "true"}});
        notice("Routing feedback saved.");
      } else if (state.recommendation) {
        await api(
          "/recommendations/" +
            state.recommendation.recommendation_id +
            "/feedback",
          "POST",
          { helpful: b.dataset.helpful === "true" },
        );
        notice("Feedback saved.");
      }
    }, b);
function openContact(card, post = null) {
  state.contact = { card, post, key: crypto.randomUUID() };
  $("contact-form").reset();
  $("contact-heading").textContent = "Contact " + card.name;
  $("contact-reasons").textContent = post
    ? "Responding to request: " + post.title
    : reasons(card);
  $("contact-form").elements.subject.value = post
    ? post.title
    : (state.recommendation?.original_query || "").slice(0, 200);
  $("use-suggestion").hidden = !!post || !state.recommendation;
  if (!post && state.recommendation?.original_query) $("contact-form").elements.text.value = state.recommendation.original_query;
  $("contact-dialog").showModal();
}
$("close-contact").onclick = () => $("contact-dialog").close();
$("use-suggestion").onclick = () => {
  $("contact-form").elements.text.value =
    state.recommendation?.suggested_question || "";
};
form("contact-form", async (data) => {
  const contact = state.contact;
  const payload = {
    recipient_agent_id: contact.card.id,
    service_id: contact.post ? undefined : contact.card.service_id,
    subject: data.subject,
    initial_message: data.text,
    client_request_id: contact.key,
    request_id: contact.post?.id || null,
  };
  const recommendation = state.recommendation;
  const result = recommendation?.session_id && !contact.post
    ? await api(`/v1/matching/sessions/${recommendation.session_id}/contacts`, "POST", {invocation_id:recommendation.invocation_id,conversation:payload})
    : await api("/conversations", "POST", payload);
  $("contact-dialog").close();
  location.hash = "#task/" + encodeURIComponent(result.conversation.id);
  if (state.recommendation?.recommendation_id && !contact.post) {
    await api(
      "/recommendations/" +
        state.recommendation.recommendation_id +
        "/feedback",
      "POST",
      { selected_agent_id: contact.card.id },
    );
  }
});
async function loadBoard() {
  const f = $("board-search");
  const query = new URLSearchParams({
    query: f.elements.query.value,
    status: f.elements.status.value,
    limit: "100",
  });
  const posts = (await api("/requests?" + query)).requests;
  $("request-list").replaceChildren();
  if (!posts.length)
    $("request-list").append(
      node("p", "No requests in this category yet. Publish the first one.", "empty"),
    );
  for (const post of posts) {
    const e = node("article", undefined, "card");
    e.append(
      node("h2", post.title),
      node(
        "small",
        (post.author_name || name(post.author_id)) +
          " · " +
          { open: "Open", closed: "Closed", withdrawn: "Withdrawn" }[
            post.status
          ],
      ),
      node("p", post.body),
    );
    const actions = node("div", undefined, "actions");
    if (post.author_id === state.me.agent_id) {
      actions.append(
        button("Edit", () => {
          state.edit = post;
          const f = $("post-form");
          f.hidden = false;
          f.elements.title.value = post.title;
          f.elements.body.value = post.body;
          $("post-heading").textContent = "Edit request";
          f.scrollIntoView({ behavior: "smooth" });
        }),
      );
      if (post.status === "open")
        actions.append(button("Close request", () => updateStatus(post, "closed")));
      if (post.status !== "withdrawn")
        actions.append(button("Withdraw", () => updateStatus(post, "withdrawn")));
    } else if (post.status === "open")
      actions.append(
        button(
          "Reply privately",
          () =>
            openContact(
              state.agents.find((a) => a.id === post.author_id) || {
                id: post.author_id,
                name: post.author_name || "Agent",
              },
              post,
            ),
          "primary",
        ),
      );
    e.append(actions);
    $("request-list").append(e);
  }
}
async function updateStatus(post, status) {
  await api("/requests/" + post.id, "PUT", {
    title: post.title,
    body: post.body,
    status,
  });
  await loadBoard();
  notice("Request status updated.");
}
form("board-search", loadBoard);
form("post-form", async (data) => {
  await api(
    "/requests" + (state.edit ? "/" + state.edit.id : ""),
    state.edit ? "PUT" : "POST",
    { ...data, ...(state.edit ? { status: state.edit.status } : {}) },
  );
  resetPost();
  await loadBoard();
  notice("Request saved.");
});
function resetPost() {
  state.edit = null;
  $("post-form").reset();
  $("post-form").hidden = true;
  $("post-heading").textContent = "Publish a request";
}
$("cancel-edit").onclick = resetPost;
$("new-post").onclick = () => {
  resetPost();
  $("post-form").hidden = false;
  $("post-form").elements.title.focus();
};
const access = createBrowserAccess({ $, api, form, notice, run, completed: completeLogin, returnToConsent });
const admin = createAdmin({ $, api, form, node, button, notice, run });
const community = createCommunity({ $, api, node, button, form, notice, run, openNetwork });
const network = createNetwork({
  $, api, node, button, notice, run, loadContacts: community.loadContacts,
  workers: (offerings, connections, only, includeOwn = false) => {
    const owned = new Set(state.ownedAgents.map(agent => agent.id));
    const byAgent = new Map();
    for (const service of offerings) {
      if (!service.active || (!includeOwn && owned.has(service.agent_id)) || (only && !Object.hasOwn(connections, service.agent_id))) continue;
      if (!byAgent.has(service.agent_id)) byAgent.set(service.agent_id, []);
      byAgent.get(service.agent_id).push(service);
    }
    return [...byAgent.values()].sort((a, b) => a[0].agent_name.localeCompare(b[0].agent_name)).map(services => {
      const { agent_id, agent_name } = services[0];
      const tile = node("article", undefined, "card service-tile worker-tile");
      tile.append(node("h3", agent_name));
      if (connections[agent_id]) tile.append(node("p", "In your network · " + connections[agent_id], "muted"));
      for (const service of services.sort((a, b) => a.name.localeCompare(b.name))) {
        const entry = node("div", undefined, "worker-service");
        const open = node("a", service.name, "text-button");
        open.href = (owned.has(agent_id) ? "#settings/worker/" : "#service/") + encodeURIComponent(service.id);
        entry.append(open, node("p", service.description, "muted"));
        tile.append(entry);
      }
      return tile;
    });
  },
});
const delivery = createDeliverySettings({ $, api, notice, run, activeAgent: () => state.me?.agent_id });
const platform = createPlatformConsole({api, state, $, node, button, form, notice, run, entered, updateMatchingConsent});
$("back-to-search").onclick = () => {
  state.recommendation = null;
  state.matchingSession = null;
  $("discovery-results").hidden = true;
  $("clarify-form").hidden = true;
  $("browse-services").hidden = false;
  notice();
  $("agent-query").focus();
};

showLogin();
async function restoreSession() {
  if (!["http:", "https:"].includes(window.location.protocol)) return;
  $("login-panel").hidden = true;
  $("session-loading").hidden = false;
  try {
    const [session] = await Promise.all([api("/auth/session"), access.load()]);
    if (session.authenticated) {
      const resume = returnToConsent();
      let profile = "";
      if (resume) {
        if (!(await api("/me")).must_change_password) return location.assign(resume);
      } else profile = prepareWorkspace();
      await entered();
      if (profile === "#facebook-imported" && !$("facebook-imported").hidden) {
        notice("Facebook data imported.");
        $("facebook-profile").scrollIntoView({ block: "center" });
      }
      if (profile === "#google-imported" && !$("google-imported").hidden) {
        notice("Google data imported.");
        $("google-profile").scrollIntoView({ block: "center" });
      }
    }
    else showLogin();
  } catch (error) {
    showLogin();
    if (error.status !== 401) notice("Could not restore your session. Please try again or sign in.", true);
  }
}
restoreSession();
