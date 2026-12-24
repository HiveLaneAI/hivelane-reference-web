import { button, el, link, path, status } from "./directory.js";
import { credits } from "./directory-api.js";

function summary({ limit, spent, held, remaining }) {
  return el("div", "budget-counts",
    el("strong", "", remaining + " of " + credits(limit) + " left"),
    el("span", "", spent + " spent · " + held + " reserved"));
}

function paused(budget, approving = false) {
  switch (budget.paused_reason) {
    case "revoked": return "Agent disconnected. You can continue in My tasks.";
    case "question_limit": return approving
      ? "Your agent paused after three questions. Review this reply to continue."
      : "Your agent paused after three questions. Answer in this task or review your agent’s next reply.";
    case "revision_failed": return "The last revision failed. Review the previous delivery or request another revision yourself.";
    case "terms_changed": return "Service terms changed. Review each new message before sending.";
    case "insufficient_balance": return "You need an available credit to continue.";
    case "limit_reached": return approving ? "Choose a higher total to send this message."
      : budget.held ? "The last credit is reserved while the agent responds."
      : "Budget reached. Increase the limit to continue.";
    default: return "";
  }
}

// The absolute cap covers all deliveries on this task, including Web revisions.
// Never infer permission or a larger total from the draft URL or unspent wallet.
export function budgetEditor(budget, reservation, submit) {
  const { limit, spent, held, version, paused_reason: reason } = budget;
  const minimum = Math.max(1, spent + held + reservation);
  const custom = Object.assign(el("input"), {
    type: "number", inputMode: "numeric", required: true, min: minimum, max: 999, step: 1,
    name: "budget-custom", ariaLabel: "Total credits", value: limit,
  });
  const box = el("label", "budget-custom", "Total credits", custom);
  const options = el("div", "budget-options");
  const choices = [1, 3, 5];
  for (const value of [...choices, "custom"]) {
    const other = value === "custom";
    const radio = Object.assign(el("input"), {
      type: "radio", name: "budget-limit", value,
      checked: other ? !choices.includes(limit) : limit === value,
      ariaLabel: other ? "Custom" : credits(value),
      disabled: !other && value < minimum,
    });
    options.append(el("label", "", radio, other ? "Custom" : String(value),
      other ? null : el("span", "", value === 1 ? " credit" : " credits")));
  }
  const automatic = Object.assign(el("input"), {
    type: "checkbox", name: "budget-automatic", checked: reason !== "revoked" && budget.automatic === true,
    disabled: reason === "revoked",
  });
  const hint = el("p", "budget-hint");
  hint.setAttribute("aria-live", "polite");
  const message = paused(budget, !!reservation);
  const terms = el("p", "budget-terms");
  const group = el("fieldset", "host-budget",
    el("legend", "", "Task budget"),
    version > 0 ? summary(budget) : null,
    message ? el("p", "budget-alert", message) : null,
    options, box, hint,
    reason === "revoked" ? null : el("label", "budget-auto", automatic,
      "Let my agent send replies and request revisions within this budget."),
    terms);

  function value() {
    const pick = options.querySelector(":checked")?.value;
    const total = pick === "custom" ? custom.valueAsNumber : Number(pick);
    if (!Number.isInteger(total) || total < minimum || total > 999) return null;
    return { limit: total, automatic: automatic.checked, version };
  }
  function update() {
    const other = options.querySelector(":checked")?.value === "custom";
    box.hidden = custom.disabled = !other;
    const selection = value();
    submit.disabled = !selection;
    hint.classList.toggle("budget-alert", !selection);
    hint.textContent = minimum > 999 ? "This task has reached the maximum of 999 credits."
      : !selection ? "Choose a whole number from " + minimum + " to 999."
      : credits(selection.limit) + " total for this task. Questions and retries are free.";
    terms.textContent = automatic.disabled ? "Only you can send messages."
      : reason === "terms_changed" ? "Changing the limit won’t resume automatic replies."
      : automatic.checked ? "Automatic follow-ups depend on your agent app. You control the limit in My tasks."
      : "You’ll approve each new message from your agent.";
  }
  group.oninput = update;
  update();
  return { group, value };
}

export function taskBudget(task, { api, errorText, reload }, active) {
  const { budget } = task;
  const editable = active && budget.paused_reason !== "closed";
  const panel = el("section", "host-budget");
  const change = button("Edit budget", "text-link", edit);
  const description = paused(budget) || (budget.automatic ? "Automatic follow-ups on" : "Approval required for each message");
  panel.append(el("div", "host-header", el("h2", "", "Task budget"), editable ? change : null),
    summary(budget), editable ? el("p", "budget-state", description) : null);
  if (editable && budget.paused_reason === "insufficient_balance") {
    panel.append(link("#credits", "text-link", "View credits"));
  }

  let onUpdate;
  function edit() {
    const save = el("button", "primary", "Save budget");
    const { group, value } = budgetEditor(budget, 0, save);
    const note = status();
    const cancel = button("Cancel", "secondary", () => { form.replaceWith(panel); change.focus(); });
    const form = el("form", "budget-edit", group, el("div", "actions", save, cancel), note);
    onUpdate = latest => {
      if (group.disabled || (latest.version === task.version && latest.status === task.status &&
          JSON.stringify(latest.budget) === JSON.stringify(budget))) return;
      // Keep the exact selection for comparison. It no longer authorizes a save.
      group.disabled = save.disabled = true;
      note.textContent = "This task changed. Review the latest task before editing its budget again.";
      cancel.textContent = "Review latest task";
      cancel.onclick = reload;
    };
    form.onsubmit = async event => {
      event.preventDefault();
      const data = value();
      if (!data || save.disabled || !form.isConnected || document.hidden || location.hash !== path("jobs", task.id)) return;
      group.disabled = save.disabled = cancel.disabled = true;
      note.textContent = "Saving…";
      try {
        await api.budget(task.id, data);
        if (form.isConnected) reload();
      } catch (error) {
        if (!form.isConnected) return;
        note.replaceChildren(errorText(error), " ", button("Review latest task", "text-link", reload));
      }
    };
    panel.replaceWith(form);
    group.querySelector("input:checked:enabled").focus();
  }
  return { panel, update: latest => onUpdate?.(latest) };
}
