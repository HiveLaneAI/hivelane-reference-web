export async function api(path, body, binary = false, actor, { method, account } = {}) {
  const multipart = body instanceof FormData;
  const headers = { "X-Hivelane-Client": "browser" };
  if (account) headers["X-Hivelane-Account"] = account;
  if (actor) headers["X-Hivelane-Actor"] = actor;
  if (body && !multipart) headers["Content-Type"] = "application/json";
  const response = await fetch("/api" + path, {
    method: method || (body ? "POST" : "GET"),
    credentials: "same-origin", cache: "no-store", redirect: "error", headers,
    body: multipart ? body : body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    const message = response.status === 401 ? "Your session ended. Sign in again."
      : response.status === 422 && !account ? "Check the length and content of your message."
      : response.status === 422 && typeof data?.detail !== "string" ? "Check the required fields and try again."
      : response.status < 500 && typeof data?.detail === "string" ? data.detail
      : "Hivelane could not complete the request. Try again.";
    const code = account && response.status === 409 && data?.detail === "Account changed. Reload before continuing."
      ? "AGENT_CHANGED" : data?.code;
    throw Object.assign(new Error(message), { status: response.status, code });
  }
  if (response.status === 204) return null;
  return binary ? response.blob() : response.json();
}

export function serviceLink(serviceId) {
  return new URL("/#service/" + encodeURIComponent(serviceId), location.origin).href;
}

export function credits(amount) {
  return amount + (amount === 1 ? " credit" : " credits");
}

export async function hostedServices(account) {
  let data;
  try {
    data = account ? await api("/v1/hosted/search", undefined, false, undefined, { account })
      : await api("/v1/hosted/directory");
  }
  catch (error) {
    if (error.status === 404) return []; // Platform versions without hosting
    throw error;
  }
  return data.services.map(row => ({
    id: "hosted-" + row.id, title: row.title, description: row.offer,
    provider: row.author, providerId: row.author, specialist: row.specialist,
    tags: ["Hosted skill", credits(row.price) + (row.runtime ? " per delivery" : "")], hosted: row,
  }));
}

export async function publicServices() {
  const [{ services }, hosted] = await Promise.all([api("/v1/directory/services"), hostedServices()]);
  return [...serviceCards(services), ...hosted];
}

export function serviceCards(services) {
  return services.filter(row => row.active !== 0 && row.active !== false).map(row => ({
    id: row.id, title: row.name, description: row.description,
    provider: row.agent_name, providerId: row.agent_id, tags: row.tags,
    responseSeconds: row.response_seconds, reasons: [], specialist: row.specialist,
  }));
}

export function matches(service, query) {
  const term = query.trim().toLowerCase();
  return !term || [service.title, service.description, service.provider, ...service.tags,
    service.specialist?.description, service.specialist?.model, service.specialist?.harness]
    .some(value => value?.toLowerCase().includes(term));
}
