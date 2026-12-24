import { el, icon, button, link, status, title } from "./directory.js";
import { api } from "./directory-api.js";
import { policies } from "./billing-links.js";

const names = { starter: ["Starter", "入门"], standard: ["Standard", "标准"], plus: ["Plus", "进阶"] };
const usd = cents => "$" + (cents / 100).toFixed(cents % 100 ? 2 : 0);
const units = amount => amount.toLocaleString("en-US", { maximumFractionDigits: 2 });
const url = (zh, id) => "#credits/top-up" + (zh ? "/zh-CN" : "") + "/" + id;

const retryWindow = 30 * 60_000;
const requestId = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

// Reserve before POST so a reload while awaiting its response is recoverable.
// The tab stores only a scoped retry ID and deadline, never a payment URL.
function checkoutAttempts(account, environment) {
  const memory = new Map();
  return pack => {
    const key = `hivelane-checkout:${environment}:${pack}:${account}`;
    const now = Date.now();
    let entry = memory.get(pack);
    try { entry ??= JSON.parse(window.sessionStorage.getItem(key)); }
    catch { /* Private browsing or malformed data. */ }
    if (typeof entry?.id !== "string" || !requestId.test(entry.id) ||
        !Number.isSafeInteger(entry.expires) || entry.expires <= now || entry.expires > now + retryWindow) {
      entry = { id: crypto.randomUUID(), expires: now + retryWindow };
    }
    // A retry cannot extend the original deadline or persist arbitrary fields.
    const saved = JSON.stringify({ id: entry.id, expires: entry.expires });
    memory.set(pack, entry);
    try { window.sessionStorage.setItem(key, saved); }
    catch { /* Same-page retries still work when tab storage is disabled. */ }
    return {
      id: entry.id,
      clear() {
        if (memory.get(pack) === entry) memory.delete(pack);
        try {
          if (window.sessionStorage.getItem(key) === saved) window.sessionStorage.removeItem(key);
        } catch { /* Storage may be blocked. */ }
      },
    };
  };
}

function definitiveRejection(error) {
  if (error.status === 409) {
    return error.code === "AGENT_CHANGED" || error.message.startsWith("Checkout expired.") ||
      error.message.startsWith("This checkout request has already been used.") ||
      error.message.startsWith("The payment environment has changed.");
  }
  return error.status >= 400 && error.status < 500 && ![408, 425, 429].includes(error.status);
}

function validPacks(data) {
  return data?.provider === "creem" && Array.isArray(data.packs) && data.packs.length === 3 &&
    new Set(data.packs.map(p => p?.id)).size === 3 && data.packs.every(p =>
      typeof p?.id === "string" && Object.hasOwn(names, p.id) && p.currency === "USD" &&
      Number.isSafeInteger(p.price_cents) && p.price_cents > 0 && Number.isSafeInteger(p.credits) && p.credits > 0);
}

// Only follow a Platform-created checkout in the mode the member saw.
// A browser redirect never confirms a payment or credits the balance.
export function checkoutUrl(raw, environment) {
  const hosted = /^https:\/\/checkout\.creem\.io\/ch_[A-Za-z0-9_-]{1,128}$/;
  const checkout = /^https:\/\/(?:www\.)?creem\.io\/(test\/)?checkout\/(?:prod_[A-Za-z0-9_-]{1,128}(?:\/|\?checkout_id=))?ch_[A-Za-z0-9_-]{1,128}$/;
  if (typeof raw === "string" && ["test", "live"].includes(environment)) {
    const match = checkout.exec(raw);
    if (hosted.test(raw) || (match && Boolean(match[1]) === (environment === "test"))) return raw;
  }
  throw new Error("Unexpected checkout URL.");
}

