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

  let generation = 0;
  let moreHistory;
  let loadedPages = 0;
  function clearAccounts() {
    generation++;
    loadedPages = 0;
    next = 0;
    moreHistory = 0;
    $("more-accounts").hidden = $("more-role-changes").hidden = true;
    $("pilot-accounts").replaceChildren();
    $("role-history").replaceChildren();
    $("role-status").textContent = "";
    $("roles-panel").hidden = true;
  }

  async function roleRequest(path, method, body) {
    try {
      return await api(path, method, body);
    } catch (error) {
      if (error.status === 401 || error.status === 403) {
        clear();
        $("role-status").textContent = "Sign in again to manage account roles.";
      }
      throw error;
    }
  }

  async function changeRole(account, operatorId, page) {
    const grant = account.role === "member";
    const action = grant ? "Grant administrator access to" : "Remove administrator access from";
    if (page !== generation || !window.confirm(action + " @" + account.username +
      "? They will need to sign in again. Their connected agents will keep working.")) return;
    const role = grant ? "administrator" : "member";
    let message;
    try {
      await roleRequest("/admin/accounts/" + encodeURIComponent(account.account_id) + "/role", "PUT",
        { operator_id: operatorId, username: account.username, role, role_version: account.role_version });
      message = "@" + account.username + (grant ? " is now an administrator." : " is now a member.");
    } catch (error) {
      if (page !== generation) return;
      if (error.status !== 409 && error.status !== 404) throw error;
      message = "The account changed. Review the refreshed roles before trying again.";
    }
    if (page !== generation) return;
    const pages = loadedPages;
    clearAccounts();
    const refresh = generation;
    $("role-status").textContent = message;
    for (let i = 0; i < pages && next !== null && refresh === generation; i++) {
      await loadAccounts();
    }
  }

  let historyRequest = 0;
  async function loadHistory(reset = false) {
    const page = generation;
    const request = ++historyRequest;
    const offset = reset ? 0 : moreHistory;
    const data = await roleRequest("/admin/role-changes?offset=" + offset);
    if (page !== generation || request !== historyRequest) return;
    const list = $("role-history");
    if (reset) list.replaceChildren();
    for (const entry of data.changes) {
      const event = entry.role === "administrator" ? " granted admin access to " : " removed admin access from ";
      list.append(node("p", "@" + entry.operator_username + event + "@" + entry.username +
        " · " + new Date(entry.changed_at * 1000).toLocaleString(), "muted"));
    }
    if (!list.childElementCount) list.append(node("p", "No role changes yet.", "muted"));
    moreHistory = data.next_offset;
    $("more-role-changes").hidden = moreHistory === null;
  }

  async function loadAccounts() {
    const page = generation;
    const offset = next;
    const data = await roleRequest("/admin/accounts?offset=" + offset);
    if (page !== generation || next !== offset) return;
    loadedPages++;
    const list = $("pilot-accounts");
    if (!offset) list.replaceChildren();
    for (const account of data.accounts) {
      const item = node("div", undefined, "settings-item");
      item.append(node("strong", account.display_name),
        node("p", "@" + account.username + " · " + account.agents + " active agents", "muted"));
      if (data.operator_id) {
        const role = account.role === "administrator" ? "Administrator" : "Member";
        const reason = account.configured_admin ? "Set by the server operator" :
          account.account_id === data.operator_id ? "Your account" :
          account.must_change_password ? "Waiting for initial password change" : "";
        item.append(node("p", reason ? role + " · " + reason : role));
        if (account.can_change_role) {
          item.append(button(account.role === "member" ? "Grant admin" : "Remove admin",
            () => changeRole(account, data.operator_id, page)));
        }
      }
      list.append(item);
    }
    if (!list.childElementCount) list.append(node("p", "No accounts yet.", "muted"));
    next = data.next_offset;
    $("more-accounts").hidden = next === null;
    if (!offset && data.operator_id) {
      $("roles-panel").hidden = false;
      await loadHistory(true);
    }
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
    clearAccounts();
    for (const button of document.querySelectorAll("[data-admin]")) {
      if (button.dataset.admin === section) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
      $("admin-" + button.dataset.admin).hidden = button.dataset.admin !== section;
    }
    if (section === "indexers") await loadHosts();
    if (section === "credits") await loadPolicy();
    if (section === "accounts") await loadAccounts();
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
    clearAccounts();
    await loadAccounts();
    notice("Pilot account created.");
  });
  $("refresh-delivery-summary").onclick = () => run(deliverySummary, $("refresh-delivery-summary"));
  $("last-failed").onclick = () => run(() => findDelivery(), $("last-failed"));
  $("more-accounts").onclick = () => run(loadAccounts, $("more-accounts"));
  $("more-role-changes").onclick = () => run(() => loadHistory(), $("more-role-changes"));
  function clearPassword() {
    $("pilot-initial-password").value = "";
    $("pilot-credentials").hidden = true;
  }
  $("clear-pilot-credentials").onclick = clearPassword;

  function clear() {
    clearAccounts();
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
