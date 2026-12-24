import { el, icon, link, path, stamp, button, field, status, title, listingView, requestForm, takeDraft } from "./directory.js";
import { isWorkspaceRoute } from "../workspace-route.js";
import { taskBudget } from "./hosted-budget.js";
import { policies } from "./billing-links.js";
import { credits, hostedServices } from "./directory-api.js";
import { audiences, acceptedLabel, skillRuntime, unavailableService, guardSkill } from "./directory.js";
import { deliveryTerms, earnings, receipt, reservationTerms, totals } from "./credits.js";

const labels = {
  held: "Reserved", released: "Released",
  requested: "Awaiting approval", accepted: "In progress", needs_input: "Needs an answer",
  delivered: "Ready to review", completed: "Completed", failed: "Failed", cancelled: "Cancelled", declined: "Declined",
  draft: "Draft", published: "Published", paused: "Paused",
};
const released = row => ["declined", "cancelled", "failed"].includes(row.status);
const active = row => !released(row) && row.status !== "completed";
const actions = (...items) => el("div", "actions", ...items);
const back = (href, label) => link(href, "back", icon("back"), label);
const card = (...items) => el("div", "host-card", ...items);
const chip = key => el("span", "task-status", labels[key]);
const more = (href, label) => link(href, "text-link", label, icon("next"));
const newSkill = () => link("#skills/new", "primary", icon("skill"), "Host a skill");
const browse = () => link("#specialists", "secondary", "Find specialists", icon("next"));
const unavailable = () => status("The hosted agent is offline. You can manage drafts and review past work.");
const tasks = rows => el("section", "host-list", ...rows.map(jobLink));
const empty = () => el("p", "empty", "No hosted work here yet.");
const taskLabel = row => row.side === "sell" && row.status === "requested" ? "Review request" : labels[row.status];

export function jobLink(row) {
  const direction = row.side === "sell" ? "From " : "To ";
  const payment = row.billing ? totals(row.billing, row.side === "sell") : credits(row.price);
  return link(path("jobs", row.id), "task-row host-row", el("span", "avatar", icon("skill")),
    el("div", "", el("strong", "", row.title),
      el("small", "", direction + row.peer + " · " + payment + " · " + stamp(row.updated_at * 1000))),
    el("span", "task-status", taskLabel(row)), icon("next"));
}

function balance(wallet) {
  const metric = (label, value) => el("div", "", el("small", "", label), el("strong", "", String(value)));
  return el("div", "host-balance", metric("Available credits", wallet.available),
    metric("Pending", wallet.pending), metric("Reserved", wallet.held),
    metric("Earned", wallet.earned), metric("Spent", wallet.spent));
}

function channel(row) {
  if (row.channel === "creem") {
    const test = row.environment !== "live";
    if (row.side === "refund") return test ? "Test refund" : "Refund";
    return test ? "Test top-up" : "Top-up";
  }
  return ({ skill: "Hosted skill", agent: "Agent", signup: "Signup", preload: "Top-up" })[row.channel] || "Task";
}

// A return link only selects an entry in this member's wallet. The webhook
// can arrive after the browser, so keep the normal wallet stream attached.
export function creditReturnPage(snapshot, id, reload) {
  const { wallet } = snapshot;
  if (wallet.activity.some(row => row.id === id && row.channel === "creem" &&
    row.side === "preload" && row.status === "completed")) return creditPage(snapshot, id);
  return el("section", "page hosted", back("#credits", "Credits"), title("No payment confirmed yet"),
    balance(wallet), status("If you paid, wait a moment for Creem to confirm the payment. Check your credit activity before paying again."),
    actions(button("Refresh status", "primary", reload), more("#credits", "View credit activity")));
}

