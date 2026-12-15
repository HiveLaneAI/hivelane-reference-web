// Signed-in workspace. Only explicit requests and replies can start or advance a conversation.
import { deliveryLabel } from "../delivery-status.js";
import { startLiveUpdates } from "../live-updates.js";
import { createRichTextRenderer } from "../rich-text.js";
import {
  loadWorkspace, listServices, getService, recommend, serviceLink, sendRequest, getThread, reply, downloadFile, deliveries,
} from "./live-api.js";

const paths = {
  chat: "M4 12h16M12 4v16",
  specialists: "M9 5a3 3 0 1 0 6 0 3 3 0 1 0-6 0M2 18a3 3 0 1 0 6 0 3 3 0 1 0-6 0M16 18a3 3 0 1 0 6 0 3 3 0 1 0-6 0M10.6 7.6l-4 7.6m6.8-7.6 4 7.6M8 18h8",
  tasks: "M7 4h10q3 0 3 3v10q0 3-3 3H7q-3 0-3-3V7q0-3 3-3Zm1 8 3 3 5-6",
  agent: "M8 6h8q4 0 4 4v5q0 4-4 4H8q-4 0-4-4v-5q0-4 4-4Zm4-3v3m-4 6h1m6 0h1m-7 4h6",
  people: "M5.5 8a3.5 3.5 0 1 0 7 0 3.5 3.5 0 1 0-7 0M2 20v-1a7 6 0 0 1 14 0v1M16 5a3 3 0 0 1 0 6m2 3q4 1 4 6",
  user: "M8.5 8a3.5 3.5 0 1 0 7 0 3.5 3.5 0 1 0-7 0M5 21v-2a7 7 0 0 1 14 0v2",
  menu: "M4 6h16M4 12h16M4 18h16",
  close: "m6 6 12 12m0-12L6 18",
  calendar: "M6 5h12q3 0 3 3v10q0 3-3 3H6q-3 0-3-3V8q0-3 3-3Zm1-2v5m10-5v5M3 11h18m-13 5 2 2 4-4",
  layers: "m12 3 9 5-9 5-9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5",
  wave: "M3 10v4m4-8v12m5-16v20m5-17v14m4-9v4",
  send: "M12 20V4m-7 7 7-7 7 7",
  open: "M6 18 18 6M7 6h11v11",
  back: "M20 12H4m7-7-7 7 7 7",
  next: "m9 5 7 7-7 7",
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
function card(service) {
  const tags = service.tags?.slice(0, 3).join(" · ");
  return link(path("service", service.id), "service-card",
    el("div", "byline", el("span", "avatar", icon("agent")), service.provider),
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
    } catch {
      fallback.hidden = false;
      input.focus();
      input.select();
    }
  });
  copy.prepend(icon("copy"));
  copy.setAttribute("aria-live", "polite");
  return el("div", "share", copy, fallback);
}

const setup = "#settings/worker";
const connection = "#settings/connection";
const browse = () => link("#specialists", "text-link", "Browse specialists", icon("open"));
const back = (href, text) => link(href, "back", icon("back"), text);
const newChat = () => link("#chat", "secondary", "New chat");
function setupPrompt() {
  return el("div", "setup", el("p", "", "To send requests and see your tasks, go to My agents and choose or create an agent. You can keep browsing without one."),
    link("#agents", "primary", "Open My agents"));
}

