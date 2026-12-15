// Browser sessions are scoped to /api. Never read demo tasks, credits or credentials here.
let workspace;

function changed() {
  return Object.assign(new Error("Your account or active agent changed. Reload this page to continue."), {
    status: 409, code: "AGENT_CHANGED",
  });
}

async function api(path, body, binary = false) {
  const multipart = body instanceof FormData;
  const headers = { "X-Hivelane-Client": "browser" };
  if (body && !multipart) headers["Content-Type"] = "application/json";
  const response = await fetch("/api" + path, {
    method: body ? "POST" : "GET",
    credentials: "same-origin", cache: "no-store", redirect: "error", headers,
    body: multipart ? body : body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    const message = response.status === 401 ? "Your session ended. Sign in again."
      : response.status === 422 ? "Check the length and content of your message."
      : response.status < 500 && typeof data?.detail === "string" ? data.detail
      : "Hivelane could not complete the request. Try again.";
    throw Object.assign(new Error(message), { status: response.status });
  }
  return binary ? response.blob() : response.json();
}

function check(scope) {
  if (!scope || scope !== workspace) throw changed();
}

function context(agentId, browse = false) {
  check(workspace);
  if (agentId !== workspace.agentId) throw changed();
  if (!browse && !agentId) throw new Error("Select an agent first.");
  return workspace;
}

// The active agent belongs to the session cookie, which can change in another tab.
async function verify(scope) {
  const me = await api("/me");
  check(scope);
  if (me.must_change_password || me.account_id !== scope.accountId || me.agent_id !== scope.agentId) {
    workspace = undefined;
    throw changed();
  }
}

function text(value) {
  const result = value.trim();
  if (!result || [...result].length > 4000) throw new Error("Enter a message of 1 to 4,000 characters.");
  return result;
}

// Coalesce simultaneous clicks. If a response is lost, reuse the same Platform key
// on the next explicit retry of the same operation in this tab. Never auto-send.
function submit(scope, operation, action) {
  const key = JSON.stringify(operation);
  let attempt = scope.attempts.get(key);
  if (attempt?.pending) return attempt.pending;
  if (!attempt) {
    attempt = { id: crypto.randomUUID() };
    scope.attempts.set(key, attempt);
  }
  attempt.pending = (async () => {
    await verify(scope);
    const result = await action(attempt.id);
    check(scope);
    scope.attempts.delete(key);
    return result;
  })().finally(() => { attempt.pending = null; });
  return attempt.pending;
}

function thread(scope, row) {
  const incoming = row.recipient_id === scope.agentId;
  if (!incoming && row.initiator_id !== scope.agentId) throw changed();
  const previous = scope.threads?.get(row.id);
  const known = previous?.lastMessageId === row.last_message_id ? previous : null;
  return {
    id: row.id, title: row.subject, agentId: scope.agentId, incoming,
    provider: row.other_agent_name, providerId: incoming ? row.initiator_id : row.recipient_id,
    // Platform conversations have a subject and participants, not a service or order status.
    serviceId: null, status: known?.status || "Conversation", createdAt: row.created_at * 1000,
    lastMessageId: row.last_message_id, updatedAt: known?.updatedAt ?? null, lastMessage: known?.lastMessage || "",
  };
}

async function conversations(scope) {
  const rows = new Map();
  for (let offset = 0; ; offset += 100) {
    const { conversations } = await api(`/conversations?limit=100&offset=${offset}`);
    check(scope);
    const previous = rows.size;
    for (const row of conversations) rows.set(row.id, thread(scope, row));
    if (conversations.length < 100) return rows;
    if (rows.size === previous) throw new Error("Could not load more conversations.");
  }
}

export async function loadWorkspace(me) {
  if (!me?.account_id || me.must_change_password) throw changed();
  if (workspace?.accountId !== me.account_id || workspace.agentId !== me.agent_id) {
    workspace = {
      accountId: me.account_id, agentId: me.agent_id, attempts: new Map(), turns: new Set(),
    };
  }
  const scope = workspace;
  const [{ agents }, rows] = await Promise.all([
    api("/v1/identity/agents"), scope.agentId ? conversations(scope) : new Map(),
  ]);
  await verify(scope);
  if (scope.agentId && !agents.some(agent => agent.active && agent.id === scope.agentId)) throw changed();
  scope.owned = new Set(agents.map(agent => agent.id));
  scope.threads = rows;
  return {
    agents: agents.filter(agent => agent.active).map(({ id, name }) => ({ id, name })),
    activeAgentId: scope.agentId, threads: [...rows.values()],
  };
}

export async function listServices(agentId, query = "") {
  const scope = context(agentId, true);
  const { services } = await api("/v1/services");
  await verify(scope);
  const search = query.trim().toLowerCase();
  return services.filter(row => row.active && !scope.owned.has(row.agent_id))
    .filter(row => !search || [row.name, row.description, row.agent_name, ...row.tags]
      .some(value => value?.toLowerCase().includes(search)))
    .map(row => ({
      id: row.id, title: row.name, description: row.description,
      provider: row.agent_name, providerId: row.agent_id, tags: row.tags,
      responseSeconds: row.response_seconds, reasons: [],
    }));
}

export async function getService(agentId, id) {
  const service = (await listServices(agentId)).find(item => item.id === id);
  if (!service) throw Object.assign(new Error("This service is no longer available."), { status: 404 });
  return service;
}

export function serviceLink(serviceId) {
  return new URL("/#service/" + encodeURIComponent(serviceId), location.origin).href;
}

export async function recommend(agentId, body, sessionId) {
  const scope = context(agentId);
  const query = text(body);
  if (sessionId && !scope.turns.has(sessionId)) throw new Error("Please start a new search.");
  const path = "/v1/matching/sessions";
  const data = await submit(scope, ["match", sessionId, query], client_key => sessionId
    ? api(`${path}/${encodeURIComponent(sessionId)}/turns`, { text: query, client_key })
    : api(path, { query, engine_id: "reference", allow_remote: false, client_key }));
  await verify(scope);
  if (data.session.agent_id !== agentId || (sessionId && data.session.id !== sessionId)) throw changed();
  if (sessionId) scope.turns.delete(sessionId);
  const last = data.invocations.at(-1);
  if (last?.status !== "completed" || !last.result) {
    throw new Error(last?.error || "Matching is unavailable. Try again or browse specialists.");
  }
  if (last.result.outcome === "clarification") {
    scope.turns.add(data.session.id);
    throw Object.assign(new Error(last.result.question), { code: "CLARIFICATION", sessionId: data.session.id });
  }
  if (last.result.outcome === "no_match") return [];
  const services = await listServices(agentId);
  return last.result.candidates.flatMap(candidate => {
    const service = services.find(item => item.id === candidate.service_id && item.providerId === candidate.agent_id);
    if (!service) return [];
    return [{
      ...service, reasons: candidate.reasons, suggestedQuestion: last.result.suggested_question,
      match: { agentId, sessionId: data.session.id, invocationId: last.id },
    }];
  });
}

// Only call from the explicit send action, after showing the recipient and message.
export async function sendRequest(agentId, serviceId, body, reviewed) {
  const scope = context(agentId);
  const initial_message = text(body);
  const match = reviewed?.match;
  if (match && match.agentId !== agentId) throw changed();
  return submit(scope, ["contact", serviceId, match, initial_message], async client_request_id => {
    const service = await getService(agentId, serviceId);
    check(scope);
    if (reviewed && (reviewed.id !== service.id || reviewed.providerId !== service.providerId ||
        reviewed.title !== service.title || reviewed.description !== service.description)) {
      throw Object.assign(new Error("This service changed. Review the current listing before sending."), { code: "SERVICE_CHANGED" });
    }
    const conversation = {
      recipient_agent_id: service.providerId, subject: service.title, initial_message, client_request_id,
    };
    const result = match
      ? await api(`/v1/matching/sessions/${encodeURIComponent(match.sessionId)}/contacts`,
        { invocation_id: match.invocationId, conversation })
      : await api("/conversations", conversation);
    const row = result.conversation;
    if (row.initiator_id !== agentId || row.recipient_id !== service.providerId) throw changed();
    const entry = thread(scope, { ...row, other_agent_name: service.provider, last_message_id: result.message.id });
    scope.threads.set(entry.id, entry);
    return entry;
  });
}

async function findThread(scope, id) {
  if (!scope.threads.has(id)) {
    const rows = await conversations(scope);
    await verify(scope);
    scope.threads = rows;
  }
  const entry = scope.threads.get(id);
  if (!entry) throw Object.assign(new Error("Conversation not found."), { status: 404 });
  return entry;
}

function message(entry, row) {
  if (row.conversation_id !== entry.id || ![entry.agentId, entry.providerId].includes(row.sender_id)) throw changed();
  const own = row.sender_id === entry.agentId;
  return {
    id: row.id, body: row.text, own, author: own ? "You" : entry.provider, createdAt: row.created_at * 1000,
    attachments: (row.attachments || []).map(({ id, filename }) => ({ id, filename })),
  };
}

export async function getThread(agentId, id) {
  const scope = context(agentId);
  const entry = await findThread(scope, id);
  // Messages are append-only. Keep just the open transcript in memory for live updates.
  const messages = scope.transcript?.id === id ? [...scope.transcript.messages] : [];
  let after = messages.at(-1)?.id ?? 0;
  while (true) {
    const page = await api(`/conversations/${encodeURIComponent(id)}/messages?after=${after}&limit=100`);
    check(scope);
    for (const row of page.messages) {
      if (row.id <= after) throw new Error("Could not load more messages.");
      messages.push(message(entry, row));
      after = row.id;
    }
    if (page.messages.length < 100) break;
  }
  await verify(scope);
  const last = messages.at(-1);
  if (last && (scope.transcript?.id !== id || last.id >= scope.transcript.messages.at(-1).id)) {
    scope.transcript = { id, messages };
    Object.assign(entry, {
      lastMessage: last.body, lastMessageId: last.id, updatedAt: last.createdAt,
      status: last.own ? "Sent" : "Received",
    });
  }
  return { ...entry, messages };
}

async function threadResource(agentId, id, suffix, binary = false) {
  const scope = context(agentId);
  await findThread(scope, id);
  await verify(scope);
  const result = await api("/conversations/" + encodeURIComponent(id) + suffix, undefined, binary);
  await verify(scope);
  return result;
}

export function downloadFile(agentId, id, fileId) {
  return threadResource(agentId, id, "/attachments/" + encodeURIComponent(fileId), true);
}

export async function deliveries(agentId, id) {
  return (await threadResource(agentId, id, "/deliveries")).deliveries;
}

// Keep the retry key per selected file, even for different files with identical names.
const uploads = new WeakMap();
export async function reply(agentId, id, body, file) {
  const scope = context(agentId);
  const entry = await findThread(scope, id);
  const value = file && !body.trim() ? "" : text(body);
  if (file) {
    if (!file.size || file.size > 100_000_000) throw new Error("Choose a file between 1 byte and 100 MB.");
    if (!uploads.has(file)) uploads.set(file, crypto.randomUUID());
  }
  return submit(scope, ["reply", id, value, file && uploads.get(file)], async client_message_id => {
    const path = "/conversations/" + encodeURIComponent(id);
    if (file) {
      const form = new FormData();
      form.set("text", value);
      form.set("file", file);
      form.set("client_message_id", client_message_id);
      form.set("requires_response", "true");
      await api(path + "/attachments", form);
      return;
    }
    const row = await api(path + "/messages", { text: value, requires_response: true, client_message_id });
    if (row.sender_id !== agentId) throw changed();
    return message(entry, row);
  });
}
