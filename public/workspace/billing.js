import { button, el, link, status } from "./directory.js";
import { api } from "./directory-api.js";
import { checkoutClient, portalUrl } from "./paddle.js";

const labels = { free: "Free", active: "Active", paused: "Paused", past_due: "Payment failed", canceled: "Canceled" };
const cycles = { monthly: "month", yearly: "year" };

function policies() {
  const group = el("div", "billing-policies");
  for (const [name, label] of [["pricing", "Pricing"], ["terms", "Terms"], ["refunds", "Refund policy"]]) {
    const value = document.querySelector('meta[name="hivelane-billing-' + name + '"]')?.content;
    if (value && URL.canParse(value, location.origin)) {
      const url = new URL(value, location.origin);
      if (url.protocol === "https:" || url.origin === location.origin) group.append(link(url.href, "", label));
    }
  }
  group.append(link("/privacy", "", "Privacy policy"));
  return group;
}

function exportReport(rows) {
  const csv = ["Month (UTC),Earned,Spent", ...rows.map(r => [r.month, r.earned, r.spent].join(","))];
  const href = URL.createObjectURL(new Blob([csv.join("\r\n") + "\r\n"], { type: "text/csv;charset=utf-8" }));
  const download = link(href);
  download.download = "hivelane-credits-" + rows[0].month + ".csv";
  download.click();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}

function report(rows) {
  // Only the fixed month key and numerical totals can enter the CSV.
  if (!Array.isArray(rows) || !rows.length || !rows.every(r => typeof r.month === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(r.month)
      && Number.isFinite(r.earned) && Number.isFinite(r.spent))) throw new Error("Invalid report.");
  const table = el("table", "", el("thead", "", el("tr", "",
    ...["Month (UTC)", "Earned", "Spent"].map(name => Object.assign(el("th", "", name), { scope: "col" })))),
    el("tbody", "", ...rows.map(r => el("tr", "", Object.assign(el("th", "", r.month), { scope: "row" }),
      el("td", "", r.earned), el("td", "", r.spent)))));
  table.setAttribute("aria-label", "Monthly credit activity");
  return el("section", "billing-report", el("div", "billing-row", el("h2", "", "Monthly credit activity"),
    button("Download CSV", "s20-action", () => exportReport(rows))),
    el("p", "", "Only settled turns count. Totals exclude grants and reservations. This month’s figures are provisional."),
    el("div", "panel", table));
}

function dates({ paid_until, cancel_at_period_end, status }) {
  if (!paid_until) return "";
  const date = new Date(paid_until).toLocaleDateString("en-US", {
    month: "short", day: "numeric", year: "numeric", timeZone: "UTC",
  });
  return (cancel_at_period_end ? "Access ends " : status === "active" ? "Renews " : "Paid through ") + date + " UTC.";
}

