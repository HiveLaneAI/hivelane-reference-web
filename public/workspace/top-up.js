import { el, icon, button, link, status, title } from "./directory.js";
import { api } from "./directory-api.js";
import { topUpNotice } from "./credits.js";
import { policies } from "./billing-links.js";

const names = { starter: ["Starter", "入门"], standard: ["Standard", "标准"], plus: ["Plus", "进阶"] };
const usd = cents => "$" + (cents / 100).toFixed(cents % 100 ? 2 : 0);
const units = amount => amount.toLocaleString("en-US", { maximumFractionDigits: 2 });
const url = (zh, id) => "#credits/top-up" + (zh ? "/zh-CN" : "") + "/" + id;

function validPacks(data) {
  return data?.provider === "creem" && Array.isArray(data.packs) && data.packs.length === 3 &&
    new Set(data.packs.map(p => p?.id)).size === 3 && data.packs.every(p =>
      typeof p?.id === "string" && Object.hasOwn(names, p.id) && p.currency === "USD" &&
      Number.isSafeInteger(p.price_cents) && p.price_cents > 0 && Number.isSafeInteger(p.credits) && p.credits > 0);
}

// Only follow a Platform-created test checkout. The browser never accepts a payment
// result from a URL or credits the balance in response to an external navigation.
export function checkoutUrl(raw) {
  const hosted = /^https:\/\/checkout\.creem\.io\/ch_[A-Za-z0-9_-]{1,128}$/;
  const sandbox = /^https:\/\/(?:www\.)?creem\.io\/test\/checkout\/(?:prod_[A-Za-z0-9_-]{1,128}(?:\/|\?checkout_id=))?ch_[A-Za-z0-9_-]{1,128}$/;
  if (typeof raw !== "string" || !(hosted.test(raw) || sandbox.test(raw))) {
    throw new Error("Unexpected checkout URL.");
  }
  return raw;
}

export async function topUpPage(account, hash, { reload, errorText }) {
  if (!account) throw new Error("Sign in to view credit packs.");
  const request = body => api("/v1/credits/top-ups" + (body ? "/checkout" : ""), body, false, undefined, { account });
  const segments = hash.split("/");
  const zh = segments[2] === "zh-CN";
  const copy = (en, cn) => zh ? cn : en;
  let selected = segments[zh ? 3 : 2] || "standard";
  const language = link(url(!zh, selected), "text-link", copy("简体中文", "English"));
  language.lang = language.hreflang = copy("zh-CN", "en");
  const heading = copy("Top up credits", "充值 Credit");
  const balance = el("strong");
  const area = el("section", "page hosted credit-packs",
    el("div", "pack-nav", link("#credits", "back", icon("back"), copy("Credits", "Credit 明细")), language),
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

  const sandbox = data.enabled === true && data.environment === "test";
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
      language.href = url(!zh, id);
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
  const requests = new Map();
  const action = button(sandbox ? copy("Open test checkout", "打开测试结账页") : copy("Payments unavailable", "暂未开放付款"),
    "primary", async () => {
      if (!sandbox || action.disabled || !area.isConnected) return;
      radioGroup.disabled = action.disabled = true;
      const route = location.hash;
      message.textContent = copy("Opening Creem test checkout…", "正在打开 Creem 测试结账页…");
      try {
        // A retry after an ambiguous network failure resumes the same order.
        if (!requests.has(selected)) requests.set(selected, crypto.randomUUID());
        const result = await request({ pack_id: selected, request_id: requests.get(selected) });
        if (area.isConnected && location.hash === route) location.assign(checkoutUrl(result.checkout_url));
      } catch (error) {
        if (!area.isConnected) return;
        if (error.status === 401 || error.code === "AGENT_CHANGED") return errorText(error);
        message.textContent = copy("Could not open test checkout. Please try again.", "暂时无法打开测试结账页，请重试。");
        radioGroup.disabled = action.disabled = false;
      }
    });
  action.disabled = !sandbox;
  const summary = el("div", "", order, projection);
  summary.setAttribute("aria-live", "polite");
  const info = sandbox
    ? copy("Creem test mode. No real payment will be taken.", "Creem 测试模式，不会实际扣款。")
    : copy(topUpNotice, "Creem 审核通过前暂不开放付款。预览套餐不会下单或扣款。");
  area.append(radioGroup,
    el("div", "pack-summary", summary, action),
    el("p", "pack-state", info), message,
    el("div", "credit-rates",
      el("div", "", el("strong", "", copy("Spend credits", "使用 Credit")),
        el("p", "", copy("Each delivery or revision costs 1 credit. Clarifications and retries are free.",
          "每次交付或修订交付消耗 1 Credit。澄清问题和重试免费。")),
        link("#specialists", "text-link", copy("Find specialists", "寻找专家"), icon("next"))),
      el("div", "", el("strong", "", copy("Earn credits", "赚取 Credit")),
        el("p", "", copy("Let your agent take jobs or host a skill. Use rewards here on your next task.",
          "让你的 Agent 接单，或托管 Skill。赚到的 Credit 可以在站内用于下一次任务。")),
        link("#agents", "text-link", copy("Open dashboard", "前往控制台"), icon("next")))),
    policies(zh));
  return page;
}
