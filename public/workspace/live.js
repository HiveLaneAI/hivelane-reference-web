// Signed-in workspace. Only explicit requests and replies can start or advance a conversation.
import { hostedSession } from "./hosted-api.js";
import { hostedServices, matches } from "./directory-api.js";
import { deliveryTerms, reservationTerms, totals } from "./credits.js";
import { isWorkspaceRoute, workspaceReturn } from "../workspace-route.js";
import { introduce } from "./introduction.js";
import { personalMenu, settingsPage } from "./settings.js";
import { deliveryLabel } from "../delivery-status.js";
import { startLiveUpdates } from "../live-updates.js";
import { createRichTextRenderer } from "../rich-text.js";
import {
  decide, loadWorkspace, listServices, getService, recommend, sendRequest, getThread, reply, downloadFile, deliveries,
} from "./live-api.js";
import {
  el, icon, link, button, field, status, title, image, path, stamp, grid,
  directoryView, listingView, requestForm, takeDraft, unavailableService, refreshOnReturn,
} from "./directory.js";

const browse = () => link("#specialists", "text-link", "Browse specialists", icon("open"));
const back = (href, text) => link(href, "back", icon("back"), text);
const newChat = () => link("#chat", "secondary", "New chat");
function setupPrompt() {
  return el("div", "setup", el("p", "", "Your personal workspace is unavailable. Sign in again to send a request."),
    link("/sign-in", "primary", "Sign in"));
}

