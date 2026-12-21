import { el, link, stamp, status } from "./directory.js";
import { action, row, group, input, promptForm, audienceNames } from "./preferences.js";

export function security(a, api, refresh) {
  const post = (path, body) => api("/account/" + path, "POST", body);
  const info = text => el("p", "", text);
  const password = () => a.has_password
    ? input("current_password", "Current password", {type:"password", autocomplete:"current-password", maxLength:256})
    : info("For your security, sign in again if your session is more than ten minutes old.");
  function change(title, fields, label, path, done = refresh, destructive = false) {
    return promptForm(title, [...fields, password()], label, async data => {
      const result = await post(path, data);
      return () => done(result);
    }, destructive);
  }
  function username() {
    change("Change username", [info("Use 3–24 lowercase letters, digits or underscores. Start with a letter or digit."),
      input("username", "Username", {value:a.username, maxLength:24, pattern:"[a-z0-9][a-z0-9_]{2,23}"})],
    "Save username", "username", () => location.reload());
  }
  function email(address = "") {
    const purpose = a.email_signin_enabled === false
      ? "Your sign-in stays the same. You choose who can find you in Privacy."
      : "Once verified, you can use this address to sign in with a code.";
    const discovery = a.email || a.discovery_email
      ? "Your current address stays in place until you verify the new one. Email discovery will turn off."
      : "Verifying your email leaves discovery off.";
    promptForm(a.email ? "Change email" : "Verify your email", [
      info(purpose + " " + discovery),
      input("email", "Email address", {type:"email", value:address, maxLength:254, autocomplete:"email"}),
      password(),
    ], "Send code", async data => {
      const {challenge_id} = await post("email/start", data);
      const recipient = data.email.trim();
      return () => checkEmail(recipient, challenge_id);
    });
  }
  function checkEmail(address, challenge_id) {
    const retry = action("Request another code", () => {
      dialog.close();
      email(address);
    });
    const dialog = promptForm("Check your email", [
      info("We sent a six-digit code to " + address + ". It expires in 10 minutes."),
      input("code","Verification code", {inputMode:"numeric", pattern:"[0-9]{6}", maxLength:6, autocomplete:"one-time-code"}),
      info("No email? Check your spam folder or request a new code after 45 seconds."),
      retry,
    ], "Verify email", async ({code}) => {
      retry.disabled = true;
      try {
        await post("email/verify", {challenge_id, code});
        return refresh;
      } finally { retry.disabled = false; }
    });
  }
  function setPassword() {
    const options = {type:"password", minLength:12, maxLength:256, autocomplete:"new-password"};
    promptForm(a.has_password ? "Change password" : "Set a password", [
      info("Use at least 12 characters. Other sessions and connected agents will need to sign in again."), password(),
      input("new_password", "New password", options), input("confirm", "Repeat password", options),
    ], "Save password", async ({confirm,...data}) => {
      if (confirm !== data.new_password) throw new Error("Enter the same password twice.");
      await post("password", data);
      return () => location.reload();
    });
  }
  function google() {
    if (a.google_linked) return change("Unlink Google sign-in?",
      [info("Use your username and password to sign in next time. Manage Contacts separately in Data sources.")],
      "Unlink Google", "google/unlink", refresh, true);
    promptForm("Link Google sign-in", [info("This lets you sign in with Google. Contact sync stays separate."), password()],
      "Continue with Google", async data => {
        const result = await api("/auth/google/link", "POST", data);
        return () => location.assign(result.authorization_url);
      });
  }
  function devices() {
    const sessions = a.sessions || [];
    const revoke = id => {
      list.close();
      promptForm(id === "others" ? "Sign out all other devices?" : "Sign out this device?",
        [info("This browser stays signed in. Removed devices will need to sign in again.")],
        "Confirm sign out", async () => { await post("sessions/revoke",{id}); return refresh; }, true);
    };
    const list = promptForm("Signed-in devices", [
      ...sessions.map(s => row(null, s.label, (s.current ? "This browser · " : "") +
        (s.created_at ? "Signed in " + stamp(s.created_at * 1000) : "Active session"),
      s.current ? null : action("Sign out device", () => revoke(s.id)))),
      sessions.some(s => !s.current) ? action("Sign out all other devices", () => revoke("others")) : null,
    ]);
  }
  function remove() {
    change("Delete your account?", [
      info("This closes your account, removes profile and import data and disconnects your agents. Other participants keep their conversation history. Finish active work first."),
      input("username","Type " + a.username + " to confirm", {maxLength:64}),
    ], "Delete permanently", "delete", () => location.replace("/"), true);
  }
  return [
    group("Account details",
      row("user", "Username", "@" + a.username, a.admin ? "Managed" : action("Change username", username)),
      row("chat", "Email", a.email && a.email_verified !== false ? "Verified · " + a.email
        : a.email_enabled ? "No verified address yet" : "Email verification is unavailable on this server.",
        a.email_enabled ? action(a.email ? "Change email" : "Verify address", () => email()) : null,
        a.email && (a.has_password || (a.google_enabled && a.google_linked)) ? action("Remove", () =>
          change("Remove email?", [info(a.email_signin_enabled === false ? "Email discovery will stop." : "Email sign-in and email discovery will stop.")], "Remove email", "email/remove", refresh, true)) : null),
      row("settings", "Password", a.has_password ? "Set" : "No password set", action(a.has_password ? "Change password" : "Set password", setPassword)),
      row("specialists", "Google sign-in", a.google_linked ? (a.has_password ? "Linked" : "Set a password before unlinking.") :
        (a.google_enabled ? "Sign in without syncing contacts." : "Unavailable on this server."),
      a.google_linked ? (a.has_password ? action("Unlink", google) : null) : a.google_enabled ? action("Link Google",google) : null)),
    group("Security", row("agent", "Signed-in devices", (a.sessions || []).length + (a.sessions?.length === 1 ? " active browser session" : " active browser sessions"), action("Manage devices", devices))),
    group("Account deletion", row("user", "Delete account", a.admin ? "Transfer administration first." : "This action is permanent.",
      a.admin ? null : action("Delete account", remove))),
  ];
}