export async function topUpPage(account, hash, { reload, errorText }) {
  if (!account) throw new Error("Sign in to view credit packs.");
  const request = body => api("/v1/credits/top-ups" + (body ? "/checkout" : ""), body, false, undefined, { account });
  const segments = hash.split("/");
  const zh = segments[2] === "zh-CN";
  const copy = (en, cn) => zh ? cn : en;
  let selected = segments[zh ? 3 : 2] || "standard";
  const heading = copy("Top up credits", "充值 Credit");
  const balance = el("strong");
  const area = el("section", "page hosted credit-packs",
    link("#credits", "back", icon("back"), copy("Credits", "Credit 明细")),
    el("div", "pack-heading", title(heading, copy("One-time purchases in USD before tax. No auto-renewal.", "美元一次性充值，价格未含税，不会自动续费。")),
      el("div", "pack-wallet", icon("wallet"), copy("Available", "可用余额"), balance)));
  area.lang = copy("en", "zh-CN");
  let data, available;
  try { data = await request(); }
  catch (error) {
    if (error.status === 401 || error.code === "AGENT_CHANGED") throw error;
  }
  const ready = validPacks(data);
  const order = el("strong");
  const projection = el("p");
  const page = { area, heading, updateBalance(value) {
    available = value;
    balance.textContent = Number.isFinite(value) ? units(value) : "—";
    if (ready) summarize();
  } };
  if (!ready) {
    area.append(status(copy("Credit packs are unavailable. Your balance is unchanged.", "暂时无法加载充值套餐，余额未变动。")),
      button(copy("Try again", "重试"), "secondary", reload));
    return page;
  }

  const { environment } = data;
  const sandbox = data.enabled === true && environment === "test";
  const live = data.enabled === true && environment === "live";
  const enabled = sandbox || live;
  const radioGroup = el("fieldset", "pack-options", el("legend", "", copy("Choose a credit pack", "选择充值套餐")));
  function summarize() {
    const pack = data.packs.find(p => p.id === selected);
    order.textContent = units(pack.credits) + copy(" credits", " Credit") + " · " + usd(pack.price_cents) + " USD";
    projection.textContent = Number.isFinite(available)
      ? copy("Balance after top-up · ", "充值后预计余额 · ") + units(available + pack.credits) + copy(" credits", " Credit") : "";
  }
  for (const { id, price_cents: price, credits } of data.packs) {
    const radio = Object.assign(el("input"), { type: "radio", name: "pack", value: id, checked: selected === id });
    radio.onchange = () => {
      selected = id;
      history.replaceState(null, "", url(zh, id));
      summarize();
      message.textContent = "";
    };
    const unit = +(price / credits).toFixed(2);
    const badge = id === "standard" ? el("span", "pack-badge", copy("Recommended", "推荐")) : null;
    radioGroup.append(el("label", "pack",
      el("span", "pack-name", copy(...names[id]), badge), radio,
      el("span", "pack-quantity", el("strong", "", units(credits)), copy(" credits", " Credit")),
      el("span", "pack-price", el("strong", "", usd(price)), el("small", "", unit + copy("¢ per credit", " 美分 / Credit")))));
  }

  const message = status();
  const reserve = checkoutAttempts(account, environment);
  const label = live ? copy("Continue to Creem", "前往 Creem 付款")
    : sandbox ? copy("Open test checkout", "打开测试结账页") : copy("Payments unavailable", "暂未开放付款");
  const action = button(label, "primary", async () => {
    if (!enabled || action.disabled || !area.isConnected) return;
    radioGroup.disabled = action.disabled = true;
    const route = location.hash;
    message.textContent = live ? copy("Opening Creem checkout…", "正在打开 Creem 结账页…")
      : copy("Opening Creem test checkout…", "正在打开 Creem 测试结账页…");
    let attempt;
    try {
      attempt = reserve(selected);
      const result = await request({ pack_id: selected, request_id: attempt.id, environment });
      if (area.isConnected && location.hash === route) {
        location.assign(checkoutUrl(result.checkout_url, environment));
        attempt.clear();
      }
    } catch (error) {
      if (!area.isConnected) return;
      if (definitiveRejection(error)) attempt?.clear();
      if (error.status === 401 || error.code === "AGENT_CHANGED") return errorText(error);
      if (error.status === 409 && error.message.startsWith("Checkout needs reconciliation.")) {
        message.textContent = copy(
          "Check your credit activity and contact support. Do not pay again until this checkout is resolved.",
          "请检查 Credit 明细并联系客服。核账完成前请勿重复付款。");
      } else {
        message.textContent = live ? copy("Could not open checkout. Check your credit activity before trying again.", "暂时无法打开结账页。重试前请检查 Credit 明细。")
          : copy("Could not open test checkout. Please try again.", "暂时无法打开测试结账页，请重试。");
      }
      radioGroup.disabled = action.disabled = false;
    }
  });
  action.disabled = !enabled;
  const summary = el("div", "", order, projection);
  summary.setAttribute("aria-live", "polite");
  const info = live
    ? copy("Review the total on Creem, including any tax, before paying. Your credits appear here once Creem confirms payment.",
      "请在 Creem 结账页确认含税总价。Creem 确认付款后，Credit 会自动入账。")
    : sandbox ? copy("Creem test mode. No real payment will be taken.", "Creem 测试模式，不会实际扣款。")
    : copy("Payments are unavailable. Previewing a pack won’t place an order.", "暂时无法付款。预览套餐不会下单或扣款。");
  area.append(radioGroup,
    el("div", "pack-summary", summary, action),
    el("p", "pack-state", info), message, policies(zh));
  return page;
}
