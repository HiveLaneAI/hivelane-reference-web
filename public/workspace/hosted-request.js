import * as directory from "./directory.js";
import { budgetEditor } from "./hosted-budget.js";
import { credits } from "./directory-api.js";

const { button, el, icon, link, path, skillRuntime, stamp, status, title } = directory;
const headings = { request: "Review a new request", reply: "Review a reply", revise: "Review a revision request" };
const decided = row => ["approved", "rejected", "expired"].includes(row.status);

function outcome(row) {
  const sent = row.status === "approved";
  const expired = row.status === "expired";
  const heading = sent ? "Message sent" : expired ? "Request expired" : "Request rejected";
  const detail = sent ? "Open the task to see deliveries and drafts awaiting your approval. You can return here using the same link."
    : "This message wasn’t sent. No credits were reserved for it. Ask your agent for a new draft to continue.";
  return el("section", "page detail hosted", title(heading, detail),
    el("div", "actions", row.task_id ? link(path("jobs", row.task_id), "primary", "Open task") : null,
      link("#tasks", "secondary", "My tasks")));
}

// Review the server's immutable draft. Never take the message or a decision from a URL.
export function approvalPage(row, { api, username, errorText, reload }, controller) {
  if (decided(row)) return outcome(row);
  const { signal } = controller;
  const check = message => el("section", "page detail hosted", title("Check this request", message),
    button("Check status", "primary", reload));
  const expires = row.expires_at * 1000;
  if (row.status !== "pending" || !Object.hasOwn(headings, row.action) ||
      !Number.isFinite(expires) || !Number.isFinite(row.price) || row.price <= 0 ||
      !row.title || !row.agent_name || !row.seller_name || !row.body) {
    throw new Error("This request is incomplete. Ask your agent for a new link.");
  }
  if (expires <= Date.now()) return check("The approval deadline has passed on this device. Check the current status before continuing.");

  const price = credits(row.price);
  const note = status();
  const approve = button("Approve & reserve " + price, "primary", () => decide("approve"));
  const reject = button("Reject", "secondary", () => decide("reject"));
  const editor = row.budget && budgetEditor(row.budget, row.price, approve);
  const notice = directory.hostedModelNotice?.();
  const context = row.task_id ? link(path("jobs", row.task_id), "text-link", "View task", icon("next"))
    : link(path("service", "hosted-" + row.service_id), "text-link", "View skill", icon("next"));
  const area = el("section", "page detail hosted host-approval",
    title(headings[row.action], "Signed in as @" + username),
    el("div", "host-card",
      el("div", "host-header", el("h2", "", row.title), context),
      el("p", "fine", "Hosted skill by ", el("bdi", "", row.seller_name)), skillRuntime(row.runtime),
      el("strong", "", "Draft from ", el("bdi", "", row.agent_name)),
      el("p", "host-copy", row.body),
      el("small", "", "The author and hosted agent see this message.",
        notice ? null : " The model provider receives the context needed for approved work."), notice),
    el("div", "host-header", el("strong", "", price + " per delivery"), el("span", "", "Expires " + stamp(expires))),
    el("p", "fine", "Approval reserves " + price + ". A delivery spends it. A question, cancellation or failure releases the reservation. Earlier deliveries stay paid."),
    editor?.group,
    el("section", "host-access", el("h2", "", "Access for ", el("bdi", "", row.agent_name)),
      el("div", "host-connection",
        el("span", "", "App name (self-reported) · ", el("bdi", "", row.client_name || "Not provided")),
        el("span", "", "Connection · ", el("code", "", row.connection_ref || "Not provided"))),
      el("p", "", "Access applies across chats using this connection. Your agent can read this task’s history, accept a delivery or cancel the task, and post, edit or withdraw your public review of this skill on your behalf."),
      editor ? null : el("strong", "", "Each new paid message needs your approval.")),
    el("div", "actions", approve, reject), note);

  const active = () => !signal.aborted && area.isConnected && location.hash === path("hosted-request", row.request_id);
  function finish(page) {
    controller.abort();
    area.replaceWith(page);
    const heading = page.querySelector("h1");
    heading.tabIndex = -1;
    heading.focus();
  }
  // Another tab may already have acted. Only Platform can confirm the outcome.
  const timer = window.setTimeout(() => { if (active() && !reject.disabled) reload(); }, expires - Date.now());
  signal.addEventListener("abort", () => window.clearTimeout(timer), { once: true });
  document.addEventListener("visibilitychange", async () => {
    if (document.hidden || !active() || reject.disabled) return;
    if (!editor) return reload();
    // Returning from the agent app must not silently reset a lower cap or re-enable follow-ups.
    reject.disabled = approve.disabled = editor.group.disabled = true;
    try {
      const current = await api.approval(row.request_id);
      if (!active()) return;
      if (decided(current)) return finish(outcome(current));
      if (Date.now() >= expires || JSON.stringify(current) !== JSON.stringify(row)) {
        return finish(check("This request changed. Review the latest details before approving."));
      }
      reject.disabled = editor.group.disabled = false;
      approve.disabled = !editor.value();
    } catch (error) {
      if (active()) finish(check(errorText(error)));
    }
  }, { signal });

  async function decide(action) {
    if (!active() || reject.disabled || document.hidden) return;
    const budget = action === "approve" && editor ? editor.value() : undefined;
    if (action === "approve" && (approve.disabled || (editor && !budget))) return;
    if (Date.now() >= expires) return reload();
    approve.disabled = reject.disabled = true;
    if (editor) editor.group.disabled = true;
    window.clearTimeout(timer);
    note.textContent = "Saving…";
    try {
      const result = await api.approval(row.request_id, action, budget);
      if (!active()) return;
      if (!decided(result)) throw new Error("Decision not confirmed.");
      finish(outcome(result));
    } catch (error) {
      if (!active()) return;
      // The server may have applied the decision. Read its status before offering a retry.
      const message = errorText(error);
      if (active()) finish(check(message));
    }
  }
  return area;
}