export function creditPage({ wallet }, id) {
  const page = el("section", "page hosted");
  if (id) {
    const row = wallet.activity.find(item => item.id === id);
    page.append(back("#credits", "Credits"));
    if (!row) { page.append(title("Activity not found")); return page; }
    const { label, detail } = receipt(row);
    page.append(title(label, row.title), card(chip(row.status), el("p", "", detail),
      el("small", "", [channel(row), row.peer, stamp(row.updated_at * 1000)].filter(Boolean).join(" · ")),
      el("small", "", "Receipt " + row.id)));
    if (row.channel === "creem") {
      if (row.side === "refund" && wallet.activity.some(item =>
        item.id === row.checkout_ref && item.channel === "creem" && item.side === "preload")) {
        page.append(actions(more(path("credits", row.checkout_ref), "View original top-up")));
      }
      if (row.side === "preload") {
        page.append(balance(wallet));
        for (const refund of wallet.activity.filter(item =>
          item.channel === "creem" && item.side === "refund" && item.checkout_ref === row.id)) {
          page.append(actions(more(path("credits", refund.id), "Refund · " + receipt(refund).label)));
        }
      }
      page.append(policies());
    } else if (row.channel !== "signup" && (row.task_id || !row.channel)) {
      const href = path(row.channel === "agent" ? "task" : "jobs", row.task_id || row.id);
      page.append(actions(link(href, "primary", "Open task")));
    }
    return page;
  }
  page.append(title("Credits", "Track your balance, earnings and spending."),
    balance(wallet),
    el("p", "hint", "Your available balance excludes pending rewards and reserved credits."),
    el("div", "credit-funding", el("div", "", el("strong", "", "Add credits"),
      el("p", "", "Compare one-time packs. You’ll review the price before you pay.")),
      link("#credits/top-up", "primary", "View credit packs", icon("next"))),
    el("h2", "subheading", "Activity"));
  if (!wallet.activity.length) page.append(el("p", "empty", "When you send or receive a paid request, it will appear here."));
  for (const row of wallet.activity) {
    page.append(link(path("credits", row.id), "task-row host-row",
      el("div", "", el("strong", "", row.title), el("small", "",
        channel(row) + " · " + labels[row.status] + " · " + stamp(row.updated_at * 1000))),
      el("span", "", receipt(row).label), icon("next")));
  }
  return page;
}

const runner = runtime => runtime === "kiro" ? "A Kiro worker in Hivelane’s fleet" : "A hosted agent";
const priceLabel = skill => credits(skill.price) + " per delivery";

function feature(runtime, policy) {
  return el("section", "host-feature", el("div", "",
    el("small", "", "Hosted skills"), el("h2", "", "Put a private skill to work."),
    el("p", "", [runner(runtime) + " handles requests you approve.", earnings(policy, "skill")].filter(Boolean).join(" ")),
    actions(newSkill(), el("small", "", "No agent connection needed."))),
    Object.assign(el("img"), { src: "/assets/workspace/hosted-work.svg", width: 172, height: 134, alt: "" }));
}

function skillList(skills) {
  return el("div", "host-list", ...skills.map(skill =>
    link(path("skills", skill.id), "task-row host-row", el("span", "avatar", icon("skill")),
      el("div", "", el("strong", "", skill.title || skill.filename), el("small", "",
        [priceLabel(skill), acceptedLabel(skill.accepted_count), audiences[skill.audience]?.[0]].filter(Boolean).join(" · "))),
      chip(skill.status), icon("next"))));
}

export function renderDashboard(panel, { skills, tasks: jobs, enabled, policy, runtime }) {
  const open = jobs.filter(active);
  panel.replaceChildren();
  if (!enabled) panel.append(unavailable());
  if (open.length) panel.append(tasks(open.slice(0, 3)), more("#tasks", "All tasks"));
  if (!skills.length && enabled) panel.append(feature(runtime));
  if (skills.length) panel.append(el("div", "host-header", more("#skills", "Hosted skills"), enabled ? newSkill() : null),
    skillList(skills.slice(0, 3)));
  if (policy) panel.append(el("div", "credit-rates",
    el("div", "", el("strong", "", "You pay"), el("p", "", deliveryTerms)),
    el("div", "", el("strong", "", "You earn"),
      el("p", "", "Each delivery earns you " + credits(policy.skill_reward) +
        " for a hosted skill or " + credits(policy.agent_reward) + " for your own agent."))));
}

export function skillsPage({ skills, tasks: jobs, enabled, policy, runtime }) {
  const page = el("section", "page hosted", title("Hosted skills", "Manage your private files and the services people can request."));
  if (!enabled) page.append(unavailable());
  if (!skills.length && enabled) page.append(feature(runtime, policy));
  else page.append(actions(enabled ? newSkill() : null, more("#credits", "Credits")), skillList(skills));
  const open = jobs.filter(row => row.side === "sell" && active(row));
  if (open.length) page.append(el("h2", "subheading", "Incoming work"), tasks(open));
  return page;
}

