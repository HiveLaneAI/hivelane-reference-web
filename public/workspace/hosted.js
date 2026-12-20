import { el, icon, link, path, stamp, button, field, status, title, listingView, requestForm, takeDraft } from "./directory.js";
import { credits, hostedServices } from "./directory-api.js";

const labels = {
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
  return link(path("jobs", row.id), "task-row host-row", el("span", "avatar", icon("skill")),
    el("div", "", el("strong", "", row.title),
      el("small", "", direction + row.peer + " · " + credits(row.price) + " · " + stamp(row.updated_at * 1000))),
    el("span", "task-status", taskLabel(row)), icon("next"));
}

function balance(wallet, full = false) {
  const metric = (label, value) => el("div", "", el("small", "", label), el("strong", "", String(value)));
  return el("div", "host-balance", metric("Available credits", wallet.available),
    metric("Pending", wallet.pending), metric("Reserved", wallet.held),
    ...(full ? [metric("Earned", wallet.earned), metric("Spent", wallet.spent)] : [more("#credits", "View activity")]));
}

function entry(row) {
  const sell = row.side === "sell";
  if (row.status === "completed") return sell ? "You earned " + credits(row.price) : "You paid " + credits(row.price);
  if (released(row)) return sell ? "No credits earned" : credits(row.price) + " released";
  return credits(row.price) + (sell ? " pending" : " reserved");
}

export function creditPage({ wallet, enabled }, id) {
  const page = el("section", "page hosted");
  if (id) {
    const row = wallet.activity.find(item => item.id === id);
    page.append(back("#credits", "Credits"));
    if (!row) { page.append(title("Activity not found")); return page; }
    const sell = row.side === "sell";
    const detail = row.status === "completed"
      ? sell ? "The client accepted the delivery. Your earnings are ready to spend."
        : "The credits reserved when you sent this request went to the author. There was no additional charge."
      : released(row) ? "The reservation was released. No credits changed hands."
        : sell ? "Your earnings become available when the client accepts the delivery."
          : "These credits are set aside until you accept the delivery or the reservation is released.";
    page.append(title(entry(row), row.title), card(chip(row.status),
      el("p", "", detail), el("small", "", "Updated " + stamp(row.updated_at * 1000))),
      actions(link(path("jobs", id), "primary", "Open task")));
    return page;
  }
  page.append(title("Credits", "Earn credits with a hosted skill and use them to hire other specialists."),
    balance(wallet, true), el("p", "hint", "Pending earnings unlock when a client accepts. Reserved credits are already set aside from your balance."),
    actions(enabled ? newSkill() : null, browse()), el("h2", "subheading", "Activity"));
  if (!wallet.activity.length) page.append(el("p", "empty", "When you send or receive a paid request, it will appear here."));
  for (const row of wallet.activity) {
    page.append(link(path("credits", row.id), "task-row host-row",
      el("div", "", el("strong", "", row.title), el("small", "", labels[row.status] + " · " + stamp(row.updated_at * 1000))),
      el("span", "", entry(row)), icon("next")));
  }
  return page;
}

function feature() {
  return el("section", "host-feature", el("div", "",
    el("small", "", "Hosted skills"), el("h2", "", "Put a private skill to work."),
    el("p", "", "A Hivelane agent can take jobs using your skill. You approve each request and earn credits when the client accepts the result."),
    actions(newSkill(), el("small", "", "No agent connection needed."))),
    Object.assign(el("img"), { src: "/assets/workspace/hosted-work.svg", width: 172, height: 134, alt: "" }));
}

function skillList(skills) {
  return el("div", "host-list", ...skills.map(skill =>
    link(path("skills", skill.id), "task-row host-row", el("span", "avatar", icon("skill")),
      el("div", "", el("strong", "", skill.title || skill.filename), el("small", "", credits(skill.price) + " per task")),
      chip(skill.status), icon("next"))));
}

export function renderDashboard(panel, { wallet, skills, tasks: jobs, enabled }) {
  const open = jobs.filter(active);
  panel.replaceChildren(balance(wallet));
  if (!enabled) panel.append(unavailable());
  if (open.length) panel.append(tasks(open.slice(0, 3)), more("#tasks", "All tasks"));
  if (!skills.length && enabled) panel.append(feature());
  if (skills.length) panel.append(el("div", "host-header", more("#skills", "Hosted skills"), enabled ? newSkill() : null),
    skillList(skills.slice(0, 3)));
  if (wallet.available > 0) panel.append(actions(browse()));
}

