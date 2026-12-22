import { isWorkspaceRoute } from "./workspace-route.js";
import { consentRoute, googleReturn } from "./browser-access.js";

const params = new URLSearchParams(location.search);
const status = document.getElementById("google-callback-status");
history.replaceState(null, "", location.pathname);

async function complete() {
  const state = params.get("state"), code = params.get("code");
  const signin = state?.startsWith("sso_");
  const link = document.getElementById("google-callback-return");
  const { matched, invite, returnTo } = googleReturn(sessionStorage, state);
  const consent = matched && consentRoute(returnTo);
  const contactsSetup = state && state === sessionStorage.getItem("hivelane-google-contacts-state");
  if (contactsSetup) sessionStorage.removeItem("hivelane-google-contacts-state");
  if (signin) {
    document.querySelector("h1").textContent = "Google sign-in";
    status.textContent = "Finishing Google sign-in…";
    link.href = invite ? "/sign-in" + returnTo.slice(4)
      : consent ? "/sign-in?return_to=" + encodeURIComponent(consent)
      : matched ? "/sign-in" : "/app#settings/account";
    link.textContent = "Return to Hivelane";
  } else if (contactsSetup) {
    link.href = "/app#settings/sources";
    link.textContent = "Return to data sources";
  }
  if (params.has("error") || !state || !code) {
    status.textContent = signin ? "Google sign-in was canceled." : "The Google import was canceled.";
    return;
  }
  try {
    const result = await fetch(signin ? "/api/auth/google/complete" : "/api/account/google/complete", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Hivelane-Client": "browser" },
      credentials: "same-origin",
      body: JSON.stringify({ state, code }),
    });
    if (result.ok) {
      if (signin) {
        const { linked, registered } = await result.json();
        const resume = consent || (matched && typeof returnTo === "string" &&
          returnTo.startsWith("/app#") && isWorkspaceRoute(returnTo.slice(4)));
        const landing = registered ? "/app#agents" : "/app#chat";
        location.replace(linked ? "/app#settings/account" : resume ? returnTo : landing);
      } else location.replace(contactsSetup ? "/app#settings/sources/google" : "/app#settings/imports");
    } else if (!signin && result.status === 401) {
      status.textContent = "Sign in to Hivelane, then start the Google import again.";
    } else {
      const { detail } = await result.json();
      if (typeof detail !== "string") throw new Error();
      status.textContent = detail;
      if (signin && matched && !invite && !consent && result.status === 409) {
        link.href = "/sign-in#settings/account";
        link.textContent = "Sign in to your existing account";
      }
    }
  } catch {
    status.textContent = "Google could not complete this request. Return to Hivelane and try again.";
  }
}
complete();