// Lock an action until its response arrives. Never navigate a tab that moved on.
function submit(form, note, errorText, operation, onSuccess, onConflict) {
  form.onsubmit = async event => {
    event.preventDefault();
    if (!form.isConnected || form.ariaBusy === "true") return;
    form.ariaBusy = "true";
    const controls = [...form.elements].filter(node => !node.disabled);
    for (const node of controls) node.disabled = true;
    note.textContent = "Saving…";
    try {
      const result = await operation(event.submitter);
      if (form.isConnected) onSuccess(result);
    } catch (error) {
      note.textContent = errorText(error);
      if (form.isConnected && error.status === 409) onConflict?.();
    } finally {
      form.ariaBusy = "false";
      for (const node of controls) node.disabled = false;
    }
  };
}

function uploadError(files) {
  if (!files.length) return "";
  if (files.length !== 1) return "Choose one skill ZIP or Markdown file at a time.";
  const { name, size } = files[0];
  if (!/\.(zip|md)$/i.test(name)) return "Choose a .zip or .md file.";
  if (!/^[^/\\\x00-\x1f\x7f]{1,116}\.(zip|md)$/iu.test(name)) return "Use a file name of 1–116 characters before the extension.";
  if (!size) return "This file is empty. Choose a file with instructions.";
  if (size > 256 * 1024) return "Choose a file up to 256 KiB.";
  return "";
}

const pythonNotice = "If the operator has enabled the Python sandbox, Kiro can run your scripts or write and run its own Python for this task.";

function packageGuide(runtime) {
  const guide = el("details", "host-format", el("summary", "", "How to package your skill"),
    el("p", "", "Upload a single .md file or put one UTF-8 SKILL.md at the root of your ZIP or inside one enclosing folder."));
  if (runtime === "kiro") {
    guide.append(el("dl", "",
      el("dt", "", "SKILL.md"), el("dd", "", "Required. Describe the task and when to use the optional folders below."),
      el("dt", "", "references/"), el("dd", "", "Kiro reads UTF-8 text on demand. Use .md, .txt, .csv, .tsv, .json, .yaml or .yml."),
      el("dt", "", "scripts/"), el("dd", "", "Save .py files as UTF-8. " + pythonNotice),
      el("dt", "", "assets/"), el("dd", "", "Your bundled scripts can read these files as data. Clients cannot download them.")),
      el("p", "", "Up to 32 files including SKILL.md and 64 entries counting folders and Mac metadata."));
  } else {
    guide.append(el("p", "", "Include only SKILL.md. Supporting files require a Kiro fleet."));
  }
  guide.append(el("p", "", "Use an unencrypted ZIP up to 256 KiB before and after extraction."));
  return guide;
}

export function uploadPage({ api, errorText }, { runtime, policy }) {
  const file = Object.assign(el("input"), {
    type: "file", accept: ".zip,application/zip,.md,text/markdown", required: true,
  });
  const upload = el("button", "primary", "Upload skill");
  const note = status();
  note.id = "skill-feedback";
  const heading = el("strong", "");
  heading.dir = "auto";
  const hint = el("small", "");
  hint.id = "skill-format";
  const picker = el("span", "secondary");
  picker.id = "skill-picker";
  file.setAttribute("aria-labelledby", picker.id);
  file.setAttribute("aria-describedby", hint.id + " " + note.id);
  const drop = el("label", "host-drop", icon("skill"), heading, hint, picker, file);
  const form = el("form", "host-form", drop, note, packageGuide(runtime),
    el("p", "", runner(runtime) + " handles requests you approve. " + earnings(policy, "skill")),
    el("p", "fine", "Your files stay out of the public listing. Only upload content you have permission to use. Leave out passwords, API keys and client data."),
    actions(upload, link("#skills", "secondary", "Cancel")));
  function validate() {
    const files = file.files;
    const error = uploadError(files);
    upload.disabled = !files.length || !!error;
    file.setAttribute("aria-invalid", String(!!error));
    const selected = files.length === 1 ? files[0] : null;
    heading.textContent = selected ? selected.name : "Drop your skill ZIP here";
    hint.textContent = upload.disabled ? "ZIP with SKILL.md or a single .md file · 256 KiB max"
      : (/\.zip$/i.test(selected.name) ? "ZIP" : "Markdown") + " · " + selected.size.toLocaleString("en-US") +
        (selected.size === 1 ? " byte" : " bytes");
    picker.textContent = selected ? "Change file" : "Choose file";
    note.textContent = error;
  }
  file.onchange = validate;
  drop.ondragover = event => { event.preventDefault(); drop.classList.add("drag"); };
  drop.ondragleave = event => {
    if (!drop.contains(event.relatedTarget)) drop.classList.remove("drag");
  };
  drop.ondrop = event => {
    event.preventDefault();
    drop.classList.remove("drag");
    if (file.disabled) return;
    file.files = event.dataTransfer.files;
    validate();
  };
  validate();
  submit(form, note, errorText, () => api.upload(file.files[0]), skill => { location.hash = path("skills", skill.id); });
  return el("section", "page detail hosted", back("#skills", "Hosted skills"),
    title("Host a skill", "Upload your skill, describe the service and review it before publishing."), form);
}

