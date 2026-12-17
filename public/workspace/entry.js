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

async function loadDemo() {
  const styles = ["agent-setup", "pages", "agents", "find-help", "services",
    "jobs", "marketplace", "portfolio", "coordination", "discovery"];
  const scripts = ["agent-setup", "workspace", "billing", "directory", "tasks", "find-help",
    "services", "jobs", "portfolio", "coordination", "discovery", "specialist-replies",
    "direct", "pages"];
  // Fetch in parallel, then execute in order. A failed dependency must stop
  // the remaining scripts from binding to a partially initialized page.
  const paths = scripts.map(name => "guest/" + name + ".js");
  for (const path of paths) {
    const link = document.createElement("link");
    link.rel = "preload";
    link.setAttribute("as", "script");
    link.href = new URL(path, assetRoot).href;
    document.head.append(link);
  }
  await Promise.all(styles.map(name => loadFile("guest/" + name + ".css")));
  for (const path of paths) await loadFile(path);
}

const get = selector => document.querySelector(selector);
const chat = get("#chat");
const directory = get("#directory");
const message = get("#message");
const composer = get("#composer");
const events = new window.AbortController();
const options = { signal: events.signal };
let directoryFiles, loadingDemo, search, generation = 0;

function failed() {
  get("#notice").replaceChildren("Couldn’t open this view. ",
    Object.assign(document.createElement("a"), { href: location.href, textContent: "Reload", onclick: () => location.reload() }));
}

// Animation never blocks navigation or typing. Load it just before it enters the scroll area.
function watchFlight() {
  const load = () => loadFile("landing-flight.js").catch(() => {});
  if (!window.IntersectionObserver) return load();
  const observer = new window.IntersectionObserver(entries => {
    if (!entries.some(entry => entry.isIntersecting)) return;
    observer.disconnect();
    load();
  }, { root: chat, rootMargin: "120px" });
  observer.observe(get(".flight canvas"));
}

async function session() {
  const result = await fetch("/api/auth/session", {
    credentials: "same-origin", cache: "no-store", headers: { "X-Hivelane-Client": "browser" },
  });
  if (!result.ok) throw new Error("Session unavailable");
  const { authenticated } = await result.json();
  if (authenticated === false) return true;
  if (authenticated !== true) throw new Error("Invalid session");
  const route = isWorkspaceRoute(location.hash) ? location.hash : "#chat";
  if ((route === "#chat" || route === "#specialists") && message.value) {
    try {
      window.sessionStorage.setItem("hivelane-opening-query", JSON.stringify({
        route, text: message.value, expires: Date.now() + 60_000,
      }));
    } catch { /* Continue to the signed-in workspace when storage is blocked. */ }
  }
  location.replace("/app" + route);
  return false;
}

function showPanel(open) {
  chat.hidden = open;
  directory.hidden = !open;
  directory.replaceChildren();
  for (const selector of ["#how", "#private"]) get(selector).hidden = open;
  const item = get('#rail [data-action="specialists"]');
  if (open) item.setAttribute("aria-current", "page");
  else item.removeAttribute("aria-current");
}

async function browse(hash) {
  const turn = ++generation;
  showPanel(true);
  const panel = document.createElement("div");
  panel.setAttribute("role", "status");
  panel.textContent = "Loading specialists…";
  directory.append(panel);
  try {
    directoryFiles ??= Promise.all([import("./public-directory.js"), loadFile("workspace/directory.css")]);
    const [[{ showPublicDirectory }], services] = await Promise.all([
      directoryFiles, import("./directory-api.js").then(module => module.publicServices()),
    ]);
    if (turn !== generation) return;
    showPublicDirectory(panel, hash, services, search);
    panel.removeAttribute("role");
    search = undefined;
    directory.scrollTop = 0;
    panel.querySelector("h1")?.setAttribute("tabindex", "-1");
    panel.querySelector("h1")?.focus({ preventScroll: true });
  } catch {
    if (turn !== generation) return;
    panel.setAttribute("role", "status");
    panel.textContent = "Specialists are unavailable. ";
    panel.append(Object.assign(document.createElement("button"), { textContent: "Try again", onclick: () => browse(hash) }));
    directoryFiles = null;
  }
}

