import { el, link, stamp, status } from "./directory.js";
import { action, group, row, promptForm } from "./preferences.js";

export function sources(google, api, detail, refresh) {
  const {sync_active:active, sync_pending:pending, sync_paused:paused, imported, enabled} = google;
  const saved = imported?.contacts_included;
  const current = !enabled ? "Unavailable" : pending ? "Updating…" : active ? "Sync on" : paused ? "Paused" :
    saved ? "Reconnect to sync" : "Not connected";
  const summary = saved ? "Last updated " + stamp(imported.imported_at * 1000) + " · " + imported.members.length + " matches" :
    "Find people you know who allow discovery on Hivelane.";
  if (!detail) return [
    group("Contact sync",row("people","Google Contacts", current + " · " + summary,
      link("#settings/sources/google","s20-action", saved ? "Manage" : "View"))),
    group("Other sources",row("layers","Connected sources", "Manage connectors, imports and access for matching engines.",
      link("#settings/connectors","s20-action","Manage sources"))),
    el("p","s20-note","Signing in with Google does not turn on contact sync. ",
      link("#settings/privacy","text-link","Manage email discovery")),
  ];

  const note = status();
  const actions = el("div","source-controls");
  const sync = async action => {
    for (const b of actions.children) b.disabled = true;
    try {
      if (action === "connect") {
        const {authorization_url} = await api("/account/google/start","POST",{include_contacts:true});
        window.sessionStorage.setItem("hivelane-google-contacts-state",new URL(authorization_url).searchParams.get("state"));
        location.assign(authorization_url);
        return;
      }
      await api("/account/google/contacts/sync","POST",{action});
      await refresh();
    } catch (error) { note.textContent = error.message; }
    finally { for (const b of actions.children) b.disabled = false; }
  };
  function remove(all) {
    promptForm(all ? "Disconnect Google Contacts?" : "Delete imported matches?",
      [el("p","","This removes imported contacts, stops sync and clears the saved sync credential. " +
        (all ? "It also removes the private Google profile import. " : "") +
        "Existing friendships, Google sign-in and the address book in Google stay intact.")],
      all ? "Disconnect" : "Delete matches", async () => {
        await api(all ? "/account/google" : "/account/google/contacts","DELETE");
        return refresh;
      },true);
  }
  if (active) {
    actions.append(action("Pause sync",()=>sync("pause")));
    if (!pending && enabled) actions.append(action("Refresh now",()=>sync("refresh")));
  } else if (enabled) actions.append(paused ? action("Resume sync",()=>sync("resume")) :
    action("Connect Google Contacts",()=>sync("connect")));
  if (pending) actions.append(action("Check progress",refresh));
  const view = group("Google Contacts",row("people",current,summary,actions),
    row("settings","Automatic updates", "While sync is on, a visit after 24 hours refreshes your matches. Pausing keeps existing matches. After 90 days of inactivity, imported contacts expire."),
    saved ? row("specialists","Suggested friends","People who are already friends are excluded.",link("#network","s20-action","View suggestions")) : null,
    saved ? row("layers","Imported contacts","Clear matches and stop sync.",action("Delete matches",()=>remove(false))) : null,
    imported ? row("user","Remove the Google import","Delete imported profile data and contacts.",action("Disconnect",()=>remove(true))) : null);
  if (pending) {
    let attempts = 0;
    const check = async () => {
      if (!view.isConnected) return;
      try {
        const state = await api("/account/google");
        if (!view.isConnected) return;
        if (!state.sync_pending) return refresh();
        if (++attempts < 10) window.setTimeout(check,3000);
        else note.textContent = "Still updating. Check progress again in a moment.";
      } catch (error) { note.textContent = error.message; }
    };
    window.setTimeout(check,3000);
  }
  return [link("#settings/sources","back","← Data sources"),view,note];
}