function audiencePicker(current) {
  const group = el("fieldset", "skill-audience", el("legend", "", "Who can see and request this skill?"));
  for (const [value, [label, hint, glyph]] of Object.entries(audiences)) {
    const option = Object.assign(el("input"), { type: "radio", name: "audience", value, required: true, checked: value === current });
    group.append(el("label", "", icon(glyph), el("span", "", label, el("small", "", hint)), option));
  }
  group.append(el("p", "", "This applies to search, shared links, reviews and new requests. Your files stay private. Approved jobs can continue."));
  return group;
}

function summary(skill, values = skill) {
  const choice = audiences[values.audience];
  return card(el("div", "host-header", el("h2", "", values.title), el("strong", "", priceLabel(values))),
    el("div", "service-facts", choice ? el("span", "", icon(choice[2]), choice[0]) : null,
      el("span", "", acceptedLabel(skill.accepted_count))),
    skillRuntime(skill.specialist),
    el("p", "host-copy", values.offer), el("strong", "", "What to share"), el("p", "host-copy", values.needs));
}

export function skillPage(snapshot, id, { api, username, errorText, reload }) {
  const skill = snapshot.skills.find(row => row.id === id);
  if (!skill) return { area: el("section", "page", back("#skills", "Hosted skills"), title("Skill not found")), update() {} };
  const area = el("section", "page detail hosted");
  const initial = { title: skill.title, offer: skill.offer, needs: skill.needs, price: 1,
    audience: skill.audience ?? (skill.status !== "draft" && skill.audience === undefined ? "everyone" : null) };
  const runtime = skill.worker_id ? skill.runtime : snapshot.runtime;
  const host = runner(runtime);
  const terms = () => el("p", "hint", host + " handles the work after you approve a request. " + earnings(snapshot.policy, "skill") +
    " Clients pay 1 credit for each delivery, including revisions. Questions and retries are free.");
  const draft = skill.status === "draft";
  const published = skill.status === "published";
  const orders = el("div", "");
  let remove;
  function update(latest) {
    const fresh = latest.skills.find(row => row.id === id);
    if (!fresh || fresh.audience !== skill.audience || fresh.status !== skill.status) {
      // Our own update event can arrive before the HTTP response. Keep the
      // submit handler attached so it can navigate or explain a failed save.
      if (area.querySelector('form[aria-busy="true"]')) return;
      replace(title("Service changed", "Reopen the latest version before making changes."),
        button("Reload service", "primary", reload));
      return;
    }
    if (fresh.accepted_count !== skill.accepted_count || JSON.stringify(fresh.specialist) !== JSON.stringify(skill.specialist)) {
      skill.accepted_count = fresh.accepted_count;
      skill.specialist = fresh.specialist;
      area.querySelector(".skill-runtime")?.replaceWith(skillRuntime(skill.specialist));
      const count = area.querySelector(".service-facts span:last-child");
      if (count) count.textContent = acceptedLabel(skill.accepted_count) || "";
    }
    const jobs = latest.tasks.filter(task => task.service_id === id && task.side === "sell");
    if (remove) remove.disabled = jobs.some(active);
    orders.replaceChildren(el("h2", "subheading", "Requests"), jobs.length ? tasks(jobs) : empty());
    if (remove?.disabled) orders.append(el("p", "hint", "Finish open tasks before removing this skill."));
    snapshot = latest;
  }
  function replace(...items) {
    area.replaceChildren(back("#skills", "Hosted skills"), ...items.filter(Boolean));
    if (area.isConnected) area.closest("#view").scrollTop = 0;
  }

  function manage() {
    const note = status();
    const form = el("form", "");
    if (published) {
      form.append(el("button", "secondary", "Pause service"), more(path("service", "hosted-" + id), "View listing"));
      submit(form, note, errorText, () => api.update(id, { ...initial, audience: undefined, status: "paused", consent: false }), reload);
    } else {
      remove = el("button", "text-link", "Remove skill");
      form.append(remove);
      submit(form, note, errorText, () => api.remove(id), () => { location.hash = "#skills"; });
      form.addEventListener("submit", event => {
        if (remove.disabled || !window.confirm("Delete this private skill and its listing? Existing task history will remain.")) {
          event.preventDefault();
          event.stopImmediatePropagation();
        }
      }, true);
    }
    form.className = "actions";
    replace(title(skill.title || skill.filename, skill.filename + " · Private skill"), chip(skill.status),
      skill.title ? summary(skill) : null, terms(),
      el("p", "hint", published ? "Pausing stops new requests. Existing jobs keep their original terms."
        : "Clients cannot request this service while it is hidden."),
      actions(button(draft ? "Finish setup" : "Edit service", "primary", () => edit(initial)),
        !published && !draft ? button("Resume service", "secondary", () => edit(initial)) : null),
      form, note, orders);
    update(snapshot);
  }

  function edit(values) {
    const name = Object.assign(el("input"), { value: values.title, required: true, maxLength: 70, placeholder: "e.g. Review a payment flow" });
    const offer = field("host-offer", "What you deliver", values.offer, 480);
    const needs = field("host-needs", "What you need", values.needs, 350);
    offer.placeholder = "Describe the result your client can expect.";
    needs.placeholder = "List the inputs the client should send with their request.";
    const next = el("button", "primary", "Review service");
    const save = draft ? Object.assign(el("button", "secondary", "Save draft"), { formNoValidate: true }) : null;
    const note = status();
    const form = el("form", "host-form",
      el("label", "", "Service title", name), el("label", "", "What you deliver", offer),
      el("label", "", "What you need", needs), audiencePicker(values.audience), terms(),
      actions(next, save, button(draft ? "Manage draft" : "Cancel", "text-link", manage)), note);
    submit(form, note, errorText, async control => {
      const fields = { title: name.value.trim(), offer: offer.value.trim(), needs: needs.value.trim(), price: 1,
        audience: form.elements.audience.value || undefined };
      if (!fields.title || !fields.offer || !fields.needs) throw new Error("Complete all fields before reviewing your service.");
      if (control === save) {
        await api.update(id, { ...fields, status: "draft", consent: false });
        return null;
      }
      if (!fields.audience) throw new Error("Choose who can see and request this skill.");
      return fields;
    }, fields => fields ? review(fields) : reload());
    replace(title("Describe your service", skill.filename + " stays private. Your listing will show your Hivelane User ID, service details and price."), form);
  }

  function review(values) {
    const note = status();
    const consent = Object.assign(el("input"), { type: "checkbox", required: true });
    const scopes = Object.keys(audiences);
    const widening = !draft && scopes.indexOf(values.audience) > scopes.indexOf(initial.audience);
    const confirm = widening ? Object.assign(el("input"), { type: "checkbox", required: true }) : null;
    const publish = el("button", "primary", published ? "Update service" : "Publish service");
    publish.disabled = true;
    consent.onchange = () => { publish.disabled = !consent.checked || (widening && !confirm.checked) || !snapshot.enabled; };
    if (confirm) confirm.onchange = consent.onchange;
    const form = el("form", "host-form",
      el("label", "host-consent", consent, "I have permission to use this skill. I authorize the hosted agent to use the skill files and the client’s messages to deliver this service."),
      confirm ? el("label", "host-consent", confirm, "I understand that more people will see this listing and its existing reviews.") : null,
      actions(publish, button("Edit details", "secondary", () => edit(values))), note);
    submit(form, note, errorText, () => api.update(id, { ...values,
      audience: !draft && values.audience === initial.audience ? undefined : values.audience,
      status: "published", consent: consent.checked }), reload);
    const notice = values.audience === "everyone" ? " will be public alongside these details in Find specialists."
      : " will appear with this listing. Audience · " + audiences[values.audience][0] + ".";
    replace(title("Review service", "Your Hivelane User ID (" + username + ")" + notice), summary(skill, values),
      terms(), runtime === "kiro" ? el("p", "fine", pythonNotice) : null,
      snapshot.enabled ? null : unavailable(), form);
  }

  if (draft) edit(initial);
  else manage();
  return { area, update };
}