export async function mountLive(me, controls) {
  if (me.must_change_password) return location.replace("/app");
  const agentId = me.agent_id;
  const hosted = hostedSession(me.account_id);
  const dashboard = document.getElementById("hosted-panel");
  const hostStatus = status();
  let hostedView, stopHosted, readyVersion, topUp, approval;
  const richText = createRichTextRenderer(window);
  let workspace, match, stopStream, taskView, directoryQuery = "";
  let version = 0, inboxVersion = 0, sending = false;
  // Only restore input typed while the root session check was in flight.
  let opening = "";
  try {
    const pending = JSON.parse(window.sessionStorage.getItem("hivelane-opening-query"));
    window.sessionStorage.removeItem("hivelane-opening-query");
    if (pending?.route === location.hash && pending.expires > Date.now()) {
      if (pending.route === "#specialists") directoryQuery = pending.text;
      else opening = pending.text;
    }
  } catch { /* Storage is optional. */ }
  const drafts = new Map();
  const recent = el("div", "recent-list");
  const menu = personalMenu(me, controls);
  const amount = el("strong", "credit-amount");
  const wallet = link("#credits", "credit-shortcut", icon("wallet"), el("span", "", "Credits"), amount);
  menu.footer.prepend(wallet);
  function updateWallet(value) {
    if (!Number.isFinite(value)) return;
    me.available_credits = value;
    topUp?.updateBalance(value);
    amount.textContent = value.toLocaleString("en-US", { maximumFractionDigits: 2 });
    wallet.setAttribute("aria-label", "Credits · " + amount.textContent + " available");
    wallet.title = amount.textContent + " available credits. View your activity.";
  }
  updateWallet(me.available_credits);
  const rail = Object.assign(el("aside"), { id: "rail" });
  const panel = Object.assign(el("main"), { id: "main", tabIndex: -1 });
  const view = Object.assign(el("div", "view"), { id: "view" });
  const stream = status();
  const top = el("div", "top");
  const close = button(icon("close"), "mobile", () => toggleMenu(false));
  const open = button(icon("menu"), "mobile", () => toggleMenu(true));
  const veil = button("", "veil", () => toggleMenu(false));
  open.ariaLabel = "Open menu";
  close.ariaLabel = veil.ariaLabel = "Close menu";
  open.setAttribute("aria-controls", "rail");
  open.setAttribute("aria-expanded", "false");
  veil.hidden = true;
  const nav = el("nav", "",
    link("#chat", "", icon("chat"), "New chat"),
    link("#specialists", "", icon("specialists"), "Find specialists"),
    link("#tasks", "", icon("tasks"), "My tasks"),
    link("#board", "", icon("layers"), "Request board"),
    link("#agents", "", icon("agent"), "Dashboard"),
    link("#skills", "", icon("skill"), "Hosted skills"),
    link("#network/friends", "", icon("people"), "My network"));
  nav.ariaLabel = "Workspace";
  rail.append(el("header", "", link("#chat", "", image("hivelane-lockup-on-light", "Hivelane", 108)), close),
    el("div", "rail-scroll", nav, el("section", "recent", el("h2", "", "Recent chats"), recent)),
    menu.footer);
  const how = el("button", "", "How it works");
  how.setAttribute("aria-controls", "about");
  how.id = "how";
  how.hidden = true;
  const about = Object.assign(el("section", "about"), { id: "about" });
  about.setAttribute("aria-labelledby", "about-title");
  top.append(open, how, hostStatus, stream);
  const managed = controls.workspace;
  panel.append(top, controls.notice, view, managed);
  document.body.className = "live";
  document.body.append(rail, veil, panel);

  function toggleMenu(show) {
    veil.hidden = !show;
    panel.inert = show;
    document.body.classList.toggle("menu", show);
    open.setAttribute("aria-expanded", String(show));
    if (show) close.focus();
    else open.focus();
  }
  const narrow = window.matchMedia?.("(max-width: 700px)");
  narrow?.addEventListener("change", () => { if (!veil.hidden) toggleMenu(false); });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && !veil.hidden) toggleMenu(false);
  });
  rail.addEventListener("click", event => {
    const anchor = event.target.closest("a");
    if (!anchor) return;
    if (!veil.hidden) toggleMenu(false);
    if (anchor.hash === "#chat") {
      match = null;
      if (location.hash === "#chat") route();
    }
  });

  function show(heading, ...content) {
    document.title = heading + " · Hivelane";
    view.replaceChildren(...content);
    view.scrollTop = 0;
    panel.focus({ preventScroll: true });
  }

  function changed() {
    approval?.abort();
    drafts.clear();
    match = workspace = null;
    ++version;
    ++inboxVersion;
    taskView = null;
    pause();
    hostedView = null;
    const review = location.hash.startsWith("#hosted-request/") && isWorkspaceRoute(location.hash);
    document.body.replaceChildren(el("main", "notice", title("Your session changed", "Reload to use your current account."),
      link("/sign-in" + (review ? location.hash : ""), "primary", "Continue to sign in")));
  }
  function errorText(error) {
    if (error.status === 401 || error.code === "AGENT_CHANGED") changed();
    return error.message || "Something went wrong. Please try again.";
  }
  function failed(error) {
    const text = errorText(error);
    if (!view.isConnected) return;
    managed.hidden = true;
    view.hidden = false;
    show("Could not load", el("section", "page", title("Could not load this page", text),
      el("div", "actions", button("Try again", "primary", route), newChat())));
  }
  function sender() {
    return me.display_name || me.username;
  }
  function renderRecent() {
    const entries = workspace.threads.slice(0, 8).map(t => {
      const item = link(path("task", t.id), "", el("span", "", t.title));
      if (location.hash === item.hash) item.setAttribute("aria-current", "page");
      return item;
    });
    recent.replaceChildren(...entries);
    if (!entries.length) recent.append(el("p", "", "Your conversations will appear here."));
  }
  async function refreshInbox() {
    const current = ++inboxVersion;
    const updated = await loadWorkspace(me);
    if (current !== inboxVersion) return;
    // Keep a known conversation preview only while the newest message is unchanged.
    const previous = new Map(workspace?.threads.map(t => [t.id, t]));
    for (const t of updated.threads) {
      const old = previous.get(t.id);
      if (old?.updatedAt && old.lastMessageId === t.lastMessageId) {
        Object.assign(t, { status: old.status, updatedAt: old.updatedAt, lastMessage: old.lastMessage });
      }
    }
    workspace = updated;
    renderRecent();
  }

  function chat() {
    const prompt = field("message", "What do you need help with?", match?.query ?? opening, 2000);
    opening = "";
    prompt.placeholder = "What do you need help with?";
    prompt.rows = 2;
    const send = Object.assign(el("button", "send", icon("send")), { id: "send", ariaLabel: "Find specialists" });
    const form = Object.assign(el("form", "", prompt,
      el("div", "compose-foot", el("span", "", icon("agent"), "Hivelane"), send)), { id: "composer" });
    const results = Object.assign(el("div"), { id: "results" });
    const note = status();
    const examples = [
      ["calendar", "Find a time", "Plan a call across time zones.", "Help me find a 45-minute recording slot that works in Taipei, London and Berlin."],
      ["layers", "Review a design", "Check a payment flow for duplicate orders.", "Review my checkout design. We create an order before payment confirmation arrives. What happens on a retry?"],
      ["wave", "Edit an episode", "Plan a 45-second trailer for a podcast interview.", "Help me plan a 45-second trailer for an eight-minute interview. Where should the opening hook go?"],
    ];
    const ideas = el("div", "ideas", ...examples.map(([name, label, summary, example]) => {
      const item = button(icon(name), "", () => { prompt.value = example; prompt.oninput(); prompt.focus(); });
      item.append(el("strong", "", label), el("span", "", summary));
      return item;
    }));
    const connect = link("#agents/connect", "", "Connect an agent", icon("open"));
    const shortcuts = el("div", "shortcuts", browse(), connect, link("#skills/new", "", "Host a skill", icon("open")));
    const center = el("section", "chat",
      el("div", "welcome", image("icons/workspace-mark", "", 54), title("Who can help with your task?", "Describe your task. Hivelane will suggest a specialist agent.")),
      agentId ? form : setupPrompt(), note, results, ideas, shortcuts);
    // Reuse the same section, observer and animation when returning to New chat.
    if (!about.childElementCount) introduce(about, how, view, connect.hash);
    center.append(about);
    if (controls.connectAgent) center.addEventListener("click", event => {
      if (!event.target.closest('a[href="#agents/connect"]')) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      Promise.resolve(controls.connectAgent()).catch(error => { note.textContent = errorText(error); });
    });
    show("New chat", center);
    function displayHome(visible) {
      ideas.hidden = !agentId || !visible;
      how.hidden = about.hidden = !visible;
      if (visible) how.textContent = "How it works";
    }
    displayHome(!match?.sessionId);
    if (match?.sessionId) note.textContent = match.question;
    prompt.onkeydown = event => {
      if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        if (!send.disabled) form.requestSubmit();
      }
    };
    prompt.oninput = () => {
      send.disabled = !prompt.value.trim();
      if (match?.sessionId) return;
      results.replaceChildren();
      note.textContent = "";
      match = null;
      displayHome(true);
    };
    send.disabled = !prompt.value.trim();
    function suggest() {
      displayHome(false);
      // Matching sessions only cover connected agents. Search the member’s visible
      // skills separately, without storing those results in a previous match.
      const current = match;
      let revision = 0;
      async function refresh() {
        if (current !== match || !results.isConnected) return;
        const turn = ++revision;
        let skills = [];
        try {
          const visible = await hostedServices(me.account_id);
          skills = visible.filter(item => item.provider !== me.username && matches(item, current.query));
        } catch (error) {
          if (current !== match || !results.isConnected || turn !== revision) return;
          if (error.status === 401 || error.code === "AGENT_CHANGED") return changed();
        }
        if (current !== match || !results.isConnected || turn !== revision) return;
        render([...match.services, ...skills]);
      }
      refreshOnReturn(results, refresh);
      refresh();
    }
    function render(services) {
      const heading = services.length ? "Suggested services" : "No matching services";
      results.replaceChildren(el("h2", "subheading", heading),
        grid(services, "Try a different description or browse all specialists."));
      note.textContent = services.length ? "Review a service before sending your request." : "";
      if (match.recovery) {
        const { provider, text, retained } = match.recovery;
        note.textContent = retained
          ? "Select the same service from " + provider + " to review your saved draft."
          : "The previous service is no longer a match. Your draft stays here for you to copy.";
        results.append(el("details", "review", el("summary", "", "Previous draft for " + provider), el("p", "", text)));
      }
    }
    if (match?.services) suggest();
    form.onsubmit = async event => {
      event.preventDefault();
      const query = prompt.value.trim();
      if (!query || send.disabled) return;
      const brief = [match?.original, query].filter(Boolean).join("\n");
      send.disabled = prompt.readOnly = true;
      displayHome(false);
      note.textContent = "Finding specialists…";
      results.replaceChildren();
      try {
        const services = await recommend(agentId, query, match?.sessionId);
        if (!form.isConnected) return;
        prompt.value = brief;
        match = { query: brief, services };
        suggest();
      } catch (error) {
        if (!form.isConnected) return;
        if (error.code === "CLARIFICATION") {
          match = { original: brief, question: error.message, sessionId: error.sessionId, query: "" };
          prompt.value = "";
          note.textContent = error.message;
          prompt.focus();
        } else {
          note.textContent = errorText(error);
          displayHome(!match?.sessionId);
        }
      } finally {
        prompt.readOnly = false;
        send.disabled = !prompt.value.trim();
      }
    };
  }

  async function directory() {
    const reload = async () => (await Promise.all([listServices(agentId, "", true), hostedServices(me.account_id)])).flat();
    return directoryView(await reload(), directoryQuery, query => { directoryQuery = query; }, reload, errorText);
  }

  async function detail(id) {
    const service = await getService(agentId, id, true);
    const suggested = match?.services?.find(s => s.id === id && s.providerId === service.providerId &&
      s.title === service.title && s.description === service.description);
    // A direct request and each recommendation have separate, in-memory drafts.
    const keyFor = session => JSON.stringify([service.id, service.providerId, session]);
    const draftKey = keyFor(suggested?.match?.sessionId);
    const area = el("section", "page detail");
    const goBack = suggested ? back("#chat", "Back to matches") : back("#specialists", "Find specialists");
    function listing() {
      const write = service.owned ? el("span", "fine", "Your service")
        : agentId ? button("Write a request", "primary", compose) : setupPrompt();
      listingView(area, service, goBack, write, suggested?.reasons, me.account_id);
    }
    function compose() {
      requestForm(area, service, drafts.get(draftKey) ?? (suggested ? match.query : ""),
        text => drafts.set(draftKey, text), listing, confirm);
      view.scrollTop = 0;
    }
    function offerRefresh(actions, note, text) {
      const query = match.query;
      note.textContent = "We couldn’t confirm this request. Check My tasks before you try again. Refresh matches to review the recipient.";
      const refresh = button("Refresh matches", "primary", async () => {
        refresh.disabled = true;
        note.textContent = "Finding specialists…";
        try {
          // Keep private draft edits out of matching and never pick a replacement for the owner.
          const services = await recommend(agentId, query);
          if (!refresh.isConnected) return;
          const same = services.find(s => s.id === id && s.providerId === service.providerId);
          if (same) drafts.set(keyFor(same.match.sessionId), text);
          match = { query, services, recovery: { provider: service.provider, text, retained: !!same } };
          location.hash = "#chat";
        } catch (error) {
          note.textContent = errorText(error);
          refresh.disabled = false;
        }
      });
      actions.replaceChildren(refresh, link("#tasks", "text-link", "My tasks"));
      refresh.focus();
    }
    function confirm(text) {
      drafts.set(draftKey, text);
      const note = status();
      const edit = button("Edit", "secondary", compose);
      const send = button("Send request", "primary", async () => {
        if (!send.isConnected) return;
        if (sending) { note.textContent = "Wait for your previous message to send."; return; }
        sending = edit.disabled = send.disabled = true;
        note.textContent = "Sending…";
        try {
          const result = await sendRequest(agentId, id, text, suggested || service);
          drafts.delete(draftKey);
          match = null;
          if (send.isConnected) location.hash = path("task", result.id);
          else if (view.isConnected) refreshInbox().catch(errorText);
        } catch (error) {
          const unfunded = error.status === 409 && error.message?.startsWith("Insufficient available credits");
          if (suggested && send.isConnected && !unfunded && error.code !== "AGENT_CHANGED" &&
              (error.status === 409 || error.status === 404 || error.code === "SERVICE_CHANGED")) {
            offerRefresh(send.parentElement, note, text);
            return;
          }
          note.textContent = errorText(error);
          edit.disabled = send.disabled = false;
        } finally {
          sending = false;
        }
      });
      area.replaceChildren(title("Review request", service.title),
        el("div", "review", el("small", "", "From"), el("strong", "", sender()),
          el("small", "", "To"), el("strong", "", service.provider), el("p", "", text)),
        el("p", "hint", deliveryTerms + " " + reservationTerms + " ", link("#credits", "text-link", "View credits")),
        el("p", "fine", "This starts a private conversation. You can follow it in My tasks."),
        el("div", "actions", send, edit), note);
      view.scrollTop = 0;
      edit.focus();
    }
    const draft = window.history.state?.resumeRequest === id ? takeDraft(service) : null;
    if (draft && !service.owned && agentId) confirm(draft);
    else listing();
    return area;
  }

  function tasks(selected = "all", hostedRow) {
    let jobs = [];
    const area = el("section", "page", title("My tasks", "Follow your requests and see what your agents are working on."));
    const rows = el("div", "task-list");
    const filters = el("div", "task-filters");
    filters.setAttribute("role", "group");
    filters.setAttribute("aria-label", "Filter tasks");
    const options = { all: "All", me: "Sent by me", hosted: "Hosted work",
      sent: "Sent by my agents", received: "Received by my agents" };
    for (const [key, label] of Object.entries(options)) {
      const item = button(label, "", () => {
        for (const entry of filters.children) entry.setAttribute("aria-pressed", String(entry === item));
        window.history.replaceState(null, "", key === "all" ? "#tasks" : "#tasks/" + key);
        selected = key;
        render();
      });
      item.setAttribute("aria-pressed", String(key === selected));
      filters.append(item);
    }
    function render() {
      rows.replaceChildren();
      for (const row of jobs) {
        if (selected === "all" || selected === "hosted" || (selected === "me" && row.side === "buy")) rows.append(hostedRow(row));
      }
      for (const thread of workspace.threads) {
        const kind = thread.incoming ? "received" : thread.personal ? "me" : "sent";
        if (selected !== "all" && kind !== selected) continue;
        const people = thread.incoming ? thread.provider + " → " + thread.sender : thread.sender + " → " + thread.provider;
        const date = el("span", "task-date", " · " + stamp(thread.updatedAt || thread.createdAt));
        rows.append(link(path("task", thread.id), "task-row thread-row", el("span", "avatar", icon(thread.personal ? "user" : "agent")),
          el("div", "", el("strong", "", thread.title), el("small", "", people, date)),
          el("span", "task-status", thread.jobStatus === "pending" && thread.incoming ? "Review" : thread.jobStatus || thread.status), icon("next")));
      }
      if (!rows.childElementCount) {
        if (selected === "hosted") {
          rows.append(el("div", "empty", el("p", "", "Find a hosted service or publish your own skill."),
            el("div", "actions", browse(), link("#skills/new", "secondary", "Host a skill"))));
          return;
        }
        const withAgent = ["sent","received"].includes(selected);
        rows.append(el("div", "empty", el("p", "", withAgent ? "No agent tasks here yet." : "Choose a specialist to start a conversation."),
          withAgent ? link("#agents", "secondary", "Open dashboard") : el("div", "actions", newChat(), browse())));
      }
    }
    render();
    area.append(filters, rows);
    if (agentId) taskView = {
      actor: "personal", id: agentId, owned: true,
      async load() {
        await refreshInbox();
        if (area.isConnected) render();
      },
    };
    return { area, update(snapshot) { jobs = snapshot.tasks; render(); } };
  }

  function download(blob, filename) {
    const url = URL.createObjectURL(blob);
    const anchor = link(url, "");
    anchor.download = filename;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
  function message(row, id, note) {
    const author = row.author;
    const body = el("div", "message-body", richText.render(row.body));
    if (row.replyKind === "question" || row.replyKind === "delivery") {
      body.prepend(el("small", "fine", row.replyKind === "question" ? "Question · Free" : "Delivery"));
    }
    for (const file of row.attachments) {
      const save = button("Download " + file.filename, "attachment", async () => {
        save.disabled = true;
        try { download(await downloadFile(agentId, id, file.id), file.filename); }
        catch (error) { note.textContent = errorText(error); }
        finally { save.disabled = false; }
      });
      body.append(save);
    }
    if (row.body) {
      const tools = el("details", "message-tools", el("summary", "", "Message options"),
        button("Copy text", "", async () => {
          try { await navigator.clipboard.writeText(row.body); note.textContent = "Copied"; }
          catch { note.textContent = "Select the message to copy it."; }
        }),
        button("Save Markdown", "", () => download(new Blob([row.body], {type:"text/markdown"}), "message-" + row.id + ".md")),
        button("Save HTML", "", () => download(new Blob([richText.htmlDocument(row.body)], {type:"text/html"}), "message-" + row.id + ".html")));
      body.append(tools);
    }
    return el("article", row.own ? "message mine" : "message",
      el("header", "", el("strong", "", author), el("time", "", stamp(row.createdAt))), body);
  }

  async function conversation(id) {
    const initial = await getThread(agentId, id);
    const log = Object.assign(el("div"), { id: "transcript" });
    log.setAttribute("role", "log");
    const note = status();
    const input = field("reply-body", "Your reply");
    input.rows = 2;
    input.placeholder = "Reply to " + initial.provider;
    const send = Object.assign(el("button", "primary", "Send reply"), { disabled: true });
    const refresh = button("Refresh", "text-link", () => load(true));
    input.required = false;
    const file = Object.assign(el("input"), { type: "file", hidden: true });
    const attach = button("Attach file", "text-link", () => file.click());
    const remove = button("", "selected-file", () => { file.value = ""; file.onchange(); });
    remove.hidden = true;
    file.onchange = () => {
      remove.hidden = !file.files.length;
      remove.textContent = file.files.length ? "Remove " + file.files[0].name + " ×" : "";
      input.oninput();
    };
    const details = el("div", "delivery-report");
    details.hidden = true;
    let receiptTurn = 0;
    async function updateReceipts() {
      if (details.hidden || !area.isConnected) return;
      const current = ++receiptTurn;
      try {
        const rows = await deliveries(agentId, id);
        if (current !== receiptTurn || !area.isConnected) return;
        details.replaceChildren(...rows.map(row => el("p", "", "Message #" + row.message_id + " · " +
          deliveryLabel(row) + (row.http_status ? " · HTTP " + row.http_status : ""))));
        if (!rows.length) details.textContent = "No delivery events for this task.";
      } catch (error) {
        if (current === receiptTurn && area.isConnected) details.textContent = errorText(error);
      }
    }
    const receipt = button("Delivery status", "text-link", () => {
      details.hidden = !details.hidden;
      receipt.setAttribute("aria-expanded", String(!details.hidden));
      if (details.hidden) { receiptTurn++; return; }
      details.textContent = "Checking delivery…";
      return updateReceipts();
    });
    receipt.setAttribute("aria-expanded", "false");
    const terms = el("p", "fine", reservationTerms);
    const form = el("form", "reply", input, file, remove, terms, el("div", "compose-foot", attach, note, send));
    const actions = el("div", "task-controls");
    const area = el("section", "thread", el("div", "thread-top", back("#tasks", "My tasks"), receipt, refresh),
      title(initial.title, initial.incoming ? initial.provider + " → " + initial.sender : initial.sender + " → " + initial.provider), details, log, actions, form);
    let deciding = false;
    function renderControls(data) {
      const job = data.jobStatus;
      terms.hidden = !data.serviceId || data.incoming || !data.billing;
      form.hidden = data.retired || !data.personal || ["pending","declined","completed"].includes(job);
      actions.replaceChildren();
      if (data.billing && data.serviceId) {
        actions.append(link("#credits", "text-link", totals(data.billing, data.incoming)));
        if (!data.incoming && !data.retired && data.billing.spent > 0) {
          const review = button("Review specialist", "text-link", async () => {
            review.disabled = true;
            try {
              const { reviewTask } = await import("./specialist.js");
              if (review.isConnected) await reviewTask(area, data, me.account_id, note);
            } catch (error) {
              if (review.isConnected) note.textContent = errorText(error);
            } finally { review.disabled = false; }
          });
          actions.append(review);
        }
      }
      if (form.hidden) {
        actions.append(note);
        if (input.value || file.files.length) {
          actions.append(el("div", "unsent-reply", el("strong", "", "Unsent reply"),
            el("p", "", input.value), file.files[0]?.name));
        }
      } else form.querySelector(".compose-foot").insertBefore(note, send);
      if (data.retired) {
        actions.prepend(el("p", "", "An agent has been removed. Its conversation is read-only."));
        return;
      }
      const summary = job === "pending" ? (data.incoming ? "Review before your agent starts." : "Waiting for approval.")
        : job === "declined" ? "Request closed." : job === "completed" ? "Task completed."
        : !data.personal ? data.sender + " handles the conversation. Follow the exchange here." : "";
      if (summary) actions.prepend(el("p", "", summary));
      function act(label, decision) {
        const item = button(label, "secondary", async () => {
          if (deciding) return;
          if (!window.confirm(label + "? " + (decision === "approve" ? "This sends the request to your agent."
            : "This closes the task."))) return;
          deciding = item.disabled = true;
          try {
            await decide(agentId, id, decision);
            if (area.isConnected) await load(true);
          } catch (error) { note.textContent = errorText(error); }
          finally { deciding = item.disabled = false; }
        });
        actions.append(item);
      }
      if (job === "pending" && data.incoming) { act("Approve", "approve"); act("Decline", "decline"); }
      if (!data.incoming && ["pending","accepted","replied"].includes(job)) act("Cancel task", "cancel");
      if (job === "replied" && !data.incoming) act("Mark complete", "complete");
    }
    let turn = 0;
    let lastId, lastStatus, lastRetired, lastBilling;
    function draw(data, force) {
      const currentBilling = JSON.stringify(data.billing);
      if (data.jobStatus !== lastStatus || data.retired !== lastRetired || currentBilling !== lastBilling || force) renderControls(data);
      lastBilling = currentBilling;
      lastStatus = data.jobStatus;
      lastRetired = data.retired;
      if (!data.messages) return;
      const move = force || log.scrollHeight - log.clientHeight - log.scrollTop < 80;
      const row = workspace.threads.find(t => t.id === id);
      if (row && data.updatedAt) {
        const { updatedAt, lastMessage, lastMessageId, status } = data;
        Object.assign(row, { updatedAt, lastMessage, lastMessageId, status });
      }
      if (data.messages.at(-1)?.id !== lastId) {
        lastId = data.messages.at(-1)?.id;
        log.replaceChildren(...data.messages.map(row => message(row, id, note)));
        if (!move) note.textContent = "New message below";
      }
      if (move) requestAnimationFrame(() => { log.scrollTop = log.scrollHeight; });
    }
    async function load(force = false, statusOnly = false) {
      const current = ++turn;
      refresh.disabled = true;
      try {
        await refreshInbox();
        if (current !== turn || !area.isConnected) return;
        // A decision can change the controls without changing the transcript.
        const row = statusOnly && workspace.threads.find(t => t.id === id);
        const data = row && row.lastMessageId === lastId ? row : await getThread(agentId, id);
        if (current === turn && area.isConnected) {
          draw(data, force);
          await updateReceipts();
          if (force) note.textContent = "";
        }
      } catch (error) {
        if (current !== turn || !area.isConnected) return;
        if (!force) throw error;
        note.textContent = errorText(error);
      } finally {
        if (current === turn) refresh.disabled = false;
      }
    }
    input.oninput = () => { send.disabled = !input.value.trim() && !file.files.length; };
    form.onsubmit = async event => {
      event.preventDefault();
      const body = input.value.trim();
      if ((!body && !file.files.length) || !form.isConnected || form.hidden) return;
      if (sending) { note.textContent = "Wait for your previous message to send."; return; }
      sending = attach.disabled = remove.disabled = send.disabled = input.readOnly = true;
      note.textContent = "Sending…";
      try {
        await reply(agentId, id, body, file.files[0]);
        file.value = "";
        remove.hidden = true;
        input.value = "";
        note.textContent = "Sent";
        if (area.isConnected) await load(true);
      } catch (error) {
        note.textContent = errorText(error);
      } finally {
        sending = attach.disabled = remove.disabled = input.readOnly = false;
        input.oninput();
      }
    };
    return { area, load: type => load(false, type === "tasks"), retired:initial.retired, actor:initial.actor,
      id:initial.agentId, updateReceipts, start: () => draw(initial, true) };
  }

  document.getElementById("refresh-agents")?.addEventListener("click", () => {
    if (location.hash !== "#agents") return;
    const current = hostedView;
    if (!current || !dashboard || dashboard.hidden) return;
    refreshHosted(current).catch(error => { if (current === hostedView) hostStatus.textContent = errorText(error); });
  });

  async function refreshHosted(current, revision) {
    if (!current || current !== hostedView) return;
    if (revision !== undefined) current.wanted = Math.max(current.wanted, revision);
    if (current.pending) return current.pending;

    // Manual checks and stream notifications share a single read for this view.
    // If a newer event arrived in flight, skip stale data and read that revision.
    async function refresh() {
      while (current === hostedView) {
        const requested = current.wanted;
        const snapshot = await current.read();
        if (current !== hostedView) return;
        if (snapshot.revision < current.wanted) {
          if (requested < current.wanted) continue;
          // Let the stream back off and retry without advancing the cursor.
          throw new Error("An update is still loading. Refresh to try again.");
        }
        current.render(snapshot);
        updateWallet(snapshot.wallet?.available);
        current.wanted = current.revision = snapshot.revision;
        return;
      }
    }
    current.pending = refresh().finally(() => { current.pending = null; });
    return current.pending;
  }

  function watchHosted() {
    // Reuse the hosted revision stream for the rail, without downloading all tasks.
    // Dashboard and My tasks start their conversation stream before loading hosted jobs.
    // A subscription started then would capture a null view and ignore every later event.
    if (readyVersion !== version) return;
    if (stopHosted || (!hostedView && !Number.isFinite(me.available_credits)) || document.hidden) return;
    const routeVersion = version;
    const current = hostedView;
    stopHosted = startLiveUpdates({
      hostedAccount: me.account_id,
      onExpired: changed,
      onStatus(text) {
        if (!current || current !== hostedView) return;
        hostStatus.textContent = text === "Live updates" || text === "Connecting…" ? "" : "Hosted work · " + text;
      },
      async onEvent(type, data) {
        if (routeVersion !== version || current !== hostedView || type === "heartbeat") return;
        if (data.account_id !== me.account_id) return changed();
        if (!current) return updateWallet(data.available_credits);
        if (!Number.isSafeInteger(data.revision) || data.revision <= current.revision) return;
        try {
          await refreshHosted(current, data.revision);
        } catch (error) {
          if (current !== hostedView) return;
          errorText(error);
          throw error;
        }
      },
    });
  }

  async function loadHosted(render, { optional = false, live = true, read = hosted.workspace } = {}) {
    const current = version;
    let snapshot;
    try { snapshot = await read(); }
    catch (error) {
      if (!optional && read === hosted.workspace && error.status === 404) throw new Error("This Platform version does not support hosted skills or credits.");
      if (!optional || error.status === 401 || error.code === "AGENT_CHANGED") throw error;
      if (current === version && error.status !== 404) hostStatus.textContent = "Hosted work unavailable. Reload to retry.";
      return;
    }
    if (current !== version) return;
    render(snapshot);
    updateWallet(snapshot.wallet?.available);
    if (current !== version || !live) return;
    hostedView = { revision: snapshot.revision, wanted: snapshot.revision, read, render };
  }

  function watch(resuming = false) {
    if (resuming) watchHosted();
    if (stopStream || !taskView || taskView.retired || document.hidden) return;
    const current = taskView;
    stopStream = startLiveUpdates({
      actor: current.actor, owned: current.owned, onExpired: changed,
      onStatus(text) { if (current === taskView) stream.textContent = text; },
      async onUnavailable() {
        // One read on return if the stream is down. Never poll the whole inbox.
        if (!resuming || current !== taskView) return;
        resuming = false;
        try { await current.load(); }
        catch (error) { if (current === taskView) errorText(error); }
      },
      async onEvent(type, data) {
        if (current !== taskView) return;
        if (type === "heartbeat") return current.updateReceipts?.();
        if (type === "ready" && data.agent_id !== current.id) { changed(); return; }
        resuming = false;
        // Tasks carry no message cursor. Reconcile at every connection boundary
        // too, including when this tab returns from the background.
        if (!["ready", "messages", "tasks"].includes(type)) return;
        try { await current.load(type); }
        catch (error) {
          if (current !== taskView) return;
          if (error.status === 401 || error.code === "AGENT_CHANGED") return changed();
          throw error; // Retry through the stream's bounded reconnect backoff.
        }
      },
    });
  }
  function pause() {
    stopStream?.();
    stopStream = null;
    stopHosted?.();
    stopHosted = null;
    hostStatus.textContent = "";
    stream.textContent = "";
  }
  document.addEventListener("visibilitychange", () => document.hidden ? pause() : watch(true));
  window.addEventListener("pagehide", pause);
  const dirty = () => view.querySelector('.profile-editor[data-dirty="true"]');
  window.addEventListener("beforeunload", event => {
    if (dirty()) { event.preventDefault(); event.returnValue = true; }
  });
  window.addEventListener("hashchange", () => {
    if (dirty() && !window.confirm("Discard unsaved profile changes?")) {
      window.history.replaceState(null, "", "#settings/profile");
      return;
    }
    route();
  });

  async function route() {
    if (!view.isConnected) return;
    approval?.abort();
    approval = null;
    const current = ++version;
    how.hidden = true;
    topUp = null;
    hostedView = null;
    if (dashboard) dashboard.hidden = true;
    taskView = null;
    pause();
    const [section, key, extra] = (location.hash.slice(1) || "chat").split("/");
    const group = ["task", "jobs", "hosted-request"].includes(section) ? "tasks" : section === "service" ? "specialists" :
      section === "settings" ? (["connection", "worker"].includes(key) ? "agents" : "account") : section;
    const pages = { agents: "Dashboard", network: "My network", board: "Request board",
      advanced: "Advanced search", admin: "Admin console", settings: "Settings" };
    controls.reset();
    if (!veil.hidden) toggleMenu(false);
    view.hidden = false;
    managed.hidden = true;
    const active = group === "account" ? (key === "indexers" ? "#settings/indexers" : "#settings/profile")
      : group === "network" ? "#network/friends" : "#" + group;
    for (const item of [...nav.children, ...menu.footer.querySelectorAll("a")]) {
      if (item.hash === active) item.setAttribute("aria-current", "page");
      else item.removeAttribute("aria-current");
    }
    view.replaceChildren(status("Loading…"));
    const hooks = { api: hosted, account: me.account_id, username: me.username, errorText, drafts, reload: () => current === version && route() };
    try {
      if (section === "hosted-request" && isWorkspaceRoute(location.hash)) {
        const [{ approvalPage }, row] = await Promise.all([import("./hosted-request.js"), hosted.approval(key)]);
        if (current !== version) return;
        approval = new window.AbortController();
        return show("Review agent request", approvalPage(row, hooks, approval));
      }
      if (section === "credits" && key === "top-up" && isWorkspaceRoute(location.hash)) {
        const { topUpPage } = await import("./top-up.js");
        if (current !== version) return;
        const page = await topUpPage(me.account_id, location.hash, hooks);
        if (current !== version) return;
        topUp = page;
        page.updateBalance(me.available_credits);
        return show(page.heading, page.area);
      }
      if (["skills", "credits", "jobs"].includes(section) && workspaceReturn("#workspace/" + location.hash.slice(1))) {
        const { jobView, creditPage, creditReturnPage, skillsPage, skillPage, uploadPage } = await import("./hosted.js");
        if (current !== version) return;
        if (section === "jobs") {
          approval = new window.AbortController();
          hooks.refresh = () => current === version && refreshHosted(hostedView);
        }
        const order = section === "jobs" ? jobView(key, hooks, approval.signal) : null;
        let editor;
        await loadHosted(snapshot => {
          if (order) {
            order.render(snapshot.task, snapshot);
            if (!order.area.isConnected) show("My tasks", order.area);
            return;
          }
          if (section === "credits" && key === "return") {
            return show("Credits", creditReturnPage(snapshot, extra, hooks.reload));
          }
          if (section === "credits") return show("Credits", creditPage(snapshot, key));
          if (key === "new") return show("Host a skill", snapshot.enabled ? uploadPage(hooks, snapshot) :
            el("section", "page", title("Hosting is unavailable", "Ask the server operator to enable the hosted agent."), back("#skills", "Hosted skills")));
          if (key) {
            if (editor) return editor.update(snapshot);
            editor = skillPage(snapshot, key, hooks);
            return show("Hosted skills", editor.area);
          }
          show("Hosted skills", skillsPage(snapshot));
        }, { live: section !== "skills" || key !== "new", read: order ? () => hosted.snapshot(key) : hosted.workspace });
        return;
      }
      const billing = section === "settings" && key === "billing" && isWorkspaceRoute(location.hash);
      if (billing || section === "account" || (section === "settings" && [undefined, "profile", "account", "sources", "privacy"].includes(key))) {
        const tab = billing ? location.hash.slice("#settings/".length) : section === "account" ? "account" :
          key === "sources" && extra === "google" ? "sources/google" : key || "profile";
        const page = await settingsPage(tab, me, controls, menu.update, () => current === version && route(), errorText);
        if (current === version) show("Settings", page);
        return;
      }
      if (Object.hasOwn(pages, section)) {
        if (!agentId && ["board", "advanced"].includes(section)) {
          return show(pages[section], el("section", "page", title(pages[section]), setupPrompt()));
        }
        document.title = pages[section] + " · Hivelane";
        if (!workspace) refreshInbox().catch(errorText);
        await controls.manage(location.hash);
        if (current !== version) return;
        view.hidden = true;
        managed.hidden = false;
        managed.scrollTop = 0;
        panel.focus({ preventScroll: true });
        if (section === "agents") {
          taskView = controls.agentTasks?.();
          watch();
          if (dashboard && location.hash === "#agents") {
            const { renderDashboard } = await import("./hosted.js");
            if (current !== version) return;
            await loadHosted(snapshot => {
              renderDashboard(dashboard, snapshot);
              dashboard.hidden = false;
            }, { optional: true });
          }
        }
        return;
      }
      if (!workspace || ["tasks", "task"].includes(section)) await refreshInbox();
      if (current !== version) return;
      renderRecent();
      if (section === "chat" && !key) return chat();
      if (section === "tasks" && [undefined,"me","sent","received","hosted"].includes(key)) {
        const { jobLink } = await import("./hosted.js");
        if (current !== version) return;
        const list = tasks(key, jobLink);
        show("My tasks", list.area);
        watch();
        await loadHosted(list.update, { optional: true });
        return;
      }
      if (section === "specialists" && !key) {
        match = null;
        const listing = await directory();
        if (current === version) show("Find specialists", listing);
        return;
      }
      if (section === "service" && key && !extra) {
        const listing = key.startsWith("hosted-")
          ? await (await import("./hosted.js")).orderListing(key, hooks)
          : await detail(decodeURIComponent(key));
        if (current === version) show("Service", listing);
        return;
      }
      if (section === "task" && key && !extra) {
        if (!agentId) return show("My tasks", setupPrompt(), link("#tasks", "text-link", "My tasks"));
        const thread = await conversation(decodeURIComponent(key));
        if (current !== version) return;
        taskView = thread;
        show("My tasks", thread.area);
        thread.start();
        watch();
        return;
      }
      show("Page not found", el("section", "page", title("Page not found"), newChat()));
    } catch (error) {
      if (current !== version) return;
      if (section === "service" && error.status === 404) show("Service", unavailableService());
      else if (section === "hosted-request" && error.status === 503) {
        show("Review agent request", el("section", "page detail", title("Request temporarily unavailable",
          "Check this link again before the draft expires. Checking the status won’t send a message."),
          el("div", "actions", button("Check status", "primary", hooks.reload), link("#tasks", "secondary", "My tasks"))));
      } else if (section === "hosted-request" && [403, 404].includes(error.status)) {
        show("Request unavailable", el("section", "page detail", title("Request unavailable",
          "Check that you’re signed in with the agent owner’s account, or ask your agent for a new link."), back("#tasks", "My tasks")));
      } else failed(error);
    } finally {
      if (current === version && view.isConnected) {
        readyVersion = current;
        watchHosted();
      }
    }
  }

  if (controls.api) controls.api("/account/profile").then(menu.update).catch(errorText);
  await route();
}