// Only an explicit demo action loads the simulated workspace. Replay that action
// once its real handlers are installed, without submitting a native HTML form.
async function startDemo(action) {
  if (loadingDemo) return;
  loadingDemo = true;
  const hash = location.hash;
  try {
    if (!await guest) { loadingDemo = false; return; }
    if (hash !== location.hash) { loadingDemo = false; return route(); }
    generation++;
    get("#notice").textContent = "Opening demo…";
    document.body.inert = true;
    // No live service data or request draft is passed to the demo.
    showPanel(false);
    await loadDemo();
    events.abort();
    document.body.inert = false;
    get("#notice").textContent = "";
    if (location.hash === hash) action?.();
  } catch {
    document.body.inert = false;
    // A failed dependency may leave partial handlers. Expose only recovery links.
    const fallback = get("#notice");
    document.body.replaceChildren(fallback);
    failed();
    fallback.append(" · ", Object.assign(document.createElement("a"), { href: "/sign-in", textContent: "Sign in" }));
  }
}

function route() {
  if (loadingDemo) return;
  const hash = /^#specialists(?:[?]|\/$)/.test(location.hash) ? "#specialists" : location.hash;
  if (!hash && ["auto", "review", "manual", "scope", "portfolio"].includes(new URLSearchParams(location.search).get("demo"))) {
    return startDemo();
  }
  const target = workspaceReturn("#workspace/" + hash.slice(1));
  if (hash === "#specialists" || target?.startsWith("/#service/")) return browse(hash);
  if (/^#service\/[^/]+$/.test(hash)) {
    showPanel(true);
    directory.textContent = "Invalid service link.";
    return;
  }
  if (target) return location.replace("/sign-in#workspace/" + hash.slice(1));
  if (isWorkspaceRoute(hash) && /^(#agents|#settings|#network|#account|#board|#tasks)(?:\/|$)/.test(hash))
    return location.replace("/sign-in" + hash);
  if (hash && !["#chat", "#main"].includes(hash)) return startDemo();
  generation++;
  showPanel(false);
  if (hash === "#chat") {
    chat.scrollTop = 0;
    message.focus({ preventScroll: true });
  }
}

const guest = session().catch(() => { failed(); return null; });
watchFlight();
message.addEventListener("input", () => { get("#send").disabled = !message.value.trim(); }, options);
message.addEventListener("keydown", event => {
  if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    composer.requestSubmit();
  }
}, options);
composer.addEventListener("submit", event => {
  event.preventDefault();
  search = message.value.trim();
  if (search) location.hash = "#specialists";
}, options);
document.addEventListener("click", event => {
  const button = event.target.closest("button[data-action],button[data-idea]");
  if (!button || loadingDemo) return;
  const action = button.dataset.action;
  if (action === "menu") return window.showMenu(!document.body.classList.contains("menu"));
  window.showMenu(false);
  if (action === "specialists") { location.hash = "#specialists"; return; }
  const privatePage = { tasks:"tasks", agent:"agents", network:"network/friends", board:"board" }[action];
  if (privatePage) return location.assign("/sign-in#" + privatePage);
  if (action === "account" && !directory.hidden) return location.assign("/sign-in#workspace");
  if (action === "new") {
    message.value = "";
    get("#send").disabled = true;
    location.hash = "#chat";
    message.focus();
    return;
  }
  startDemo(() => button.click());
}, options);
window.addEventListener("pageshow", e => { if (e.persisted) location.reload(); });
guest.then(isGuest => {
  if (isGuest === false) return;
  // A failed session check must not expose stored demo data or block public reads.
  window.addEventListener("hashchange", route, options);
  if (isGuest) window.showGuestSummary();
  route();
});