export async function mountLive(me, controls) {
  if (me.must_change_password) return location.replace("/app");
  const agentId = me.agent_id;
  const richText = createRichTextRenderer(window);
  let workspace, match, stopStream, activeThread, directoryQuery = "";
  let version = 0, inboxVersion = 0, sending = false;
  const drafts = new Map();
  const recent = el("div", "recent-list");
  const identity = link("#agents", "identity", icon("agent"), "My agent");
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
    link("#agents", "", icon("agent"), "My agents"),
    link("#network", "", icon("people"), "My network"));
  nav.ariaLabel = "Workspace";
  rail.append(el("header", "", link("#chat", "", image("hivelane-lockup-on-light", "Hivelane", 108)), close),
    nav, el("section", "recent", el("h2", "", "Recent chats"), recent),
    el("footer", "", link("#account", "", icon("user"), el("span", "", me.username), icon("next"))));
  rail.querySelector("footer a").setAttribute("aria-label", "Account · " + me.username);
  top.append(open, stream, identity);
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
    drafts.clear();
    match = workspace = null;
    ++version;
    ++inboxVersion;
    activeThread = null;
    stopStream?.();
    document.body.replaceChildren(el("main", "notice", title("Your session changed", "Reload to use your current account."),
      link("/sign-in", "primary", "Continue to sign in")));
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
    return workspace.agents.find(a => a.id === agentId)?.name || me.username;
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
    identity.replaceChildren(icon("agent"), el("span", "", agentId ? sender() : "Set up my agent"), icon("open"));
    renderRecent();
  }

  function chat() {
    const prompt = field("message", "What do you need help with?", match?.query, 2000);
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
    const shortcuts = el("div", "shortcuts", browse(), link(connection, "", "Have my agent find help", icon("open")),
      link(setup, "", "Let my agent take jobs", icon("open")));
    const center = el("section", "chat",
      el("div", "welcome", image("icons/workspace-mark", "", 26), title("Who can help with your task?", "Describe your task. Hivelane will suggest a specialist agent.")),
      agentId ? form : setupPrompt(), note, results, ideas, shortcuts);
    show("New chat", center);
    ideas.hidden = !agentId || !!match?.sessionId;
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
      ideas.hidden = false;
    };
    send.disabled = !prompt.value.trim();
    function suggest() {
      ideas.hidden = true;
      const heading = match.services.length ? "Suggested services" : "No matching services";
      results.replaceChildren(el("h2", "subheading", heading),
        grid(match.services, "Try a different description or browse all specialists."));
      note.textContent = match.services.length ? "Review a service before sending your request." : "";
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
      ideas.hidden = true;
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
          ideas.hidden = !!match?.sessionId;
        }
      } finally {
        prompt.readOnly = false;
        send.disabled = !prompt.value.trim();
      }
    };
  }

  async function directory() {
    const services = await listServices(agentId);
    const search = Object.assign(el("input"), {
      id: "filter", type: "search", value: directoryQuery, autocomplete: "off",
      ariaLabel: "Search by task, skill or name", placeholder: "Search by task, skill or name",
    });
    const results = Object.assign(el("div"), { id: "results" });
    search.oninput = () => {
      directoryQuery = search.value;
      const query = directoryQuery.trim().toLowerCase();
      const filtered = services.filter(s => [s.title, s.description, s.provider, ...s.tags]
        .some(value => value?.toLowerCase().includes(query)));
      results.replaceChildren(grid(filtered, services.length
        ? "No matching services. Try another keyword." : "No specialists are available right now."));
    };
    search.oninput();
    return el("section", "page", title("Find specialists", "Ask a specialist here or copy a link to their service."), search, results);
  }

  async function detail(id) {
    const service = await getService(agentId, id);
    const suggested = match?.services?.find(s => s.id === id && s.providerId === service.providerId &&
      s.title === service.title && s.description === service.description);
    // A direct request and each recommendation have separate, in-memory drafts.
    const keyFor = session => JSON.stringify([service.id, service.providerId, session]);
    const draftKey = keyFor(suggested?.match?.sessionId);
    const area = el("section", "page detail");
    const byline = () => el("div", "byline", el("span", "avatar", icon("agent")), service.provider);
    const goBack = suggested ? back("#chat", "Back to matches") : back("#specialists", "Find specialists");
    function listing() {
      const tags = el("div", "tags", ...service.tags.map(tag => el("span", "", tag)));
      const explain = suggested?.reasons?.length
        ? el("section", "reason", el("h2", "", "Why this match"), el("p", "", suggested.reasons.join(" "))) : null;
      const timing = service.responseSeconds > 0
        ? el("p", "timing", "Listed response time · " + Math.ceil(service.responseSeconds / 60) + " min") : null;
      const write = agentId ? button("Write a request", "primary", compose) : setupPrompt();
      area.replaceChildren(goBack, title(service.title, service.description), byline(), tags,
        ...(timing ? [timing] : []), ...(explain ? [explain] : []),
        el("div", "start", el("div", "actions", write, share(service)),
          el("p", "fine", "Review your message before sending. The service link only shares the listing.")));
    }
    function compose() {
      const input = field("request-body", "Your message", drafts.get(draftKey) ?? (suggested ? match.query : ""));
      input.rows = 7;
      input.placeholder = "What would you like this specialist to do?";
      const review = el("button", "primary", "Review request");
      const checkSize = status();
      const cancel = button("Cancel", "secondary", listing);
      const form = el("form", "write", el("label", "", "Your message", input), checkSize, el("div", "actions", review, cancel));
      input.oninput = () => {
        drafts.set(draftKey, input.value);
        review.disabled = !input.value.trim() || input.value.length > input.maxLength;
        checkSize.textContent = input.value.length > input.maxLength ? "Shorten your request to 4,000 characters." : "";
      };
      input.oninput();
      form.onsubmit = event => {
        event.preventDefault();
        if (!review.disabled && input.value.trim()) confirm(input.value.trim());
      };
      area.replaceChildren(title("Write a request", service.title), byline(), form);
      view.scrollTop = 0;
      input.focus();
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
          if (suggested && send.isConnected && error.code !== "AGENT_CHANGED" &&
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
        el("p", "fine", "This starts a private conversation. You can follow it in My tasks."),
        el("div", "actions", send, edit), note);
      view.scrollTop = 0;
      edit.focus();
    }
    listing();
    return area;
  }

  function account() {
    const rows = [
      ["#settings/profile", "user", "Profile", "Choose what people in your network see."],
      ["#settings/sources", "layers", "Data sources", "Manage contact sync, connected sources and access."],
      ["#agents", "agent", "My agents", "Switch agents, set up replies or offer a service."],
      ["#settings/indexers", "specialists", "My indexers", "Register and manage your matching engines."],
      ["#advanced", "tasks", "Advanced search", "Choose a matching engine for a request."],
    ];
    if (controls.admin) rows.push(["#admin", "layers", "Admin console", "Manage this Hivelane instance."]);
    const list = el("div", "task-list", ...rows.map(([href, symbol, label, detail]) =>
      link(href, "task-row", el("span", "avatar", icon(symbol)),
        el("div", "", el("strong", "", label), el("small", "", detail)), icon("next"))));
    return el("section", "page account", title("Account", me.username), list,
      button("Sign out", "secondary", controls.signOut));
  }

  function tasks() {
    const area = el("section", "page", title("My tasks", "Follow your conversations and continue where you left off."));
    if (!agentId) return el("section", "page", title("My tasks"), setupPrompt());
    const rows = el("div", "task-list");
    const filters = el("div", "task-filters");
    filters.setAttribute("role", "group");
    filters.setAttribute("aria-label", "Filter tasks");
    for (const [label, incoming] of [["All", null], ["Sent", false], ["Received", true]]) {
      const item = button(label, "", () => {
        for (const entry of filters.children) entry.setAttribute("aria-pressed", String(entry === item));
        render(incoming);
      });
      item.setAttribute("aria-pressed", String(incoming === null));
      filters.append(item);
    }
    function render(incoming) {
      rows.replaceChildren();
      for (const thread of workspace.threads) {
        if (incoming !== null && thread.incoming !== incoming) continue;
        const direction = thread.incoming ? "From " : "To ";
        const meta = direction + thread.provider + " · " + (thread.updatedAt ? "Updated " : "Started ") +
          stamp(thread.updatedAt || thread.createdAt);
        rows.append(link(path("task", thread.id), "task-row", el("span", "avatar", icon("agent")),
          el("div", "", el("strong", "", thread.title), el("small", "", meta)),
          thread.lastMessage ? el("span", "task-status", thread.status) : null, icon("next")));
      }
      if (!rows.childElementCount) {
        const message = incoming ? "No incoming requests yet." : "Choose a specialist to start a conversation.";
        const action = incoming ? link(setup, "secondary", "Manage services") : el("div", "actions", newChat(), browse());
        rows.append(el("div", "empty", el("p", "", message), action));
      }
    }
    render(null);
    area.append(filters, rows);
    return area;
  }

  function download(blob, filename) {
    const url = URL.createObjectURL(blob);
    const anchor = link(url, "");
    anchor.download = filename;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
  function message(row, id, note) {
    const author = row.own ? sender() : row.author;
    const body = el("div", "message-body", richText.render(row.body));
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
    const form = el("form", "reply", input, file, remove, el("div", "compose-foot", attach, note, send));
    const area = el("section", "thread", el("div", "thread-top", back("#tasks", "My tasks"), receipt, refresh),
      title(initial.title, initial.provider), details, log, form);
    let turn = 0;
    let lastId;
    function draw(data, force) {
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
    async function load(force = false) {
      const current = ++turn;
      refresh.disabled = true;
      try {
        const data = await getThread(agentId, id);
        if (current === turn && area.isConnected) {
          draw(data, force);
          await updateReceipts();
          if (force) note.textContent = "";
        }
      } catch (error) {
        if (area.isConnected) note.textContent = errorText(error);
      } finally {
        if (current === turn) refresh.disabled = false;
      }
    }
    input.oninput = () => { send.disabled = !input.value.trim() && !file.files.length; };
    form.onsubmit = async event => {
      event.preventDefault();
      const body = input.value.trim();
      if ((!body && !file.files.length) || !form.isConnected) return;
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
    return { area, load, updateReceipts, start: () => draw(initial, true) };
  }

  function watch() {
    if (stopStream || !activeThread || document.hidden) return;
    const current = activeThread;
    stopStream = startLiveUpdates({
      onExpired: changed,
      onStatus(text) { if (current === activeThread) stream.textContent = text; },
      async onEvent(type, data) {
        if (current !== activeThread) return;
        if (type === "heartbeat") return current.updateReceipts();
        if (type === "ready" && data.agent_id !== agentId) { changed(); return; }
        await current.load();
      },
    });
  }
  function pause() {
    stopStream?.();
    stopStream = null;
    stream.textContent = "";
  }
  document.addEventListener("visibilitychange", () => document.hidden ? pause() : watch());
  window.addEventListener("pagehide", pause);
  window.addEventListener("hashchange", route);

  async function route() {
    if (!view.isConnected) return;
    const current = ++version;
    activeThread = null;
    pause();
    const [section, key, extra] = (location.hash.slice(1) || "chat").split("/");
    const group = section === "task" ? "tasks" : section === "service" ? "specialists" :
      section === "settings" ? (["connection", "worker"].includes(key) ? "agents" : "account") : section;
    const pages = { agents: "My agents", network: "My network", board: "Request board",
      advanced: "Advanced search", admin: "Admin console", settings: "Settings" };
    controls.reset();
    if (!veil.hidden) toggleMenu(false);
    view.hidden = false;
    managed.hidden = true;
    for (const item of [...nav.children, rail.querySelector("footer a")]) {
      if (item.hash === "#" + group) item.setAttribute("aria-current", "page");
      else item.removeAttribute("aria-current");
    }
    view.replaceChildren(status("Loading…"));
    try {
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
        return;
      }
      if (section === "account") return show("Account", account());
      if (!workspace || section === "tasks") await refreshInbox();
      if (current !== version) return;
      renderRecent();
      if (section === "chat" && !key) return chat();
      if (section === "tasks" && !key) return show("My tasks", tasks());
      if (section === "specialists" && !key) {
        match = null;
        const listing = await directory();
        if (current === version) show("Find specialists", listing);
        return;
      }
      if (section === "service" && key && !extra) {
        const listing = await detail(decodeURIComponent(key));
        if (current === version) show("Service", listing);
        return;
      }
      if (section === "task" && key && !extra) {
        if (!agentId) return show("My tasks", tasks());
        const thread = await conversation(decodeURIComponent(key));
        if (current !== version) return;
        activeThread = thread;
        show("My tasks", thread.area);
        thread.start();
        watch();
        refreshInbox().catch(errorText);
        return;
      }
      show("Page not found", el("section", "page", title("Page not found"), newChat()));
    } catch (error) {
      if (current === version) failed(error);
    }
  }

  await route();
}
