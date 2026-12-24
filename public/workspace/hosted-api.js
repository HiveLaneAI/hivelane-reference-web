import { api } from "./directory-api.js";

// Hosted work belongs to a member. No external agent identity or browser balance.
export function hostedSession(account) {
  if (!account) throw new Error("Sign in to access your hosted skills.");
  const attempts = new Map();

  async function request(path, method, data) {
    return api("/v1/hosted" + path, data, false, undefined, { method, account });
  }

  function checked(data) {
    if (data?.account_id !== account) {
      throw Object.assign(new Error("Your session changed. Reload to continue."), { code: "AGENT_CHANGED" });
    }
    return data;
  }

  const workspace = () => request("/workspace").then(checked);
  const task = id => request("/tasks/" + encodeURIComponent(id)).then(checked);
  let legacy = false;

  async function legacySnapshot(id) {
    // Older versions lack an atomic task read. Only use a detail bracketed by
    // the same account revision. Bound the retry if another tab keeps writing.
    let before = await workspace();
    for (let attempt = 0; attempt < 2; attempt++) {
      const row = await task(id);
      const after = await workspace();
      if (before.revision === after.revision) {
        legacy = true;
        return { ...after, task: row };
      }
      before = after;
    }
    throw new Error("This task changed while loading. Refresh to see the latest details.");
  }

  async function snapshot(id) {
    let data;
    if (!legacy) {
      try { data = checked(await request("/tasks/" + encodeURIComponent(id) + "/snapshot")); }
      catch (error) { if (error.status !== 404) throw error; }
    }
    if (!data) data = await legacySnapshot(id);
    if (checked(data.task).id !== id || !Number.isSafeInteger(data.revision) || data.revision < 0 ||
        typeof data.enabled !== "boolean" || !Number.isFinite(data.wallet?.available)) {
      throw new Error("Could not verify this task. Reopen it from My tasks.");
    }
    return data;
  }

  // Keep a key across an ambiguous network failure. Nothing is re-sent without
  // a click, even if an update arrives or the browser reconnects.
  function submit(id, data) {
    const key = JSON.stringify([id, data]);
    const attempt = attempts.get(key) || { client_key: crypto.randomUUID() };
    if (attempt.pending) return attempt.pending;
    attempts.set(key, attempt);
    const route = id ? "/tasks/" + encodeURIComponent(id) : "/tasks";
    attempt.pending = request(route, "POST", { ...data, client_key: attempt.client_key })
      .then(checked).then(result => { attempts.delete(key); return result; })
      .finally(() => { attempt.pending = null; });
    return attempt.pending;
  }

  return {
    workspace, task, snapshot,
    // The immutable draft ID identifies the decision across retries and tabs.
    async approval(id, action, budget) {
      const decision = action === "approve" && budget ? { action, budget } : { action };
      const result = checked(await request("/requests/" + encodeURIComponent(id),
        action ? "POST" : "GET", action && decision));
      if (result.request_id !== id) throw new Error("This request doesn’t match the link. Reopen the link from your agent.");
      return result;
    },
    async budget(id, data) {
      const result = checked(await request("/tasks/" + encodeURIComponent(id) + "/budget", "PUT", data));
      if (result.id !== id) throw new Error("Review this task again before changing its budget.");
      return result;
    },
    submit,
    upload(file) {
      const body = new FormData();
      body.append("file", file);
      return request("/skills", "POST", body);
    },
    update: (id, fields) => request("/skills/" + encodeURIComponent(id), "PUT", fields),
    remove: id => request("/skills/" + encodeURIComponent(id), "DELETE"),
  };
}
