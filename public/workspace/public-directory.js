import { publicServices } from "./directory-api.js";
import {
  el, link, status, title, icon, button, directoryView, listingView, requestForm, saveDraft, unavailableService, guardSkill,
} from "./directory.js";

let query = "";
const back = () => link("#specialists", "back", icon("back"), "Find specialists");

function detail(service) {
  const area = el("section", "page detail");
  if (service.hosted) guardSkill(area, service);
  let draft = "";
  function listing() {
    listingView(area, service, back(), button("Write a request", "primary", compose));
  }
  function compose() {
    requestForm(area, service, draft, value => { draft = value; }, listing, review);
  }
  function review(text) {
    const note = status("Sign in to send. You’ll review the request again before it goes to the specialist.");
    const destination = "#workspace/service/" + encodeURIComponent(service.id);
    const signIn = link("/sign-in" + destination, "primary", "Sign in to send");
    const register = link("/sign-in?mode=register" + destination, "secondary", "Create account");
    for (const action of [signIn, register]) {
      action.onclick = event => {
        try {
          saveDraft(service, text);
        } catch {
          event.preventDefault();
          note.textContent = "Your browser couldn’t save this draft. Copy it before signing in from the navigation.";
        }
      };
    }
    area.replaceChildren(title("Review request", service.title),
      el("div", "review", el("strong", "", "To " + service.provider), el("p", "", text)),
      note, el("div", "actions", signIn, register, button("Edit", "secondary", compose)));
    signIn.focus();
  }
  listing();
  return area;
}

export function showPublicDirectory(view, hash, services, search) {
  if (hash === "#specialists") {
    if (search !== undefined) query = search;
    view.replaceChildren(directoryView(services, query, value => { query = value; }, publicServices));
  } else {
    const id = decodeURIComponent(hash.slice("#service/".length));
    const service = services.find(item => item.id === id);
    view.replaceChildren(service ? detail(service) : unavailableService());
  }
}
