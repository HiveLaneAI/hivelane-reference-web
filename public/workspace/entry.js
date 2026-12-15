// Decide which workspace to start before attaching any handlers or reading demo data.
import { isWorkspaceRoute, workspaceReturn } from "../workspace-route.js";

const assetRoot = new URL("../", import.meta.url);

function loadFile(path) {
  return new Promise((resolve, reject) => {
    const style = path.endsWith(".css");
    const tag = document.createElement(style ? "link" : "script");
    if (style) {
      tag.rel = "stylesheet";
      tag.href = new URL(path, assetRoot).href;
    } else {
      tag.src = new URL(path, assetRoot).href;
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
  // Fetch in parallel, then execute in order. A failed dependency must stop
  // the remaining scripts from binding to a partially initialized page.
  const paths = [...scripts.map(name => "guest/" + name + ".js"), "landing-flight.js"];
  for (const path of paths) {
    const link = document.createElement("link");
    link.rel = "preload";
    link.setAttribute("as", "script");
    link.href = new URL(path, assetRoot).href;
    document.head.append(link);
  }
  await Promise.all(styles.map(name => loadFile("guest/" + name + ".css")));
  // Guest scripts query the live document during startup. Keep the loading
  // screen in place until the last handler is installed, including on slow links.
  const pending = document.createElement("div");
  pending.hidden = true;
  pending.setAttribute("inert", "");
  pending.append(document.querySelector("#guest-workspace").content.cloneNode(true));
  document.body.append(pending);
  for (const path of paths) await loadFile(path);
  document.body.replaceChildren(...pending.childNodes);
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
    const route = isWorkspaceRoute(location.hash) ? location.hash : "#chat";
    return location.replace("/app" + route);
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
