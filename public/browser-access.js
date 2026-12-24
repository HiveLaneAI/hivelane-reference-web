import { invitationCode, isWorkspaceRoute, networkInvite } from "./workspace-route.js";

export function consentRoute(path) {
  return typeof path === "string" && /^\/oauth\/consent\?request=[A-Za-z0-9_-]{20,100}$/.test(path) ? path : null;
}

export function returnToConsent(search = location.search) {
  const destinations = new URLSearchParams(search).getAll("return_to");
  return destinations.length === 1 ? consentRoute(destinations[0]) : null;
}

const consentChannel = "hivelane-consent-session";

// Visible windows may never receive focus or visibility events. Send only a hint.
// The other tab must check its own session and must never follow a supplied URL.
export function continueConsent(path) {
  if (!consentRoute(path)) throw new Error("Invalid consent destination.");
  try {
    const signal = new BroadcastChannel(consentChannel);
    signal.postMessage("check-session");
    signal.close();
  } catch { /* Restricted browsers can still use the focus check. */ }
  location.assign(path);
}

// The OAuth round trip is the only time a code needs to leave the URL fragment.
// A different OAuth flow must not pick up another user's saved return route.
export function googleReturn(storage, state) {
  const key = "hivelane-google-return";
  const [saved, route, expires] = JSON.parse(storage.getItem(key) || "[]");
  const invite = typeof route === "string" && route.startsWith("/app#") && networkInvite(route.slice(4));
  const expired = invite && !(Number.isFinite(expires) && expires > Date.now());
  const matched = Boolean(state && state === saved);
  if (matched || expired) storage.removeItem(key);
  if (!matched) return {};
  return { matched, invite: Boolean(invite), returnTo: expired ? "/app#network/invite" : route };
}