export async function orderListing(id, { api, account, errorText, reload, drafts }) {
  const [listings, { enabled, wallet, skills, policy }] = await Promise.all([hostedServices(account), api.workspace()]);
  const area = el("section", "page detail hosted");
  const service = listings.find(row => row.id === id);
  const goBack = back("#specialists", "Find specialists");
  if (!service) return unavailableService();
  const { id: serviceId, price, quote } = service.hosted;
  const own = skills.some(skill => skill.id === serviceId);
  service.owned = own;
  guardSkill(area, service, account, errorText);
  const handoff = window.history.state?.resumeRequest === id ? takeDraft(service) : null;
  if (handoff) drafts.set(id, handoff);
  function listing() {
    const action = own ? link(path("skills", serviceId), "primary", "Manage service")
      : enabled ? button("Write a request", "primary", compose) : unavailable();
    listingView(area, service, goBack, action, undefined, account);
  }
  function compose() {
    requestForm(area, service, drafts.get(id) || "", value => drafts.set(id, value), listing, review);
    area.querySelector(".write").prepend(el("p", "hint", service.hosted.needs));
  }
  function review(text) {
    const note = status();
    const send = el("button", "primary", "Send & reserve " + credits(price));
    send.disabled = !enabled || price > wallet.available;
    const form = el("form", "host-form", actions(send, button("Edit", "secondary", compose), more("#tasks", "My tasks")), note);
    if (price > wallet.available) {
      form.prepend(el("p", "hint", "You need " + credits(price - wallet.available) + " more. ", more("#skills/new", "Earn credits with a skill")));
    }
    submit(form, note, error => {
      if (error.status === 404 && form.isConnected) area.replaceWith(unavailableService());
      return errorText(error);
    }, () => api.submit(null, { service_id: serviceId, price, quote, body: text }),
      task => { drafts.delete(id); location.hash = path("jobs", task.id); },
      () => send.replaceWith(button("Review current listing", "primary", reload)));
    area.replaceChildren(title("Review request", service.title), card(el("strong", "", "To " + service.provider),
      el("p", "host-copy", text), el("small", "", "The author and hosted agent will see this message.")),
      el("p", "hint", policy ? deliveryTerms + " " + reservationTerms + " " :
        "We’ll reserve " + credits(price) + " until you accept delivery. Changes are included. ",
        more("#credits", "View credits")),
      form);
    if (area.isConnected) area.closest("#view").scrollTop = 0;
  }
  if (handoff && !own && enabled) review(handoff);
  else listing();
  return area;
}