export function privacy(a, api) {
  const note = status();
  function control(name, label, toggle = false) {
    const field = toggle ? Object.assign(el("input"), {type:"checkbox", checked:!!a[name]}) :
      el("select", "", ...Object.entries(audienceNames).map(([value, text]) =>
        Object.assign(el("option", "", text), {value, selected: value === a[name]})));
    field.name = name;
    field.setAttribute("aria-label", label);
    field.disabled = name === "discoverable" && !a.discovery_email;
    field.onchange = async () => {
      const prop = toggle ? "checked" : "value";
      const next = field[prop];
      field.disabled = true;
      try {
        await api("/account/privacy", "PUT", {[name]:next});
        a[name] = next;
        note.textContent = label + " updated.";
      } catch (error) { field[prop] = a[name]; note.textContent = error.message; }
      finally { field.disabled = false; }
    };
    return field;
  }
  return [
    group("How people find you",
      row("people","Find me by email", a.discovery_email ? "People who already have " + a.discovery_email +
        " in Google Contacts can find you." : "Verify an email to allow discovery.", !a.discovery_email ? link("#settings/account","s20-action","Account") : null,
        control("discoverable","Email discovery",true)),
      row("specialists","Appear in friends’ networks","Let friends introduce you through their lists and mutual connections.",
        control("network_visible","Network visibility",true))),
    group("Who can see your profile",
      row("user","Introduction","Your name and picture still identify your requests.",control("profile_audience","Introduction")),
      row("people","Friends list","Only friends who allow introductions appear.",control("friends_audience","Friends list"))),
    note, link("#settings/profile","text-link","Preview your profile"),
  ];
}
