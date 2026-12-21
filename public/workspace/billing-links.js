import { el, link } from "./directory.js";

// Operators may supply a localized policy URL for each link in the assembly.
export function policies(chinese = false) {
  const group = el("div", "billing-policies");
  for (const [name, en, zh] of [["pricing", "Pricing", "价格"], ["terms", "Terms", "服务条款"],
    ["refunds", "Refund policy", "退款政策"], ["privacy", "Privacy policy", "隐私政策"]]) {
    const meta = suffix => document.querySelector('meta[name="hivelane-billing-' + name + suffix + '"]')?.content;
    const value = (chinese && meta("-zh-CN")) || meta("");
    const url = value && URL.canParse(value, location.origin) ? new URL(value, location.origin) : null;
    const safe = url && !url.username && !url.password && (url.protocol === "https:" || url.origin === location.origin);
    if (safe || name === "privacy") group.append(link(safe ? url.href : "/privacy", "", chinese ? zh : en));
  }
  return group;
}