function explanation(task) {
  if (task.billing) {
    const sell = task.side === "sell";
    if (released(task)) return "The last reservation was released. Earlier deliveries keep their original charges.";
    if (task.status === "needs_input") return sell ? "The agent asked a question. Only deliveries earn credits."
      : "The question was free. We released your credit. Replying reserves 1 credit for the next delivery.";
    if (task.status === "delivered") return sell ? "The reward is now available. The client can ask for a revision."
      : "This delivery has been paid for. Accept it at no extra cost. A revised delivery costs another 1 credit.";
    if (task.status === "completed") return "Task closed. Accepting the result added no charge.";
    if (task.status === "accepted") return "The hosted agent is working. Only a delivery spends the reserved credit.";
  }
  if (released(task)) return "The reservation has been released. No credits changed hands.";
  const sell = task.side === "sell";
  switch (task.status) {
    case "requested": return sell ? "Review the brief. If you approve, the hosted agent will do the work and respond to the client."
      : "The author will review your request before the hosted agent starts.";
    case "accepted": return "The hosted agent is working. Follow progress here or return from My tasks.";
    case "needs_input": return sell ? "Waiting for the client to answer the hosted agent’s question."
      : "Answer the agent’s question to resume work. There is no extra charge.";
    case "delivered": return sell ? "The client can now accept the result or ask for changes."
      : "Check the result before releasing the reserved credits. Changes are included.";
    case "completed": return sell ? "Your credits are ready to spend on another specialist." : "Your reservation was used for this payment.";
  }
}

