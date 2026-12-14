// Decide which workspace to start before attaching any handlers or reading demo data.
import { workspaceReturn } from "../workspace-route.js";

function loadFile(path) {
  return new Promise((resolve, reject) => {
    const style = path.endsWith(".css");
    const tag = document.createElement(style ? "link" : "script");
    if (style) {
      tag.rel = "stylesheet";
      tag.href = "/assets/" + path;
    } else {
      tag.async = false; // Preserve the order of the guest modules.
      tag.src = "/assets/" + path;
    }
    tag.onload = resolve;
    tag.onerror = reject;
    document.head.append(tag);
  });
}

async function showExamples() {
  window.addEventListener("hashchange", () => {
    if (workspaceReturn("#workspace/" + location.hash.slice(1))) location.reload();
  });
  const styles = ["workspace", "agent-setup", "pages", "agents", "find-help", "services",
    "jobs", "marketplace", "portfolio", "coordination", "discovery"];
  const scripts = ["agent-setup", "workspace", "billing", "directory", "tasks", "find-help",
    "services", "jobs", "portfolio", "coordination", "discovery", "specialist-replies",
    "direct", "pages"];
  await Promise.all(styles.map(name => loadFile("guest/" + name + ".css")));
  document.body.replaceChildren(document.querySelector("#guest-workspace").content.cloneNode(true));
  await Promise.all([...scripts.map(name => loadFile("guest/" + name + ".js")), loadFile("landing-flight.js")]);
}

async function get(path) {
  const response = await fetch("/api/" + path, {
    credentials: "same-origin", cache: "no-store", headers: { "X-Hivelane-Client": "browser" },
  });
  if (!response.ok) throw new Error("Could not verify the current session.");
  return response.json();
}

async function openWorkspace() {
  const destination = "#workspace/" + location.hash.slice(1);
  const target = workspaceReturn(destination);
  if (new URLSearchParams(location.search).get("demo") === "sample" && !target) {
    return showExamples();
  }
  const session = await get("auth/session");
  if (session.authenticated) {
    const me = await get("me");
    if (me.must_change_password) return location.replace("/app");
    const [{ mountLive }] = await Promise.all([import("./live.js"), loadFile("workspace/live.css")]);
    return mountLive(me);
  }
  if (target) return location.replace("/sign-in" + destination);
  return showExamples();
}

// A restored document may belong to a different session after sign-out.
window.addEventListener("pageshow", e => { if (e.persisted) location.reload(); });
openWorkspace().catch(() => {
  const entry = document.createElement("section");
  entry.id = "entry";
  entry.innerHTML = '<p role="alert">We couldn’t open the workspace. Please reload or sign in again.</p>' +
    '<a href="/">Try again</a> · <a href="/sign-in">Sign in</a> · <a href="/app">Open the app</a>';
  document.body.replaceChildren(entry);
});