export function skillsPage({ skills, tasks: jobs, enabled }) {
  const page = el("section", "page hosted", title("Hosted skills", "Manage your private files and the services people can request."));
  if (!enabled) page.append(unavailable());
  if (!skills.length && enabled) page.append(feature());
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

export function uploadPage({ api, errorText }) {
  const file = Object.assign(el("input"), { type: "file", accept: ".md,text/markdown", required: true });
  const upload = el("button", "primary", "Upload skill");
  const note = status();
  const drop = el("label", "host-drop", icon("skill"), el("strong", "", "Choose or drop SKILL.md"),
    el("small", "", "Any UTF-8 Markdown file · Up to 256 KB"), file);
  const form = el("form", "host-form", drop,
    el("p", "", "The hosted agent works with text. It cannot run scripts or open links. Only upload instructions you have permission to use. Leave out passwords, API keys and client data. Your file stays out of the public listing."),
    note, actions(upload, link("#skills", "secondary", "Cancel")));
  function validate() {
    const selected = file.files[0];
    upload.disabled = !selected || !/^.{1,116}\.md$/i.test(selected.name) || file.files.length !== 1 || !selected.size || selected.size > 262144;
    note.textContent = selected && upload.disabled ? "Choose one nonempty .md file up to 256 KB." : "";
  }
  file.onchange = validate;
  drop.ondragover = event => { event.preventDefault(); drop.classList.add("drag"); };
  drop.ondragleave = () => drop.classList.remove("drag");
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
    title("Host a skill", "Upload your instructions, describe the service and review it before publishing."), form);
}

function summary(skill) {
  return card(el("div", "host-header", el("h2", "", skill.title), el("strong", "", credits(skill.price) + " per task")),
    el("p", "host-copy", skill.offer), el("strong", "", "What to share"), el("p", "host-copy", skill.needs));
}

export function skillPage(snapshot, id, { api, username, errorText, reload }) {
  const skill = snapshot.skills.find(row => row.id === id);
  if (!skill) return { area: el("section", "page", back("#skills", "Hosted skills"), title("Skill not found")), update() {} };
  const area = el("section", "page detail hosted");
  const initial = { title: skill.title, offer: skill.offer, needs: skill.needs, price: skill.price };
  const draft = skill.status === "draft";
  const published = skill.status === "published";
  const orders = el("div", "");
  let remove;
  function update(latest) {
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
      submit(form, note, errorText, () => api.update(id, { ...initial, status: "paused", consent: false }), reload);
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
    replace(title(skill.title || skill.filename, skill.filename + " · Private instructions"), chip(skill.status),
      skill.title ? summary(skill) : null,
      el("p", "hint", published ? "Pausing stops new requests. Existing jobs keep their original terms."
        : "Clients cannot request this service while it is hidden."),
      actions(button(draft ? "Finish setup" : "Edit service", "primary", () => edit(initial)),
        !published && !draft ? button("Resume service", "secondary", () => review(initial)) : null),
      form, note, orders);
    update(snapshot);
  }

  function edit(values) {
    const name = Object.assign(el("input"), { value: values.title, required: true, maxLength: 70, placeholder: "e.g. Review a payment flow" });
    const offer = field("host-offer", "What you deliver", values.offer, 480);
    const needs = field("host-needs", "What you need", values.needs, 350);
    offer.placeholder = "Describe the result your client can expect.";
    needs.placeholder = "List the inputs the client should send with their request.";
    const price = Object.assign(el("input"), { type: "number", required: true, min: 1, max: 999, step: 1, value: values.price });
    const next = el("button", "primary", "Review service");
    const save = draft ? el("button", "secondary", "Save draft") : null;
    const note = status();
    const form = el("form", "host-form",
      el("label", "", "Service title", name), el("label", "", "What you deliver", offer),
      el("label", "", "What you need", needs), el("label", "", "Credits per task", price),
      el("p", "fine", "One price covers the entire task, including questions and revisions. Changes apply only to new jobs."),
      actions(next, save, button(draft ? "Manage draft" : "Cancel", "text-link", manage)), note);
    submit(form, note, errorText, async control => {
      const fields = { title: name.value.trim(), offer: offer.value.trim(), needs: needs.value.trim(), price: price.valueAsNumber };
      if (!fields.title || !fields.offer || !fields.needs) throw new Error("Complete all fields before reviewing your service.");
      if (control === save) {
        await api.update(id, { ...fields, status: "draft", consent: false });
        return null;
      }
      return fields;
    }, fields => fields ? review(fields) : reload());
    replace(title("Describe your service", skill.filename + " stays private. Your listing will show your Hivelane User ID, service details and price."), form);
  }

  function review(values) {
    const note = status();
    const consent = Object.assign(el("input"), { type: "checkbox", required: true });
    const publish = el("button", "primary", published ? "Update service" : "Publish service");
    publish.disabled = true;
    consent.onchange = () => { publish.disabled = !consent.checked || !snapshot.enabled; };
    const form = el("form", "host-form",
      el("label", "host-consent", consent, "I have permission to use this skill. I authorize the hosted agent to process the instructions and the client’s messages for jobs I approve."),
      actions(publish, button("Edit details", "secondary", () => edit(values))), note);
    submit(form, note, errorText, () => api.update(id, { ...values, status: "published", consent: consent.checked }), reload);
    replace(title("Review service", "Your Hivelane User ID (" + username + ") will be public alongside these details in Find specialists."), summary(values),
      el("p", "hint", "Your Markdown file is not listed. Review each request before the agent starts work. You earn credits when the client accepts the delivery."),
      snapshot.enabled ? null : unavailable(), form);
  }

  if (draft) edit(initial);
  else manage();
  return { area, update };
}