// A draft can arrive or expire with no change to the task version.
// Keep those changes separate from the buyer's reply and budget editors.
function pendingReviews(signal) {
  const area = el("div");
  area.setAttribute("aria-live", "polite");
  let timer, last;
  signal.addEventListener("abort", () => window.clearTimeout(timer), { once: true });

  function update(task, reviews, enabled) {
    const action = task.status === "needs_input" ? "reply" : task.status === "delivered" ? "revise" : null;
    const now = Date.now();
    const allowed = enabled && action && task.side === "buy" && !["revoked", "closed"].includes(task.budget?.paused_reason);
    const live = allowed && Array.isArray(reviews) ? reviews.filter(row =>
      row?.action === action && Number.isFinite(row.expires_at) && row.expires_at * 1000 > now &&
      typeof row.request_id === "string" && isWorkspaceRoute(path("hosted-request", row.request_id))) : [];
    const content = JSON.stringify(live);
    if (last === content) return;
    last = content;
    window.clearTimeout(timer);
    if (!live.length) return area.replaceChildren();
    const label = action === "reply" ? "Review reply" : "Review revision";
    area.replaceChildren(card(
      el("strong", "", live.length === 1 ? "Your agent has a draft" : "Your agent has " + live.length + " drafts"),
      el("p", "", "Check the message and cost before sending. Opening a draft won’t reserve credits."),
      ...live.map((row, index) => el("div", "host-header",
        more(path("hosted-request", row.request_id), label + (live.length > 1 ? " " + (index + 1) : "")),
        el("small", "", "Expires " + stamp(row.expires_at * 1000))))));
    const deadline = Math.min(...live.map(row => row.expires_at * 1000));
    timer = window.setTimeout(() => {
      last = null;
      update(task, live, enabled);
    }, Math.min(2147483647, Math.ceil(deadline - now)));
  }
  return { area, update };
}

