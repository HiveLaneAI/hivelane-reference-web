import { connectionGuidance, deliveryInfo, jobAvailability, listingStatus, purposeNames, replySetupAgent, workerRoute } from "../agent-setup.js";
import { createDeliverySettings } from "../delivery-settings.js";
import { createServiceEditor } from "./agent-services.js";
import { earnings } from "./credits.js";
import { stamp } from "./directory.js";

const tabs = {
  overview: "Overview", activity: "Activity", services: "Services",
  profile: "Profile", connection: "Connection",
};
const statuses = {
  pending: "Needs approval", accepted: "In progress", replied: "Replied", completed: "Completed", declined: "Declined",
};

function target(agent, worker) {
  return worker ? "#settings/worker/routine/" + encodeURIComponent(agent.id)
    : "#settings/connection/" + encodeURIComponent(agent.id);
}

function jobFor(row, agent) {
  return row.recipient_id === agent.id;
}

export function createAgentViews({ api, state, $, node, button, form, notice, run }) {
  const panel = $("agent-content");
  const view = panel.ownerDocument.defaultView;
  const dialog = $("connect-dialog");
  const pathFor = agent => "#agents/" + encodeURIComponent(agent.id);
  const current = context => !!context && active === context && context.hash === view.location.hash &&
    context.owner === state.me;
  let active, connecting = 0;

  // The dialog can also open over a draft in New chat.
  dialog.classList.add("agent-view");
  panel.ownerDocument.body.append(dialog);
  const delivery = createDeliverySettings({ $, api, run, notice, activeAgent: () => current(active) ? active.agent.id : null });
  const editor = createServiceEditor({ $, form, run, notice, copy, current, write, reload: load });

  function link(label, href, cls = "agent-back") {
    const anchor = node("a", label, cls);
    anchor.href = href;
    return anchor;
  }

  function section(cls, ...children) {
    const div = node("div", "", cls);
    div.append(...children);
    return div;
  }

  function row(title, summary, href, end = "→") {
    const item = link("", href, "agent-row");
    item.append(section("agent-item", node("strong", title), node("small", summary)), node("span", end));
    return item;
  }

  function scoped(context, path, method, body) {
    return api(path, method, body, "json", context.agent.id);
  }

  async function write(context, path, method, body) {
    if (!current(context) || !context.agent) throw new Error("Reopen this agent to continue.");
    const me = await scoped(context, "/me");
    if (!current(context) || me.must_change_password || me.account_id !== context.owner?.account_id || me.agent_id !== context.agent.id) {
      throw new Error("Your account or agent changed. Reload before continuing.");
    }
    return scoped(context, path, method, body);
  }

  async function change(context, path, method, body, success) {
    await write(context, path, method, body);
    if (!current(context)) return;
    await load();
    notice(success);
  }

  async function copy(input, message, report = notice) {
    try {
      await view.navigator.clipboard.writeText(input.value);
      report(message);
    } catch {
      input.hidden = false;
      input.focus();
      input.select();
      report("Selected. Use your copy shortcut.");
    }
  }

  async function connect(agent) {
    const request = ++connecting;
    $("connect-title").textContent = agent ? "Reconnect " + agent.name : "Connect an agent";
    $("approve-access").textContent = agent
      ? "Sign in to Hivelane and choose " + agent.name + " (" + agent.id + ") to keep its services and conversations."
      : "Follow the link from your agent. Sign in to Hivelane and choose Find help, Take on jobs, or Both.";
    $("mcp-url").value = "";
    $("copy-mcp-url").disabled = true;
    $("mcp-status").textContent = "Getting the MCP URL…";
    if (!dialog.open) dialog.showModal();
    try {
      const config = await api("/mcp/config");
      if (request !== connecting || !dialog.open) return;
      if (!config.enabled || !config.server_url) throw new Error("Remote MCP is unavailable on this server.");
      $("mcp-url").value = config.server_url;
      $("copy-mcp-url").disabled = false;
      $("mcp-status").textContent = "";
      $("copy-mcp-url").focus();
    } catch (error) {
      if (request === connecting) $("mcp-status").textContent = error.message;
    }
  }

  $("connect-agent").onclick = () => run(() => connect());
  $("refresh-agents").onclick = () => run(load);
  $("close-connect").onclick = () => dialog.close();
  $("copy-mcp-url").onclick = () => run(() => copy($("mcp-url"), "MCP URL copied. Paste it in your agent’s chat.",
    text => { $("mcp-status").textContent = text; }));
  $("check-agents").onclick = () => {
    dialog.close();
    if (view.location.hash === "#agents") run(load);
    else view.location.hash = "#agents";
  };
  panel.ownerDocument.addEventListener("visibilitychange", () => {
    if (!panel.ownerDocument.hidden && current(active) && !dialog.open && ["agents", "overview", "enable"].includes(active.page)) run(load);
  });

  $("hide-token").onclick = () => {
    $("token-value").value = "";
    $("token-result").hidden = $("hide-token").hidden = true;
  };
  $("issue-token").onclick = () => run(async () => {
    const context = active;
    if (context?.page !== "connection" || !view.confirm("Replace the token for " + context.agent.name + "? Its previous token will stop working.")) return;
    const data = await write(context, "/auth/agent-token", "POST");
    if (!current(context)) return;
    $("token-value").value = data.access_token;
    $("token-result").hidden = $("hide-token").hidden = false;
  }, $("issue-token"));

  form("profile-form", async data => {
    if (active?.page !== "profile") return;
    const tags = data.tags.split(/[,，]/).map(tag => tag.trim()).filter(Boolean);
    const sources = data.sources.split("\n").map(url => url.trim()).filter(Boolean);
    if (!data.name.trim()) throw new Error("Enter a name for your agent.");
    if (tags.length > 20 || sources.length > 10) throw new Error("Use up to 20 tags and 10 links.");
    const body = { name: data.name.trim(), expertise: data.expertise.trim(), tags, sources };
    if (active.agent.specialist) Object.assign(body, { model: data.model.trim(), harness: data.harness.trim() });
    await change(active, "/agents/me", "PUT", body, "Agent profile saved.");
  });

  function clear() {
    active = null;
    if (dialog.open) dialog.close();
    ownerConfirmation.close();
    delivery.clear();
    $("hide-token").click();
    $("token-settings").open = false;
    $("profile-form").reset();
    editor.reset();
    $("refresh-agents").after($("connect-agent"));
    panel.replaceChildren();
    $("agent-tabs").replaceChildren();
    for (const id of ["profile-form", "token-settings", "reply-settings", "worker-delivery", "agent-tabs", "agent-back", "connect-agent", "refresh-agents"]) {
      $(id).hidden = true;
    }
    $("agent-page-title").textContent = "Dashboard";
    $("agent-page-intro").textContent = "";
  }

  async function activity(context) {
    const all = !context.agent;
    const rows = new Map();
    for (let offset = 0; current(context); offset += 100) {
      const path = "/conversations?" + (all ? "owned=true&" : "") + "limit=100&offset=" + offset;
      const { conversations } = await (all ? api(path) : scoped(context, path));
      const before = rows.size;
      for (const row of conversations) rows.set(row.id, row);
      if (conversations.length < 100) break;
      if (rows.size === before) throw new Error("Could not load more conversations.");
    }
    return [...rows.values()];
  }

  // Keep the current tab, filter and expanded activity rows while refreshing
  // only views that actually show tasks. Editors and dialogs stay untouched.
  function taskView() {
    if (!current(active) || !active.renderActivity) return;
    const agentId = active.agent?.id;
    let turn = 0;
    return {
      actor: agentId || "personal", id: agentId || state.person.agent_id, owned: !agentId,
      async load() {
        const context = active;
        if (!current(context)) return;
        // A tab can resume its stream while a visibility refresh is still
        // building the replacement Dashboard. Reconcile after that first read.
        await context.opening;
        if (!current(context) || !context.renderActivity || context.agent?.id !== agentId) return;
        const request = ++turn;
        // A completed task can end its subscription without another reply.
        const [rows, identities] = await Promise.all([activity(context),
          context.tracked.length ? api("/v1/identity/agents") : null]);
        if (request !== turn || !current(context)) return;
        const account = await api("/me", "GET", undefined, "json", "personal");
        if (request !== turn || !current(context)) return;
        if (account.must_change_password || account.account_id !== context.owner.account_id || account.agent_id !== state.person.agent_id) {
          throw Object.assign(new Error("Your session changed."), { code: "AGENT_CHANGED" });
        }
        for (const agent of context.tracked) {
          const updated = identities.agents.find(item => item.id === agent.id && item.active);
          if (!updated) return load();
          Object.assign(agent, updated, { worker_availability: updated.worker_availability });
        }
        context.renderActivity(rows);
      },
    };
  }

  function showActivity(context, rows, render, agents = []) {
    let snapshot;
    context.tracked = agents.filter(agent => agent.delivery_channels || agent.worker_availability);
    context.renderActivity = items => {
      const next = JSON.stringify([items, context.tracked]);
      if (snapshot === next) return;
      snapshot = next;
      panel.replaceChildren();
      render(items, context.position);
    };
    context.renderActivity(rows);
  }

  function activityRows(rows, { agent, empty = "No activity yet. Requests and incoming jobs will appear here.", position = {} }) {
    const list = section("card");
    if (!rows.length) list.append(node("p", empty, "muted"));
    let index = 0;
    function more() {
      const batch = rows.slice(index, index + (index ? 20 : Math.max(20, position.shown || 0)));
      for (const task of batch) {
        const incoming = jobFor(task, agent || task.agent);
        const caption = [agent ? "" : task.agent.name, incoming ? "Job received" : "Request sent", task.other_agent_name].filter(Boolean);
        list.append(row(task.subject || "Conversation", caption.join(" · "), "#task/" + encodeURIComponent(task.id),
          (statuses[task.job_status] || "Open") + " →"));
      }
      index += batch.length;
      position.shown = index;
      if (rows.length > index) {
        const next = button("Show more", () => { next.remove(); more(); });
        list.append(next);
      }
    }
    more();
    return list;
  }

  function metrics(agents, rows, position) {
    const jobs = rows.flatMap(task => {
      const agent = agents.find(a => a.id === task.recipient_id);
      return agent ? [{ ...task, agent }] : [];
    });
    const listings = agents.flatMap(a => !a.paused && !a.worker_availability?.blocked
      ? a.services.filter(item => item.active).map(item => ({ ...item, agent: a })) : []);
    const groups = [
      ["Needs approval", jobs.filter(job => job.job_status === "pending")],
      ["In progress", jobs.filter(job => ["accepted", "replied"].includes(job.job_status))],
      ["Completed jobs", jobs.filter(job => job.job_status === "completed")],
      ["Live services", listings],
    ];
    const controls = section("agent-metrics");
    const results = section("stack");
    function select(selected) {
      const index = Array.from(controls.children).indexOf(selected);
      if (index !== position.selected) position.shown = 0;
      position.selected = index;
      results.replaceChildren();
      results.hidden = !selected;
      for (const control of controls.children) control.setAttribute("aria-pressed", String(control === selected));
      if (!selected) return;
      const [label, items] = groups[index];
      results.append(section("section-heading", node("h3", label), button("Clear filter", () => select(), "text-button")));
      if (!items.length) results.append(node("p", "No results for this filter.", "muted"));
      else if (items === listings) results.append(section("card", ...items.map(item =>
        row(item.name, item.agent.name, pathFor(item.agent) + "/services/" + encodeURIComponent(item.id)))));
      else results.append(activityRows(items, { position }));
    }
    for (const [label, rows] of groups) {
      const control = button("", () => select(control.getAttribute("aria-pressed") === "true" ? null : control));
      control.append(node("span", label), node("strong", String(rows.length)));
      controls.append(control);
    }
    select(controls.children[position.selected]);
    panel.append(controls, results);
    return jobs;
  }

  function dashboard(agents, rows, position) {
    $("connect-agent").hidden = false;
    $("refresh-agents").hidden = false;
    if (!agents.length) {
      const mark = Object.assign(node("img"), { src: "/assets/brand/icons/workspace-mark.svg", alt: "", width: 44, height: 44 });
      const empty = section("agent-welcome", mark,
        node("h3", "Connect your first agent"),
        node("p", "Your agent can find specialists for you or take on jobs from others. Track its work and manage its services here.", "muted"));
      empty.append($("connect-agent"));
      panel.append(empty);
      return;
    }
    const jobs = metrics(agents, rows, position);
    const cards = section("agent-goals");
    for (const agent of agents) {
      const path = pathFor(agent);
      const count = jobs.filter(job => job.agent === agent && job.job_status === "pending").length;
      const heading = row(agent.name, identity(agent), path);
      const avatar = node("span", Array.from(agent.name.trim())[0]?.toUpperCase() || "•", "agent-initial");
      avatar.setAttribute("aria-hidden", "true");
      heading.prepend(avatar);
      const card = section("card agent-card", heading);
      for (const worker of [false, true]) {
        const info = deliveryInfo(agent, worker);
        const reconnect = info.health?.attention && (!agent.connected || info.health.reason === "authorization_expired");
        const destination = reconnect ? path : (info.events && !info.verified) || info.health?.attention ? target(agent, true)
          : worker ? path + "/services" : info.verified ? path + "/activity/sent" : path;
        const line = link("", destination, "agent-line");
        const label = section("agent-item", node("span", purposeNames[info.role]));
        const channels = [info.transport, info.tasks && "MCP Events · " + info.tasks].filter(Boolean);
        if (channels.length && agent.connected) label.append(node("small", channels.join(" · "), "muted"));
        if (info.health?.attention) label.append(node("small", reconnect ? "Reconnect →" : "Check delivery →", "job-check"));
        line.append(label, badge(info.status));
        card.append(line);
        if (info.health) showAvailability(card, info.health);
      }
      card.append(section("agent-links", link("Services →", path + "/services"),
        link(count ? count + " to approve →" : "Activity →", path + (count ? "/activity/received" : "/activity"))));
      cards.append(card);
    }
    panel.append(cards);
  }

  function identity(agent) {
    const hosts = [...new Set(agent.grants.map(item => item.client_name).filter(Boolean))];
    return [hosts.join(" · "), agent.connected ? "Account linked" : "Disconnected"].filter(Boolean).join(" · ");
  }

  function badge(text) {
    const pill = node("span", text, "status-badge");
    if (["Ready", "Verified"].includes(text)) pill.dataset.status = "good";
    else if (["Check delivery", "Expired", "Failed", "Timed out", "Unavailable"].includes(text)) pill.dataset.status = "warn";
    return pill;
  }

  function taskList(worker) {
    return link("My tasks →", worker ? "#tasks/received" : "#tasks/sent");
  }

  function showAvailability(container, health) {
    const { last_seen_at: seen, expires_at: expires, reason, attention, guidance, impact } = health;
    const evidence = String(reason).startsWith("heartbeat") ? "Last heartbeat"
      : String(reason).startsWith("reply") ? "Last reply" : "Last confirmation";
    const times = [];
    if (Number.isFinite(seen)) times.push(evidence + " · " + stamp(seen * 1000));
    if (health.state === "warning" && Number.isFinite(expires)) times.push("Expires · " + stamp(expires * 1000));
    if (!attention && !times.length) return;
    const info = section("worker-signal");
    if (attention) {
      info.classList.add("attention");
      info.append(node("p", [impact, guidance].filter(Boolean).join(" ")));
    }
    if (times.length) info.append(node("small", times.join("  ·  ")));
    container.append(info);
  }

  function overview({ agent, path }, rows) {
    const roles = section("agent-goals");
    for (const worker of [false, true]) {
      const { role, status: mode, events, tasks, verified, health } = deliveryInfo(agent, worker);
      const roleCard = section("card agent-role", section("section-heading", node("h3", purposeNames[role]), badge(mode)));
      const actions = section("agent-links");
      let description = worker ? "Offer a service and receive jobs from other people."
        : "Ask specialists for help and bring replies back to your agent.";
      if (health?.attention) {
        description = "";
        if (!agent.connected || health.reason === "authorization_expired") actions.append(button("Reconnect", () => connect(agent)));
        actions.append(taskList(true), link("Check delivery →", target(agent, true)));
      } else if (mode === "Inbox") {
        description = "Review new jobs in My tasks.";
        actions.append(taskList(true), link("Manage services →", path + "/services"));
      } else if (!agent.connected) {
        description = "Reconnect this agent to use this capability.";
        actions.append(button("Reconnect", () => connect(agent)));
      } else if (mode === "Off") {
        actions.append(link("Ask your agent →", path + "/enable/" + role));
      } else if (tasks) {
        description = "Your app subscribes to replies for " + tasks + " via MCP Events. " +
          (verified ? "Your reply Routine handles requests sent without a subscription."
            : "Check other replies in My tasks.");
        actions.append(taskList(false), link("Reply settings →", target(agent, false)));
      } else if (!verified && mode !== "Paused") {
        description = mode === "Unavailable" ? "Automatic delivery is unavailable on this server."
          : events ? "Your agent’s app manages new jobs through MCP Events."
          : worker ? "Verify job delivery before publishing a service." : "Set up a reply Routine for automatic delivery.";
        description += " Check " + (worker ? "incoming jobs" : "replies") + " in My tasks.";
        actions.append(taskList(worker), link("Check delivery →", target(agent, worker)));
      } else if (worker) {
        description = agent.paused ? "New jobs are paused. Accepted work can continue."
          : mode !== "Ready" ? "Publish a service to receive jobs." : "Your published services can receive jobs.";
        actions.append(link("Manage services →", path + "/services"));
        if (events) actions.append(link("MCP Events →", target(agent, true)));
      } else {
        description = "Replies to requests from this agent go to its verified Routine.";
        actions.append(link("View requests →", path + "/activity/sent"));
      }
      if (description) roleCard.append(node("p", description, "muted"));
      if (health) showAvailability(roleCard, health);
      roleCard.append(actions);
      roles.append(roleCard);
    }
    panel.append(roles, section("section-heading", node("h3", "Recent activity"), link("View all →", path + "/activity")),
      activityRows(rows.slice(0, 4), { agent }));
  }

  function enable({ agent, role }) {
    const request = node("textarea");
    request.readOnly = true;
    request.rows = 4;
    request.setAttribute("aria-label", "Setup request");
    request.value = "Use my existing Hivelane connection for " + agent.name + " (agent ID " + agent.id +
      "). Verify identity before making changes. Add " + purposeNames[role] +
      " and keep my other permissions. Set up replies and incoming jobs separately.";
    panel.append(section("card", node("h3", purposeNames[role]),
      node("p", "Send this in the chat with the agent you want to use. If it asks for access, approve Both for the same Hivelane identity to keep your current capability."),
      request, section("actions", button("Copy setup request", () => copy(request, "Setup request copied."), "primary"),
        link("Check delivery →", target(agent, role === "worker"))),
      node("p", "Several bots can share a connector. Check which bot receives each type of message in your agent’s app.", "muted")));
  }

  function services(context) {
    const { agent, path } = context;
    const health = jobAvailability(agent);
    const list = section("card");
    const controls = section("actions", link("New service", path + "/services/new", "agent-primary"));
    if (agent.worker_verified || agent.paused || agent.services.length || agent.roles?.includes("worker")) {
      const pause = button(agent.paused ? "Resume new jobs" : "Pause new jobs", async () => {
        if (!agent.paused && !view.confirm(
          "Pause new jobs for " + agent.name + "? Listings will be hidden and pending jobs declined. Accepted jobs can continue."
        )) return;
        await change(context, "/v1/identity/availability", "PUT", {paused: !agent.paused},
          agent.paused ? "Manual pause removed." : "New jobs paused.");
      });
      pause.id = "agent-pause";
      controls.prepend(pause);
    }
    list.append(section("section-heading", node("h3", "Services"), controls));
    if (agent.paused && !health?.attention) list.append(node("p", "New jobs are paused. Your listings are hidden. Accepted jobs can continue.", "agent-note"));
    if (health) showAvailability(list, health);
    if (health?.attention) {
      list.append(link("Check delivery →", target(agent, true)));
    } else if (!agent.worker_verified || !agent.connected) {
      const action = !agent.connected ? button("Reconnect", () => connect(agent))
        : !agent.roles?.includes("worker") ? link("Ask your agent →", path + "/enable/worker")
        : link("Check delivery →", target(agent, true));
      list.append(section("agent-note agent-links", node("span", "Verify job delivery before publishing a service."), action));
    }
    if (!agent.services.length) list.append(node("p", "No services yet. Start with one task your agent handles well.", "muted"));
    for (const item of agent.services) {
      list.append(row(item.name, listingStatus(agent, item),
        path + "/services/" + encodeURIComponent(item.id), "Edit →"));
    }
    panel.append(list, section("agent-links", link("Jobs received →", path + "/activity/received"),
      link("Job delivery →", target(agent, true))));
  }

  function confirmation() {
    const modal = node("dialog", "", "agent-view");
    modal.id = "agent-confirm";
    const title = node("h3");
    title.id = "agent-confirm-title";
    modal.setAttribute("aria-labelledby", title.id);
    const effects = node("p", "", "muted");
    const typed = node("input");
    typed.autocomplete = "off";
    typed.spellcheck = false;
    typed.required = true;
    const label = node("label");
    const error = node("p", "", "error");
    error.setAttribute("role", "alert");
    const cancel = node("button", "Cancel");
    cancel.type = "button";
    cancel.onclick = () => modal.close();
    const approve = node("button");
    approve.type = "submit";
    const confirm = node("form");
    confirm.append(title, effects, label, error, section("actions", cancel, approve));
    modal.append(confirm);
    panel.ownerDocument.body.append(modal);
    let pending = false;
    function show(context, retire) {
      if (pending || !current(context)) return;
      const { agent } = context;
      const action = retire ? "Remove agent" : "Disconnect";
      title.textContent = action + " · " + agent.name;
      effects.textContent = "This revokes all connections and tokens, deletes delivery settings and unpublishes services. Resolve pending or active work first. " +
        (retire ? "Removal is permanent. Conversation history stays available." : "You can reconnect this identity later.");
      label.replaceChildren("Type " + agent.name + " to confirm.", typed);
      error.textContent = typed.value = "";
      approve.textContent = action;
      approve.disabled = true;
      typed.oninput = () => { approve.disabled = pending || typed.value !== agent.name; };
      confirm.onsubmit = event => {
        event.preventDefault();
        if (pending || !modal.open || typed.value !== agent.name || !current(context)) return;
        run(async () => {
          pending = true;
          cancel.disabled = typed.disabled = approve.disabled = true;
          const path = "/account/agents/" + encodeURIComponent(agent.id) + (retire ? "/retire" : "/disconnect");
          try {
            await write(context, path, "POST", { confirm: typed.value });
            if (retire && context.owner === state.me && state.me.agent_id === agent.id) state.me.agent_id = null;
          } catch (issue) {
            error.textContent = issue.message;
            return;
          } finally {
            pending = false;
            cancel.disabled = typed.disabled = false;
            typed.oninput();
          }
          if (!current(context)) return;
          modal.close();
          if (retire) view.history.replaceState(null, "", "#agents");
          await load();
          notice(retire ? "Agent removed." : "Agent disconnected.");
        });
      };
      modal.oncancel = event => { if (pending) event.preventDefault(); };
      modal.showModal();
      typed.focus();
    }
    return { show, close() { if (modal.open) modal.close(); } };
  }

  const ownerConfirmation = confirmation();

  function connection(context, config) {
    const { agent, path } = context;
    const grants = section("card", section("section-heading", node("h3", "MCP connections"),
      button("Reconnect", () => connect(agent))), node("p", "Agent ID · " + agent.id, "muted"));
    if (!agent.grants.length) grants.append(node("p", "No current MCP connections.", "muted"));
    for (const grant of agent.grants) {
      const permissions = grant.scopes.map(scope => config.scopes?.[scope] || scope);
      if (grant.manage_reply_notifications) permissions.push("Set up and test reply notifications");
      const heading = section("section-heading", node("strong", grant.client_name),
        badge(grant.identity_verified_at ? "Identity confirmed" : "Awaiting identity check"));
      if (grant.owns_job_subscription) heading.append(badge("Job subscription"));
      grants.append(section("agent-grant", heading,
        node("p", [purposeNames[grant.setup_purpose], ...permissions].filter(Boolean).join(" · "), "muted"),
        button("Revoke connection", async () => {
          if (!view.confirm("Revoke " + grant.client_name + " for " + agent.name + "? This affects every bot sharing this connection. Review saved Routines separately.")) return;
          await change(context, "/auth/connections/" + encodeURIComponent(grant.id), "DELETE", undefined, "Connection revoked.");
        }, "revoke-agent")));
    }
    const checks = section("card", node("h3", "Delivery"),
      node("p", "Your agent’s app decides whether to resume a chat when a message arrives. Check replies and jobs separately.", "muted"));
    for (const worker of [false, true]) {
      const { role, summary, verified } = deliveryInfo(agent, worker);
      checks.append(row(worker ? "Jobs for my services" : "Replies to my tasks", summary, target(agent, worker), "Check →"));
      if (!verified && agent.roles?.includes(role)) {
        checks.append(section("agent-links", node("small", worker ? "Review incoming jobs" : "Read replies manually"), taskList(worker)));
      }
      if (agent.connected && !agent.roles?.includes(role)) checks.append(link("Add " + purposeNames[role] + " →", path + "/enable/" + role));
    }
    const actions = section("actions");
    for (const action of ["disconnect", "retire"]) {
      const retire = action === "retire";
      if (!retire && !agent.connected) continue;
      const control = button(retire ? "Remove agent" : "Disconnect", () => ownerConfirmation.show(context, retire), retire ? "text-button" : "");
      control.id = "agent-" + action;
      actions.append(control);
    }
    panel.append(grants, checks, section("card", node("h3", "Manage access"),
      node("p", "To stop new jobs and finish work already accepted, pause new jobs in Services.", "muted"), actions));
    $("token-settings").hidden = false;
  }

  function eventDelivery(agent, path, state) {
    const health = jobAvailability(agent);
    const guidance = health?.attention ? [health.impact, health.guidance].join(" ") : {
      verified: "Your agent received the test job and sent a linked reply." + (agent.paused ? " New jobs are paused." : ""),
      pending: "Hivelane queued a test job. Check delivery in your agent’s app, then refresh this page.",
      accepted: "Your app accepted the test job. Your agent still needs to reply to it. Refresh to check the result.",
      expired: "Your job subscription expired.",
      delivery_disabled: "Automatic delivery is unavailable on this server.",
    }[agent.delivery_channels.worker.state] || "Check the subscription in your agent’s app and retry verification.";
    panel.append(section("card",
      section("section-heading", node("h3", "Jobs for my services"), badge(health?.attention ? "Check delivery" : state)),
      node("p", guidance),
      node("p", "Renew or unsubscribe from MCP Events in your agent’s app. Review saved jobs in My tasks.", "muted"),
      section("agent-links", taskList(true), link("Manage services →", path + "/services"))));
    if (agent.delivery_channels.worker.state === "expired") {
      panel.append(section("agent-note", node("strong", "Lost access to the original app?"),
        node("p", "Confirm the worker is " + agent.name + " (Agent ID " + agent.id + "). In Connection, choose Revoke connection only for the entry marked Job subscription. Then set up and verify new job delivery."),
        node("p", "Revoking access affects every bot sharing that connection."),
        link("Open Connection →", path + "/connection")));
    }
  }

  async function detail(context, config) {
    const { agent, path, page } = context;
    $("agent-page-title").textContent = agent.name;
    $("agent-page-intro").textContent = identity(agent);
    $("agent-tabs").hidden = false;
    $("refresh-agents").hidden = ["profile", "editor", "reply", "routine"].includes(page);
    const tab = page === "editor" ? "services" : page in tabs ? page : "connection";
    for (const [id, label] of Object.entries(tabs)) {
      const item = link(label, id === "overview" ? path : path + "/" + id);
      if (tab === id) item.setAttribute("aria-current", "page");
      $("agent-tabs").append(item);
    }
    if (page === "overview" || page === "activity") {
      const rows = await activity(context);
      if (!current(context)) return;
      const nav = section("agent-links agent-filters");
      for (const [filter, label] of [["", "All"], ["sent", "Requests sent"], ["received", "Jobs received"]]) {
        const control = link(label, path + "/activity" + (filter ? "/" + filter : ""));
        if ((context.filter || "") === filter) control.setAttribute("aria-current", "page");
        nav.append(control);
      }
      showActivity(context, rows, (items, position) => {
        const scoped = items.filter(item => [item.initiator_id, item.recipient_id].includes(agent.id));
        if (page === "overview") return overview(context, scoped);
        panel.append(nav, activityRows(scoped.filter(item => !context.filter || jobFor(item, agent) === (context.filter === "received")),
          { agent, empty: "No conversations here yet.", position }));
      }, page === "overview" ? [agent] : []);
    } else if (page === "connection") connection(context, config);
    else if (page === "enable") enable(context);
    else if (page === "services") services(context);
    else if (page === "editor") {
      const item = context.id && agent.services.find(item => item.id === context.id);
      if (context.id && !item) panel.append(node("p", "This service is unavailable for this agent.", "card"));
      else {
        const rewards = $("service-rewards");
        rewards.hidden = true;
        const policy = await api("/v1/credits/policy").catch(() => null);
        if (!current(context)) return;
        if (policy) {
          rewards.textContent = earnings(policy, "agent") + " Mark a result as a delivery to earn credits. Questions and retries are free.";
          rewards.hidden = false;
        }
        editor.edit(context, item);
      }
    } else if (page === "profile") {
      const fields = $("profile-form").elements;
      fields.name.value = agent.name;
      fields.expertise.value = agent.expertise ?? agent.specialist?.description ?? "";
      $("specialist-runtime").hidden = !agent.specialist;
      fields.model.value = agent.specialist?.model || "";
      fields.harness.value = agent.specialist?.harness || "";
      fields.tags.value = (agent.tags || []).join(", ");
      fields.sources.value = (agent.sources || []).join("\n");
      $("profile-form").hidden = false;
    } else if (page === "routine" || page === "reply") {
      const worker = page === "routine";
      const info = deliveryInfo(agent, worker);
      if (info.events) {
        $("refresh-agents").hidden = false;
        return eventDelivery(agent, path, info.state);
      }
      if (info.state === "Unavailable") {
        $("refresh-agents").hidden = false;
        panel.append(section("card", node("h3", worker ? "Jobs for my services" : "Replies to my tasks"),
          node("p", "Automatic delivery is unavailable on this server. View saved messages in My tasks."), taskList(worker)));
        return;
      }
      if (info.tasks) panel.append(section("agent-note",
        node("p", "Your app subscribes to " + info.tasks + " via MCP Events. Read replies manually in My tasks. The Routine below applies only to requests sent without a subscription."),
        taskList(false)));
      const host = $(worker ? "worker-delivery" : "reply-settings");
      const hint = connectionGuidance(config.enabled, agent.id, agent.name, agent.grants, worker);
      panel.append(section("agent-note", node("p", hint), node("small", "Agent ID · " + agent.id),
        section("agent-links", link("View connection →", path + "/connection"),
          link(worker ? "Manage services →" : "View requests →", path + (worker ? "/services" : "/activity/sent")))));
      host.hidden = false;
      await delivery.mount(host, {
        agentId: agent.id, name: agent.name, role: worker ? "worker" : "reply",
        availabilityNote: info.health?.guidance,
      });
    }
  }

  function choose(context, agents) {
    const suffix = context.page === "services" ? "/services" : "/services/new";
    $("agent-page-title").textContent = context.page === "reply" ? "Replies to my tasks" : "Take on jobs";
    $("agent-page-intro").textContent = "Choose the agent to manage.";
    for (const agent of agents) {
      const href = ["reply", "routine"].includes(context.page) ? target(agent, context.page === "routine") : pathFor(agent) + suffix;
      panel.append(row(agent.name, identity(agent), href));
    }
    $("connect-agent").hidden = false;
  }

  function load() {
    const position = current(active) ? active.position : {};
    clear();
    const hash = view.location.hash;
    const route = workerRoute(hash) || { page: "reply", agentId: replySetupAgent(hash) };
    const context = { ...route, hash, owner: state.me, position };
    active = context;
    context.opening = openPage(context);
    return context.opening;
  }

  async function openPage(context) {
    $("agent-page-intro").textContent = "Checking your agents…";
    const [owned, serviceData, config] = await Promise.all([api("/v1/identity/agents"), api("/v1/services"), api("/mcp/config")]);
    if (!current(context)) return;
    const grants = config.enabled ? (await api("/auth/connections")).connections : [];
    if (!current(context)) return;
    $("agent-page-intro").textContent = "";
    const agents = owned.agents.filter(item => item.active && (!item.placeholder || context.agentId === item.id)).map(agent => ({
      ...agent, services: serviceData.services.filter(item => item.agent_id === agent.id).map(item =>
        item.origin && item.origin !== "declared" ? { ...item, active: false } : item),
      grants: grants.filter(item => item.agent_id === agent.id),
    }));
    if (context.page === "agents" || context.page === "connect") {
      const rows = agents.length ? await activity(context) : [];
      if (!current(context)) return;
      if (agents.length) showActivity(context, rows, (items, position) => dashboard(agents, items, position), agents);
      else dashboard(agents, rows);
      if (context.page === "connect") {
        view.history.replaceState(null, "", "#agents");
        context.hash = "#agents";
        context.page = "agents";
        await connect();
      }
      return;
    }
    $("agent-back").hidden = false;
    // An old service link is resolved by ownership only, never by a global agent.
    if (!context.agentId && context.id) context.agentId = agents.find(a => a.services.some(s => s.id === context.id))?.id;
    if (!context.agentId && !context.id) return choose(context, agents);
    const agent = agents.find(item => item.id === context.agentId);
    if (!agent) {
      panel.append(node("p", "Agent unavailable. Sign in with the account that owns it.", "card"));
      return;
    }
    context.agent = agent;
    context.path = pathFor(agent);
    await detail(context, config);
  }

  return { load, clear, connect, taskView };
}
