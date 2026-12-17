// Shared controls for owner-only settings. No drafts or credentials in browser storage.
import { button, el, icon, status } from "./directory.js";

export const action = (label, click) => button(label, "s20-action", click);
export function row(symbol, title, detail, ...actions) {
  return el("div", "s20-row", symbol && el("span", "s20-icon", icon(symbol)),
    el("div", "fill", el("strong", "", title), detail && el("small", "", detail)),
    actions.length ? el("div", "s20-tools", ...actions) : null);
}
export function group(title, ...items) {
  return el("section", "s20-group", el("h2", "", title), el("div", "panel", ...items));
}

export function avatar({ display_name, photo_url, tone }) {
  const initials = (display_name || "?").trim().split(/\s+/u).slice(0,2).map(part => [...part][0]).join("").toUpperCase();
  const badge = el("span", "myavatar20", initials);
  badge.setAttribute("aria-hidden", "true");
  badge.dataset.tone = tone || "sage";
  if (/^data:image\/jpeg;base64,|^https:\/\/[\w.-]+\.googleusercontent\.com\//i.test(photo_url || "")) {
    const img = Object.assign(el("img"), { src: photo_url, alt: "", referrerPolicy: "no-referrer" });
    img.onerror = () => badge.replaceChildren(initials);
    badge.replaceChildren(img);
  }
  return badge;
}

export function input(name, label, options = {}) {
  const control = Object.assign(el("input"), { name, required: true, autocomplete: "off", ...options });
  return el("label", "preference-field", label, control);
}

// Each prompt owns its form. Closing it drops all form data, including passwords.
export function promptForm(heading, fields, label, send, destructive = false) {
  const dialog = el("dialog", "owner-dialog");
  dialog.setAttribute("aria-label", heading);
  const note = status();
  const cancel = button(label ? "Cancel" : "Close", "secondary", () => dialog.close());
  const submit = label ? Object.assign(el("button", destructive ? "primary danger" : "primary", label), { type:"submit" }) : null;
  const form = el("form", "s20-dialog", el("h2", "", heading), ...fields, note, el("div", "actions", cancel, submit));
  dialog.append(form);
  document.body.append(dialog);
  const close = () => dialog.close();
  window.addEventListener("hashchange", close);
  dialog.onclose = () => {
    window.removeEventListener("hashchange", close);
    dialog.remove();
  };
  form.onsubmit = async event => {
    event.preventDefault();
    if (!submit || submit.disabled) return;
    submit.disabled = true;
    note.textContent = "Saving…";
    try {
      const data = Object.fromEntries(new window.FormData(form));
      const next = await send(data);
      if (dialog.open) {
        close();
        if (typeof next === "function") next();
      }
    } catch (error) {
      submit.disabled = false;
      note.textContent = error.message;
    }
  };
  dialog.showModal();
  return dialog;
}

export const audienceNames = { private: "Only me", friends: "Friends", extended: "Friends of friends", members: "All members" };
