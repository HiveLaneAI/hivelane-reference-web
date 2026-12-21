import { deliveryLabel } from "./delivery-status.js";

export function createAdmin({ $, api, node, button, form, run, notice }) {
  let next = 0;

  let summaryRequest = 0;
  let policyRequest = 0;
  let policyVersion;
  const policyForm = $("credit-policy-form");
  const depositForm = $("deposit-form");
  let operator;
  form("deposit-form", async values => {
    if (!operator || depositForm.hidden || !depositForm.reportValidity()) return;
    const data = { username: values.username.trim(), credits: Number(values.credits),
      reference: values.reference.trim(), operator_id: operator };
    if (!window.confirm("Add " + data.credits + " credits to @" + data.username + "? This deposit is permanent.")) return;
    const request = ++policyRequest;
    const receipt = await api("/admin/credits/deposits", "POST", data);
    if (request !== policyRequest) return;
    depositForm.reset();
    await loadPolicy("Deposit " + receipt.reference + " recorded for @" + receipt.username + " · " + receipt.credits + " credits.");
    depositForm.querySelector("details").open = true;
  });
  const fields = ["signup_credits", "skill_reward", "agent_reward"];

  function showPolicy(data, message) {
    if (data.operator_id) {
      operator = data.operator_id;
      const rows = $("deposit-history");
      rows.replaceChildren();
      for (const d of data.deposits || []) {
        rows.append(node("p", "@" + d.username + " · +" + d.credits + " · " + d.reference +
          " · " + new Date(d.created_at * 1000).toLocaleString() + " · @" + d.operator, "muted"));
      }
      if (!rows.childElementCount) rows.append(node("p", "No deposits yet.", "muted"));
      depositForm.hidden = false;
    }
    policyVersion = data.version;
    for (const key of fields) policyForm.elements[key].value = data[key];
    $("credit-policy-version").textContent = "Version " + data.version;
    $("credit-policy-status").textContent = message;
    const history = $("credit-policy-history");
    history.replaceChildren();
    for (const update of data.history) {
      const row = node("div", undefined, "settings-item");
      row.append(node("strong", "Version " + update.version),
        node("p", [update.updated_by, new Date(update.updated_at * 1000).toLocaleString()].filter(Boolean).join(" · "), "muted"),
        node("p", "Signup " + update.signup_credits + " · Hosted skill " + update.skill_reward + " · Agent " + update.agent_reward));
      history.append(row);
    }
    if (!data.history.length) history.append(node("p", "No changes yet.", "muted"));
    policyForm.hidden = false;
  }

  async function loadPolicy(message = "") {
    const request = ++policyRequest;
    policyVersion = undefined;
    policyForm.hidden = true;
    $("credit-policy-history").replaceChildren();
    $("credit-policy-status").textContent = "Loading credit policy…";
    try {
      const policy = await api("/admin/credits");
      if (request === policyRequest) showPolicy(policy, message);
    } catch (error) {
      if (request === policyRequest) $("credit-policy-status").textContent = error.message;
    }
  }

  form("credit-policy-form", async values => {
    if (policyVersion === undefined || !policyForm.reportValidity()) return;
    const request = ++policyRequest;
    const changes = Object.fromEntries(fields.map(key => [key, Number(values[key])]));
    const version = policyVersion;
    policyVersion = undefined;
    $("credit-policy-status").textContent = "Saving…";
    try {
      const updated = await api("/admin/credits", "PUT", { version, ...changes });
      if (request === policyRequest) showPolicy(updated, "Credit policy saved.");
    } catch (error) {
      if (request !== policyRequest) return;
      if (error.status === 409) return loadPolicy("The policy changed elsewhere. Review the latest values before saving.");
      policyVersion = version;
      $("credit-policy-status").textContent = error.message;
    }
  });

  async function deliverySummary() {
    const request = ++summaryRequest;
    const { groups } = await api("/admin/deliveries/summary");
    if (request !== summaryRequest) return;
    const summary = $("delivery-summary");
    summary.replaceChildren();
    for (const [kind, title] of [["requests", "Requests"], ["notifications", "Notifications"],
      ["connection_checks", "Connection checks"]]) {
      const rows = groups.filter(row => row.kind === kind);
      const count = rows.reduce((sum, row) => sum + row.count, 0);
      summary.append(node("h3", title + " (" + count + ")"));
      for (const row of rows) summary.append(node("p", row.count + " · " + deliveryLabel(row), "muted"));
    }
  }

  async function findDelivery(id) {
    const result = $("delivery-result");
    result.hidden = true;
    const data = await api("/admin/deliveries" + (id ? "?event_id=" + encodeURIComponent(id) : ""));
    result.replaceChildren(
      node("h3", data.recipient),
      node("p", data.id, "muted"),
      node("p", `${deliveryLabel(data)} · ${data.attempts} webhook attempts`),
    );
    if (data.http_status) result.append(node("span", `HTTP ${data.http_status}`, "status-badge"));
    if (data.last_error) result.append(node("p", data.last_error.replaceAll("_", " "), "muted"));
    result.hidden = false;
  }

  async function loadAccounts() {
    const data = await api("/admin/accounts?offset=" + next);
    const list = $("pilot-accounts");
    if (next === 0) list.replaceChildren();
    for (const account of data.accounts) {
      const item = node("div", undefined, "settings-item");
      item.append(node("strong", account.display_name),
        node("p", `@${account.username} · ${account.agents} active Agents`, "muted"));
      list.append(item);
    }
    if (!list.childElementCount) list.append(node("p", "There are no pilot accounts.", "muted"));
    next = data.next_offset;
    $("more-accounts").hidden = next === null;
  }

  async function loadHosts() {
    const { allowed_hosts } = await api("/admin/indexers");
    const list = $("allowed-indexers");
    list.replaceChildren();
    for (const host of allowed_hosts) {
      const item = node("div", undefined, "settings-item");
      item.append(node("p", host), button("Remove", async () => {
        await api("/admin/indexers/" + encodeURIComponent(host), "DELETE");
        await loadHosts();
        notice("Hostname removed.");
      }));
      list.append(item);
    }
    if (!list.childElementCount) list.append(node("p", "No external hosts approved.", "muted"));
  }

  async function open(section) {
    notice();
    for (const button of document.querySelectorAll("[data-admin]")) {
      if (button.dataset.admin === section) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
      $("admin-" + button.dataset.admin).hidden = button.dataset.admin !== section;
    }
    if (section === "indexers") await loadHosts();
    if (section === "credits") await loadPolicy();
    if (section === "accounts") {
      next = 0;
      await loadAccounts();
    }
  }

  for (const button of document.querySelectorAll("[data-admin]")) {
    button.onclick = () => run(() => open(button.dataset.admin), button);
  }
  form("delivery-lookup", data => findDelivery(data.event_id.trim()));
  form("allow-indexer", async data => {
    await api("/admin/indexers", "POST", data);
    $("allow-indexer").reset();
    await loadHosts();
    notice("Hostname approved.");
  });
  form("provision-account", async data => {
    const result = await api("/admin/accounts", "POST", data);
    $("provision-account").reset();
    $("pilot-initial-password").value = result.initial_password;
    $("pilot-credentials").hidden = false;
    next = 0;
    await loadAccounts();
    notice("Pilot account created.");
  });
  $("refresh-delivery-summary").onclick = () => run(deliverySummary, $("refresh-delivery-summary"));
  $("last-failed").onclick = () => run(() => findDelivery(), $("last-failed"));
  $("more-accounts").onclick = () => run(loadAccounts, $("more-accounts"));
  function clearPassword() {
    $("pilot-initial-password").value = "";
    $("pilot-credentials").hidden = true;
  }
  $("clear-pilot-credentials").onclick = clearPassword;

  function clear() {
    summaryRequest++;
    policyRequest++;
    policyVersion = undefined;
    operator = undefined;
    depositForm.hidden = true;
    depositForm.reset();
    $("deposit-history").replaceChildren();
    policyForm.reset();
    policyForm.hidden = true;
    $("credit-policy-history").replaceChildren();
    $("credit-policy-status").textContent = "";
    $("delivery-summary").replaceChildren();
    $("delivery-result").hidden = true;
    clearPassword();
    for (const id of ["delivery-result", "pilot-accounts", "allowed-indexers"]) $(id).replaceChildren();
    for (const id of ["delivery-lookup", "allow-indexer", "provision-account"]) $(id).reset();
  }

  return { open, clear };
}