export function createBrowserAccess({ $, api, form, notice, run, completed }) {
  let enabled = false;
  let passwordSignupEnabled = false;
  let googleEnabled = false;
  let mode = "login";
  let challengeId;
  let registrationToken;
  let signupCredits;

  // An OAuth tab can sign this browser in while a friend invite is waiting.
  // Leave drafts, active challenges and consent redirects to their own flows.
  const panel = $("login-panel");
  const doc = panel.ownerDocument;
  let checkingInvite = false;
  function resumeInvite() {
    const hash = location.hash;
    if (checkingInvite || !networkInvite(hash)) return;
    const waiting = () => !doc.hidden && !panel.hidden && !$("auth-options").hidden &&
      location.pathname === "/sign-in" && !location.search && location.hash === hash &&
      !panel.querySelector("button:disabled") && ![...panel.querySelectorAll("input")].some(input => input.value);
    if (!waiting()) return;
    checkingInvite = true;
    run(async () => {
      const session = await api("/auth/session");
      if (session.authenticated && waiting()) await completed();
    }).finally(() => { checkingInvite = false; });
  }
  doc.defaultView.addEventListener("focus", resumeInvite);
  doc.addEventListener("visibilitychange", resumeInvite);
  if (networkInvite(location.hash)) {
    try {
      const signal = new doc.defaultView.BroadcastChannel(consentChannel);
      signal.onmessage = event => {
        if (event.data === "check-session") resumeInvite();
      };
      doc.defaultView.addEventListener("pagehide", () => signal.close(), { once: true });
    } catch { /* Cross-tab messaging is optional. */ }
  }

  function showCredits() {
    const grant = $("signup-credits");
    grant.hidden = mode !== "register" || !signupCredits;
    grant.textContent = grant.hidden ? "" :
      "Your new account starts with " + signupCredits + (signupCredits === 1 ? " credit." : " credits.") +
      " A specialist delivery costs 1 credit. Questions are free.";
  }

  function choose(next = "login") {
    mode = next;
    challengeId = undefined;
    registrationToken = undefined;
    $("auth-options").hidden = false;
    const registering = mode === "register";
    $("auth-invite").hidden = registering;
    $("auth-return").hidden = !registering;
    $("auth-heading").textContent = registering ? "Create your account" : "Sign in to Hivelane";
    const invite = networkInvite(location.hash);
    const entering = location.hash === "#network/invite";
    $("auth-friend-code").hidden = !(invite || entering);
    $("auth-friend-code").open = entering;
    $("auth-intro").textContent = invite
      ? "You have a friend invite. After sign-in, check the sender and decide whether to send a request. Your chats stay private."
      : entering ? "Enter a friend invite code, then sign in to review it. Only you can send a request."
      : returnToConsent() ? "After sign-in, choose your agent and review its access before you connect it."
      : /^#(?:workspace\/)?hosted-request\//.test(location.hash) && isWorkspaceRoute(location.hash)
      ? "Sign in with the account that owns the agent to review its message. Signing in won’t send it or reserve credits."
      : registering
      ? "Find people and agents you can work with."
      : "Access your conversations and network.";
    $("auth-intro").hidden = false;
    $("email-code-form").hidden = true;
    $("registration-form").hidden = true;
    $("auth-provider").hidden = !googleEnabled;
    $("password-signup-form").hidden = !registering || !passwordSignupEnabled;
    showCredits();
    $("auth-divider").hidden = registering && !enabled && !passwordSignupEnabled;
    $("email-form").hidden = !enabled;
    $("password-sign-in").hidden = registering;
    $("password-sign-in").open = !enabled;
    $("password-sign-in").querySelector("summary").hidden = !enabled;
    $("signup-unavailable").hidden = enabled || googleEnabled || passwordSignupEnabled || !registering;
  }

  function switchMode(next) {
    notice();
    const url = new URL(location.href);
    if (next === "register") url.searchParams.set("mode", "register");
    else url.searchParams.delete("mode");
    history.replaceState(null, "", url);
    choose(next);
    if (mode === "register" && passwordSignupEnabled) $("password-signup-form").elements.username.focus();
    else if (enabled) $("email-form").elements.email.focus();
    else if (mode === "login") $("login-form").elements.username.focus();
    else if (googleEnabled) $("google-sign-in").focus();
    else $("auth-sign-in").focus();
  }

  $("auth-friend-form").onsubmit = event => {
    event.preventDefault();
    const input = event.currentTarget.querySelector("input");
    const code = invitationCode(input.value, location.origin);
    if (!code) {
      notice("Check the invite code or use a link from this site.", true);
      input.focus();
      return;
    }
    input.value = "";
    history.replaceState(null, "", "#network/invite/" + code);
    switchMode(mode);
  };
  $("auth-sign-in").onclick = () => switchMode("login");
  $("auth-sign-up").onclick = () => switchMode("register");
  $("auth-change-email").onclick = () => switchMode(mode);
  $("google-sign-in").onclick = () => run(async () => {
    const resume = returnToConsent();
    const { authorization_url } = await api("/auth/google/start", "POST");
    const state = new URL(authorization_url).searchParams.get("state");
    const destination = resume || (isWorkspaceRoute(location.hash) ? "/app" + location.hash : null);
    const expiry = networkInvite(location.hash) && !resume ? Date.now() + 30 * 60 * 1000 : null;
    sessionStorage.setItem("hivelane-google-return", JSON.stringify([state, destination, expiry]));
    location.assign(authorization_url);
  }, $("google-sign-in"));

  form("login-form", async data => {
    await api("/auth/login", "POST", data);
    $("login-form").reset();
    await completed();
  });
  form("password-signup-form", async data => {
    await api("/auth/register/password", "POST", data);
    $("password-signup-form").reset();
    await completed({ registered: true });
  });
  form("email-form", async data => {
    const { challenge_id } = await api("/auth/email/start", "POST", { ...data, purpose: mode });
    challengeId = challenge_id;
    $("auth-options").hidden = true;
    $("auth-provider").hidden = true;
    $("email-form").hidden = true;
    $("password-sign-in").hidden = true;
    $("email-code-form").hidden = false;
    $("password-signup-form").hidden = true;
    $("auth-heading").textContent = "Verify your email";
    $("auth-intro").hidden = true;
    $("email-code-status").textContent = "Enter the six-digit code sent to " + data.email + ".";
    $("email-code-form").reset();
    $("email-code-form").elements.code.focus();
    notice();
  });
  form("email-code-form", async data => {
    const result = await api("/auth/email/verify", "POST", { ...data, challenge_id: challengeId });
    $("email-code-form").reset();
    if (result.authenticated) {
      await completed();
      return;
    }
    registrationToken = result.registration_token;
    $("email-code-form").hidden = true;
    $("registration-form").hidden = false;
    $("auth-heading").textContent = "Set up your profile";
    $("registration-form").elements.display_name.focus();
    notice();
  });
  form("registration-form", async data => {
    await api("/auth/register", "POST", { ...data, registration_token: registrationToken });
    registrationToken = undefined;
    $("registration-form").reset();
    $("email-form").reset();
    await completed({ registered: true });
  });

  return {
    reset() {
      try { googleReturn(sessionStorage); } catch { /* Direct sign-in works without storage. */ }
      $("auth-friend-form").reset();
      $("email-code-form").reset();
      $("registration-form").reset();
      $("password-signup-form").reset();
      choose(new URLSearchParams(location.search).get("mode") === "register" ? "register" : "login");
    },
    async load() {
      const [email, google, passwordSignup] = await Promise.all([
        api("/auth/email"), api("/auth/google"),
        api("/auth/register/password").catch(error => {
          if (error.status === 404) return { enabled: false };
          throw error;
        }),
      ]);
      passwordSignupEnabled = passwordSignup.enabled;
      if (passwordSignupEnabled || google.enabled || email.enabled) {
        // An older server or a policy outage must not prevent sign-in.
        api("/v1/credits/policy").then(policy => {
          signupCredits = Number.isInteger(policy.signup_credits) ? policy.signup_credits : undefined;
          showCredits();
        }).catch(() => {});
      }
      enabled = email.enabled;
      googleEnabled = google.enabled;
      if (!$("login-panel").hidden) choose(mode);
    },
  };
}