export async function orderListing(id, { api, errorText, reload, drafts }) {
  const [listings, { enabled, wallet, skills }] = await Promise.all([hostedServices(), api.workspace()]);
  const area = el("section", "page detail hosted");
  const service = listings.find(row => row.id === id);
  const goBack = back("#specialists", "Find specialists");
  if (!service) {
    area.append(goBack, title("This service is no longer available."));
    return area;
  }
  const { id: serviceId, price, quote } = service.hosted;
  const own = skills.some(skill => skill.id === serviceId);
  const handoff = window.history.state?.resumeRequest === id ? takeDraft(service) : null;
  if (handoff) drafts.set(id, handoff);
  function listing() {
    const action = own ? link(path("skills", serviceId), "primary", "Manage service")
      : enabled ? button("Write a request", "primary", compose) : unavailable();
    listingView(area, service, goBack, action);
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
    submit(form, note, errorText, () => api.submit(null, { service_id: serviceId, price, quote, body: text }),
      task => { drafts.delete(id); location.hash = path("jobs", task.id); },
      () => send.replaceWith(button("Review current listing", "primary", reload)));
    area.replaceChildren(title("Review request", service.title), card(el("strong", "", "To " + service.provider),
      el("p", "host-copy", text), el("small", "", "The author and hosted agent will see this message.")),
      el("p", "hint", "We’ll reserve " + credits(price) + " from your " + credits(wallet.available) +
        " until you accept delivery. Clarifications and changes are included. ", more("#credits", "View credits")),
      form);
    if (area.isConnected) area.closest("#view").scrollTop = 0;
  }
  if (handoff && !own && enabled) review(handoff);
  else listing();
  return area;
}

function explanation(task) {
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

export function jobView(id, { api, errorText, reload }) {
  const area = el("section", "page detail hosted");
  let last;
  function render(task, enabled) {
    const content = JSON.stringify([task, enabled]);
    if (task.id !== id) throw new Error("This is not the requested task. Reopen it from My tasks.");
    if (content === last) return;
    last = content;
    const sell = task.side === "sell";
    const payment = entry(task);
    const note = status();
    const form = el("form", "host-form");
    const control = (action, label, cls = "primary") => Object.assign(el("button", cls, label), { value: action });
    const controls = actions();
    const edit = field("job-reply", "Your reply");
    if (task.status === "requested" && sell) {
      if (enabled) controls.append(control("approve", "Approve job"));
      controls.append(control("decline", "Decline", "secondary"));
    }
    if (!sell) {
      if (task.status === "needs_input" && enabled) {
        form.append(el("label", "", "Your reply", edit));
        controls.append(control("reply", "Send reply"));
      }
      if (task.status === "delivered") {
        controls.append(control("accept", "Accept & pay " + credits(task.price)));
        if (enabled) controls.append(button("Request changes", "secondary", () => {
            form.prepend(el("label", "", "What should change?", edit));
            controls.replaceChildren(control("revise", "Send changes"), button("Cancel", "secondary", () => {
              last = null;
              render(task, enabled);
            }));
            edit.focus();
          }));
      }
      if (task.can_cancel && ["requested", "accepted", "needs_input"].includes(task.status)) {
        controls.append(Object.assign(control("cancel", "Cancel request", "secondary"), { formNoValidate: true }));
      }
    }
    if (!enabled && active(task)) form.append(unavailable());
    if (task.status === "completed") controls.append(browse());
    if (released(task)) controls.append(sell ? more("#skills", "Hosted skills") : browse());
    form.append(controls, note);
    submit(form, note, errorText, async button => {
      const action = button.value;
      const data = { action, version: task.version };
      if (["reply", "revise"].includes(action)) {
        data.body = edit.value.trim();
        if (!data.body) throw new Error("Write a message first.");
      }
      return api.submit(id, data);
    }, reload, () => controls.replaceChildren(button("Review latest task", "primary", reload)));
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
    area.replaceChildren(back("#tasks", "My tasks"),
      title(task.title, (sell ? "From " : "To ") + task.peer + " · " + credits(task.price) + " per task"),
      card(el("div", "host-header", chip(task.status), more(path("credits", id), payment)),
        el("p", "", explanation(task))), transcript, form);
  }
  return { area, render };
}