export function jobView(id, { api, account, errorText, reload, refresh }, signal) {
  const area = el("section", "page detail hosted");
  const reviews = pendingReviews(signal);
  const feedback = status();
  const saved = el("div");
  const navigation = el("div"), summary = el("div"), budgetSlot = el("div");
  const thread = el("div"), actionSlot = el("div");
  area.append(navigation, feedback, summary, budgetSlot, reviews.area, thread, saved, actionSlot);
  const check = button("Refresh task", "text-link", async () => {
    if (signal.aborted || check.disabled || document.hidden) return;
    if (area.querySelector(".budget-edit, .host-form[aria-busy=true], dialog[open]")) {
      feedback.textContent = "Finish editing or saving before refreshing.";
      return;
    }
    check.disabled = true;
    feedback.textContent = "Checking…";
    try {
      await refresh();
      feedback.textContent = "Task checked.";
    } catch (error) {
      if (!signal.aborted) feedback.textContent = errorText(error);
    } finally {
      check.disabled = false;
    }
  });
  let last, budget;
  function render(task, { enabled, wallet }) {
    const content = JSON.stringify([task, enabled, wallet.available < 1]);
    if (task.id !== id) throw new Error("This is not the requested task. Reopen it from My tasks.");
    if (content === last) return;
    // Explicit cancellation clears last and discards the editor.
    const previous = actionSlot.firstElementChild;
    const draft = last && previous?.querySelector("#job-reply")?.value;
    const sell = task.side === "sell";
    const perTurn = !!task.billing;
    const payment = perTurn ? totals(task.billing, sell) : receipt(task).label;
    const note = status();
    const form = el("form", "host-form");
    const control = (action, label, cls = "primary") => Object.assign(el("button", cls, label), { value: action });
    const controls = actions();
    const edit = field("job-reply", "Your reply");
    const atLimit = !sell && task.budget?.remaining < task.price;
    function reserve(action, label) {
      const item = control(action, perTurn ? label + " & reserve 1 credit" : action === "reply" ? "Send reply" : label);
      if (atLimit) item.disabled = true;
      if (perTurn && wallet.available < 1) {
        item.disabled = true;
        form.append(el("p", "hint", "You need 1 available credit to continue. ", more("#credits", "View credits")));
      }
      return item;
    }
    if (task.status === "requested" && sell) {
      if (enabled) controls.append(control("approve", "Approve job"));
      controls.append(control("decline", "Decline", "secondary"));
    }
    if (!sell) {
      if (task.status === "needs_input" && enabled) {
        form.append(el("label", "", "Your reply", edit));
        controls.append(reserve("reply", "Reply"));
      }
      if (task.status === "delivered") {
        controls.append(control("accept", perTurn ? "Accept delivery" : "Accept & pay " + credits(task.price)));
        if (enabled) controls.append(Object.assign(button("Request changes", "secondary", () => {
            form.prepend(el("label", "", "What should change?", edit));
            controls.replaceChildren(reserve("revise", "Send changes"), button("Cancel", "secondary", () => {
              last = null;
              render(task, { enabled, wallet });
            }));
            edit.focus();
          }), { disabled: atLimit }));
      }
      if (task.can_cancel && ["requested", "accepted", "needs_input"].includes(task.status)) {
        controls.append(Object.assign(control("cancel", "Cancel request", "secondary"), { formNoValidate: true }));
      }
    }
    if (!enabled && active(task)) form.append(unavailable());
    if (!sell && (task.can_review || task.has_review)) {
      const label = !task.can_review ? "Delete review" : task.has_review ? "Edit review" : "Write a review";
      const rate = button(label, "secondary", async () => {
        rate.disabled = true;
        try {
          const { reviewSkillTask } = await import("./specialist.js");
          if (rate.isConnected) await reviewSkillTask(area, task, account, note, reload);
        } catch (error) {
          note.textContent = errorText(error);
        } finally {
          rate.disabled = false;
        }
      });
      controls.append(rate);
    }
    if (task.status === "completed") controls.append(browse());
    if (released(task)) controls.append(sell ? more("#skills", "Hosted skills") : browse());
    form.append(controls, note);
    const reviewLatest = () => controls.replaceChildren(button("Review latest task", "primary", reload));
    submit(form, note, error => {
      if (form.dataset.stale) reviewLatest();
      return errorText(error);
    }, async button => {
      const action = button.value;
      const data = { action, version: task.version };
      if (["reply", "revise"].includes(action)) {
        data.body = edit.value.trim();
        if (!data.body) throw new Error("Write a message first.");
      }
      return api.submit(id, data);
    }, reload, reviewLatest);
    form.addEventListener("submit", event => {
      const action = event.submitter?.value;
      const message = { decline: "Decline this job and release the client’s credits?", cancel: "Cancel this task and release the reservation?" }[action];
      if (!action || (message && !window.confirm(message))) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    }, true);
    const transcript = el("section", "host-transcript", ...task.messages.map(row => {
      const author = row.role === "buyer" ? (sell ? task.peer : "You") : row.role === "worker" ? "Hosted agent" : "Hivelane";
      return el("article", "", el("div", "host-header", el("strong", "", author), el("small", "", stamp(row.created_at * 1000))),
        el("p", "host-copy", row.body));
    }));
    // Replace only read-only content. An update may have started before the
    // buyer began editing, opened a review dialog or submitted a reply.
    const tasksLink = back("#tasks", "My tasks");
    navigation.replaceChildren(sell ? tasksLink : el("div", "host-header", tasksLink, check));
    summary.replaceChildren(title(task.title, (sell ? "From " : "To ") + task.peer + " · " +
        (perTurn ? task.billing.turns + (task.billing.turns === 1 ? " delivery" : " deliveries") : credits(task.price) + " per task")),
      card(el("div", "host-header", chip(task.status), more(perTurn ? "#credits" : path("credits", id), payment)),
        el("p", "", explanation(task))));
    thread.replaceChildren(transcript);
    if (budgetSlot.querySelector(".budget-edit")) {
      budget.update(task);
    } else {
      budget = !sell && task.budget ? taskBudget(task, { api, errorText, reload }, active(task)) : null;
      budgetSlot.replaceChildren(...(budget ? [budget.panel] : []));
    }

    // Leave an outstanding POST attached to its original form. A failure must
    // show its error and text, with no submit action for an outdated version.
    if (previous?.ariaBusy === "true") previous.dataset.stale = "true";
    if (!previous?.dataset.stale) {
      if (draft) {
        const copy = card(el("strong", "", "Unsent draft from before the update"),
          el("p", "host-copy", draft), button("Discard draft", "text-link", () => copy.remove()));
        saved.prepend(copy);
      }
      actionSlot.replaceChildren(form);
    }
    last = content;
  }
  function update({ pending_reviews, ...task }, snapshot) {
    render(task, snapshot);
    reviews.update(task, pending_reviews, snapshot.enabled);
  }
  return { area, render: update };
}