export async function billingPage(account, intent, errorText) {
  if (!account) throw new Error("Sign in to view your billing details.");
  const request = (path = "", body) => api("/v1/billing" + path, body, false, undefined, { account });
  const page = el("div", "billing");
  const card = el("section", "panel billing-plan");
  const message = status();
  const activity = el("div");
  const refresh = button("Refresh status", "s20-action", () => refreshStatus());
  const badge = el("span", "billing-badge");
  const head = el("div", "billing-row", el("h2", "", "Your plan"), refresh);
  page.append(head, card, message, activity, policies());
  let choice, busy = false;

  function lock(value) {
    busy = value;
    for (const control of page.querySelectorAll("button, input")) control.disabled = value;
  }

  function failure(error, text) {
    if (!page.isConnected) return;
    if (error.status === 401 || error.code === "AGENT_CHANGED") return errorText(error);
    message.textContent = text;
    lock(false);
  }

  async function refreshStatus(waitForPayment = false) {
    if (busy && !waitForPayment) return;
    lock(true);
    message.textContent = waitForPayment ? "Waiting for confirmation from Paddle…" : "Refreshing…";
    try {
      // Payment events are hints. Only Platform can grant access to the report.
      for (const delay of waitForPayment ? [0, 1000, 2500, 5000] : [0]) {
        if (delay) await new Promise(resolve => setTimeout(resolve, delay));
        if (!page.isConnected) return;
        const data = await request();
        if (!page.isConnected) return;
        if (waitForPayment && !data.pro && !["past_due", "paused", "canceled"].includes(data.status)) continue;
        message.textContent = "";
        await render(data);
        return;
      }
      message.textContent = "Confirmation is taking longer than expected. Refresh status before trying again.";
    } catch (error) {
      if (!page.isConnected) return;
      if (error.status === 401 || error.code === "AGENT_CHANGED") return errorText(error);
      message.textContent = "Could not confirm your plan. Refresh status to try again.";
    }
    // Keep purchases locked while the outcome is uncertain.
    busy = false;
    refresh.disabled = false;
  }

  async function start(data) {
    if (busy) return;
    lock(true);
    message.textContent = "Opening Paddle checkout…";
    try {
      const open = await checkoutClient(data);
      if (!page.isConnected) return;
      const { transaction_id } = await request("/checkout", { interval: choice });
      if (!page.isConnected) return;
      message.textContent = "Complete checkout in Paddle.";
      open(transaction_id, name => {
        if (!page.isConnected) return;
        if (name === "checkout.completed") return refreshStatus(true);
        if (name === "checkout.payment.failed") message.textContent = "Payment failed. Try again in Paddle or close checkout.";
        if (name === "checkout.closed" || name === "checkout.error") {
          lock(false);
          if (name === "checkout.closed") return refreshStatus();
          message.textContent = "Could not open checkout. Refresh status to try again.";
        }
      });
    } catch (error) {
      failure(error, "Could not open checkout. Refresh status to try again.");
    }
  }

  async function manage(data) {
    if (busy) return;
    lock(true);
    try {
      const { url } = await request("/portal", {});
      if (page.isConnected) location.assign(portalUrl(url, data.environment));
    } catch (error) {
      failure(error, "Could not open the Paddle portal. Please try again.");
    }
  }

  async function discard() {
    if (busy) return;
    lock(true);
    try {
      await request("/discard", {});
      if (!page.isConnected) return;
      lock(false);
      await refreshStatus();
    } catch (error) {
      failure(error, "Could not discard checkout. Refresh status to check your plan.");
    }
  }

  async function render(data) {
    const pending = data.status === "pending" && !data.can_manage;
    const available = data.enabled && ((data.environment === "sandbox" && data.client_token?.startsWith("test_"))
      || (data.environment === "production" && data.client_token?.startsWith("live_")));
    const buying = !data.pro && (pending || data.status === "canceled" || (data.status === "free" && !data.can_manage));
    const state = data.status === "pending" ? (pending ? "Checkout pending" : "Confirming payment")
      : data.cancel_at_period_end && data.pro ? "Cancellation scheduled" : labels[data.status];
    badge.textContent = state;
    const title = data.pro || !buying ? "Hivelane Pro" : available ? "Upgrade to Pro" : "Hivelane Free";
    card.replaceChildren(el("div", "billing-row", el("h3", "", title), badge));
    activity.replaceChildren();
    if (data.environment === "sandbox" && data.enabled) {
      card.append(el("p", "billing-sandbox", "Sandbox · Test payments only. No real charges."));
    }
    if (buying) {
      card.append(el("p", "", "Free includes your credit balance and receipts. With Pro, compare credits earned and spent each month and download a CSV. Reports cover this month and the previous 11 months in UTC."));
      const options = el("fieldset", "", el("legend", "", "Billing cycle"));
      const plans = data.plans.filter(p => Object.hasOwn(cycles, p.interval) && Number.isFinite(p.amount_usd));
      choice = [choice, intent, data.interval, "monthly"].find(value => plans.some(p => p.interval === value));
      for (const { interval, amount_usd } of plans) {
        const radio = Object.assign(el("input"), { type: "radio", name: "billing-cycle", value: interval,
          checked: choice === interval, onchange: () => { choice = interval; } });
        options.append(el("label", "", radio, el("span", "", interval === "monthly" ? "Monthly" : "Yearly",
          el("strong", "", "$" + amount_usd + " USD / " + cycles[interval]))));
      }
      if (available && choice) {
        const submit = button("Continue to checkout", "primary", () => start(data));
        card.append(options, el("p", "", "Renews automatically until canceled. Paddle shows applicable taxes before you pay."),
          el("div", "actions", submit, pending ? button("Discard checkout", "s20-action", discard) : null));
      } else {
        card.append(el("p", "billing-sandbox", "Checkout is unavailable. Paid subscriptions and card top-ups are not open yet. No payment will be taken."));
        if (plans.length) card.append(el("p", "", "Pro preview · " +
          plans.map(p => "$" + p.amount_usd + " USD / " + cycles[p.interval]).join(" or ")));
        if (pending) card.append(button("Discard checkout", "s20-action", discard));
      }
    } else {
      const plan = data.plans.find(p => p.interval === data.interval);
      const amount = plan ? "$" + plan.amount_usd + " USD / " + cycles[data.interval] : "";
      card.append(el("p", "", [amount, dates(data)].filter(Boolean).join(" · ")));
    }
    if (data.can_manage) {
      card.append(el("div", "actions", button("Manage subscription", "s20-action", () => manage(data))),
        el("small", "", "Use your billing email in the Paddle portal to manage payments and cancellation."));
    }
    card.append(el("small", "", "Pro includes no extra credits. ", link("#credits", "", "View credit activity")));
    if (data.pro) {
      try {
        const { months } = await request("/report");
        activity.append(report(months));
      } catch (error) {
        if (error.status === 401 || error.code === "AGENT_CHANGED") throw error;
        activity.append(status("Report unavailable. Refresh status to try again."));
      }
    }
    lock(false);
  }

  try {
    await render(await request());
  } catch (error) {
    if (error.status !== 404) throw error;
    card.append(el("p", "", "Checkout is unavailable on this instance."));
  }
  return page;
}
