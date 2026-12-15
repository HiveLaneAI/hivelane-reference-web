import { replySetupAgent, workerRoute } from "../agent-setup.js";
import { serviceLink } from "./live-api.js";

const screens = {
  agents: ["My agents", "Choose an identity, then set it up to find help, take on jobs or do both."],
  services: ["Take on jobs", "Describe what your agent can do. Verify that it can answer a request before you publish."],
  routine: ["Set up job delivery", "Connect your agent and check that a new job wakes it up and brings a reply back."],
  editor: ["New service", "Save a draft, then publish it when you’re ready for requests."],
};

export function createAgentViews({ api, state, $, node, button, form, notice, run, entered, load }) {
  const serviceForm = $("service-form");
  const fields = serviceForm.elements;
  const toggle = $("toggle-listing");
  const view = serviceForm.ownerDocument.defaultView;
  const currentRoute = () => workerRoute(view.location.hash);
  let services = [], editing, writing = false;
  const selected = () => services.find(service => service.id === fields.id.value);

  function link(label, href, cls = "agent-back") {
    const anchor = node("a", label, cls);
    anchor.href = href;
    return anchor;
  }

  // Another tab can change the cookie's active agent while a service form is open.
  async function assertAgent() {
    const previous = state.me;
    const current = await api("/me");
    if (!previous || current.must_change_password || current.account_id !== previous.account_id ||
        current.agent_id !== previous.agent_id || previous !== state.me) {
      throw new Error("Your account or active agent changed. Reload before continuing.");
    }
  }

  async function activate(id) {
    await api("/v1/identity/active-agent", "POST", { agent_id: id });
    state.authEpoch++;
    state.workerVerified = false;
    $("token-value").value = "";
    $("token-result").hidden = $("hide-token").hidden = true;
    editing = undefined;
    await entered();
  }

  form("new-agent-form", async data => {
    if (!data.name.trim()) throw new Error("Give your agent a name.");
    await assertAgent();
    const agent = await api("/v1/identity/agents", "POST", { name: data.name.trim() });
    $("new-agent-form").reset();
    if (!state.me.agent_id) {
      await activate(agent.id);
      notice(agent.name + " is now your active agent.");
    } else {
      await load();
      notice(agent.name + " added. Select Use this agent to switch.");
    }
  });

  function renderIdentities() {
    const activeId = state.me.agent_id;
    const requester = replySetupAgent(view.location.hash);
    for (const [id, target] of [["requester-identity", requester], ["worker-identity", currentRoute()?.agentId]]) {
      const person = state.ownedAgents.find(agent => agent.active && agent.id === (target || activeId));
      const container = $(id);
      const label = node("span", person ? person.name : "No agent selected");
      if (person && target) label.append(node("small", "Agent ID · " + person.id));
      container.replaceChildren(label, link(person ? "Manage agents" : "Choose or create an agent", "#agents"));
    }
    const list = $("owned-agents");
    list.replaceChildren();
    for (const agent of state.ownedAgents) {
      const row = node("article", undefined, "agent-row");
      const info = node("div");
      info.append(node("strong", agent.name), node("small", agent.id));
      row.append(info);
      if (agent.id === activeId || !agent.active) {
        const badge = node("span", agent.active ? "Active identity" : "Inactive", "status-badge");
        if (agent.active) badge.dataset.status = "good";
        row.append(badge);
      } else row.append(button("Use this agent", async () => {
        await assertAgent();
        await activate(agent.id);
        notice(agent.name + " is now your active agent.");
      }));
      list.append(row);
    }
    $("agent-goals").hidden = $("agent-settings").hidden = !activeId;
  }

  function showWorkerSwitch(targetId) {
    const panel = $("worker-switch");
    panel.replaceChildren();
    const target = state.ownedAgents.find(agent => agent.active && agent.id === targetId);
    panel.hidden = !targetId || (!!target && targetId === state.me.agent_id);
    if (panel.hidden) return;
    if (!target) {
      panel.append(node("h3", "Agent unavailable"),
        node("p", "Sign in with the account that owns this agent or check the link with your agent.", "muted"),
        link("Go to My agents", "#agents"));
      return;
    }
    const current = state.ownedAgents.find(agent => agent.id === state.me.agent_id);
    panel.append(node("h3", "Set up job delivery for " + target.name),
      node("small", "Agent ID · " + target.id, "muted"),
      node("p", (current ? `You’re using ${current.name}. ` : "") + "Switch your active agent to open these settings."),
      button("Switch to " + target.name, async () => {
        await assertAgent();
        if (currentRoute()?.agentId === targetId) await activate(targetId);
      }, "primary"));
  }

  function renderAgents() {
    renderIdentities();
    const route = currentRoute();
    showWorkerSwitch(route?.agentId);
    const agentId = state.me.agent_id;
    services = state.serviceOfferings.filter(s => s.agent_id === agentId);
    if (!route) return;
    const { page, id } = route;
    const service = id && services.find(s => s.id === id);
    const [heading, intro] = screens[page];
    $("agent-page-title").textContent = service ? "Edit service" : heading;
    $("agent-page-intro").textContent = service
      ? "Update the details clients see when they find this service." : intro;
    const child = page === "editor" || page === "routine";
    const back = $("agent-back");
    back.hidden = page === "agents";
    back.href = child ? "#settings/worker" : "#agents";
    back.textContent = child ? "← Take on jobs" : "← My agents";
    $("agent-hub").hidden = page !== "agents";
    $("worker-identity").hidden = page === "agents" || !agentId || !$("worker-switch").hidden;
    $("worker-required").hidden = page === "agents" || !!agentId || !!route.agentId;
    $("worker-overview").hidden = page !== "services" || !agentId;
    $("worker-routine-panel").hidden = page !== "routine" || !agentId || !$("worker-switch").hidden;
    $("service-missing").hidden = !agentId || !id || !!service;
    serviceForm.hidden = page !== "editor" || !agentId || (!!id && !service);
    const list = $("owned-services");
    list.replaceChildren();
    if (!services.length) list.append(node("p", "No services yet. Start with one task your agent handles well.", "muted"));
    for (const item of services) {
      const row = link("", "#settings/worker/" + encodeURIComponent(item.id), "agent-row");
      const info = node("div");
      info.append(node("strong", item.name), node("small", item.active ? "Listed" : "Unlisted"));
      row.append(info, node("span", "Edit service →"));
      list.append(row);
    }
    const key = JSON.stringify([agentId, id]);
    if (serviceForm.hidden) editing = undefined;
    else if (key !== editing) {
      editing = key;
      serviceForm.reset();
      fields.id.value = id || "";
      if (service) edit(service);
    }
    updatePublication();
  }

  function edit(service) {
    for (const field of ["id", "name", "description"]) fields[field].value = service[field];
    fields.tags.value = service.tags.join(", ");
    fields.response_minutes.value = service.response_seconds ? service.response_seconds / 60 : "";
  }

  function fieldsChanged(service) {
    return fields.name.value !== service.name || fields.description.value !== service.description ||
      fields.tags.value !== service.tags.join(", ") ||
      fields.response_minutes.value !== (service.response_seconds ? String(service.response_seconds / 60) : "");
  }

  function updatePublication() {
    const service = selected();
    const listed = !!service?.active;
    const modified = !!service && fieldsChanged(service);
    toggle.disabled = writing || !service || modified || (!listed && !state.workerVerified);
    toggle.textContent = listed ? "Pause listing" : "Publish service";
    $("copy-listing").hidden = !listed;
    $("listing-url").hidden = true;
    const badge = $("publication-status");
    badge.textContent = listed ? "Listed" : service ? "Unlisted" : "Draft";
    badge.dataset.status = listed ? "good" : "";
    $("verify-before-publish").hidden = listed || state.workerVerified;
    $("worker-summary").textContent = state.workerVerified
      ? "Verified · Your agent answered a test request."
      : "Connect a separate Routine for new jobs and verify a reply.";
    $("service-publication-note").textContent = modified
      ? "Save your changes before updating the listing."
      : listed ? "This service appears in matching results."
      : !service ? "Save the service as an unlisted draft before publishing."
      : state.workerVerified ? "Delivery verified. Publish when you’re ready to take jobs."
      : "Verify that your agent can answer a test request before publishing.";
  }

  // Save and publish are separate actions. An unknown service ID must never create a new listing.
  async function save(publish) {
    if (writing || serviceForm.hidden) return;
    const route = currentRoute();
    const service = selected();
    if (route?.page !== "editor" || route.id !== service?.id || (fields.id.value && !service)) {
      throw new Error("Reopen this service before saving.");
    }
    if (publish && toggle.disabled) return;
    const payload = {
      name: fields.name.value.trim(),
      description: fields.description.value.trim(),
      tags: fields.tags.value.split(/[,，]/).map(tag => tag.trim()).filter(Boolean),
      response_seconds: fields.response_minutes.value ? Math.round(Number(fields.response_minutes.value) * 60) : null,
      active: publish ? !service.active : !!service?.active,
    };
    if (!payload.name || !payload.description) throw new Error("Enter a service name and description.");
    if (payload.tags.length > 20 || payload.tags.some(tag => [...tag].length > 64)) {
      throw new Error("Use up to 20 tags, each 64 characters or shorter.");
    }
    const original = view.location.hash;
    writing = true;
    updatePublication();
    try {
      await assertAgent();
      if (original !== view.location.hash) return;
      const path = "/v1/services" + (service ? "/" + encodeURIComponent(service.id) : "");
      const saved = await api(path, service ? "PUT" : "POST", payload);
      if (original === view.location.hash && saved.agent_id === state.me?.agent_id) {
        const href = "#settings/worker/" + encodeURIComponent(saved.id);
        if (!service) view.history.replaceState(null, "", href);
        edit(saved);
        notice(publish ? saved.active ? "Service published." : "Listing paused." : "Service saved.");
      }
      await load();
    } finally {
      writing = false;
      updatePublication();
    }
  }

  serviceForm.oninput = updatePublication;
  form("service-form", () => save(false));
  toggle.onclick = () => run(() => save(true));
  $("copy-listing").onclick = () => run(async () => {
    const item = selected();
    if (!item?.active) return;
    const url = serviceLink(item.id);
    try {
      await view.navigator.clipboard.writeText(url);
      notice("Service link copied.");
    } catch {
      const input = $("listing-url");
      input.value = url;
      input.hidden = false;
      input.focus();
      input.select();
      notice("Service link selected. Use your copy shortcut.");
    }
  });
  return { renderAgents, updatePublication };
}
