import { button, el, link, icon } from "./directory.js";
import { avatar } from "./preferences.js";
import { privacy, security } from "./security.js";
import { profile } from "./profile.js";
import { sources } from "./sources.js";

export function personalMenu(me, controls) {
  const footer = el("footer");
  footer.id = "personal20";
  const trigger = button("", "person", () => {
    if (!menu.hidden) return close();
    menu.hidden = false;
    trigger.setAttribute("aria-expanded","true");
    menu.querySelector("a").focus({preventScroll:true});
  });
  const menu = el("div","",link("#settings/profile","",icon("user"),"Profile"),
    link("#settings/account","",icon("settings"),"Account & security"),
    link("#settings/billing","",icon("wallet"),"Billing"),
    link("#settings/indexers","",icon("layers"),"My indexers"),link("#advanced","",icon("specialists"),"Advanced search"),
    controls.admin ? link("#admin","",icon("settings"),"Admin console") : null,
    el("div","divide"),button("Sign out","",()=>controls.signOut()));
  menu.id = "personal-links20";
  trigger.setAttribute("aria-controls", menu.id);
  footer.append(trigger,menu);
  function update(p) {
    const name = p.display_name || me.username;
    me.display_name = name;
    trigger.setAttribute("aria-label","Account menu for " + name);
    trigger.replaceChildren(avatar({...p,display_name:name}), el("span","fill",el("strong","",name),
      el("small","","Personal account")), el("span","","···"));
  }
  function close() {
    menu.hidden = true;
    trigger.setAttribute("aria-expanded","false");
  }
  menu.onclick = close;
  for (const type of ["pointerdown","focusin"]) document.addEventListener(type, event => {
    if (!footer.contains(event.target)) close();
  });
  menu.onkeydown = event => {
    if (event.key === "Escape") {
      event.stopPropagation();
      close();
      trigger.focus();
    }
    if (!["ArrowUp","ArrowDown","Home","End"].includes(event.key)) return;
    event.preventDefault();
    const items = [...menu.querySelectorAll("button,a")];
    const offset = items.indexOf(document.activeElement) + (event.key === "ArrowUp" ? -1 : 1);
    items[event.key === "Home" ? 0 : event.key === "End" ? items.length-1 : (offset+items.length)%items.length].focus();
  };
  close();
  update(me);
  return {footer,update};
}

export async function settingsPage(section, me, {api}, update, refresh, errorText) {
  const page = section.split("/")[0];
  const tabs = el("nav","s20-tabs");
  tabs.setAttribute("aria-label","Settings");
  for (const [id,label] of [["profile","Profile"],["account","Account & security"],["sources","Data sources"],["privacy","Privacy"],["billing","Billing"]]) {
    const item = link("#settings/" + id,"", label);
    if (page === id) item.setAttribute("aria-current","page");
    tabs.append(item);
  }
  const area = el("section","page s20",el("h1","title","Settings"),tabs);
  if (page === "billing") {
    const { billingPage } = await import("./billing.js");
    area.append(await billingPage(me.account_id, section.split("/")[1], errorText));
  } else if (page === "sources") {
    area.append(...sources(await api("/account/google"),api,section === "sources/google",refresh));
  } else {
    const a = await api("/account/settings");
    if (a.username !== me.username) throw Object.assign(new Error("Account changed"), {code:"AGENT_CHANGED"});
    if (page === "privacy") area.append(...privacy(a,api));
    else if (page === "account") area.append(...security(a,api,refresh));
    else area.append(...profile(await api("/account/profile"),a,api,update));
  }
  return area;
}
