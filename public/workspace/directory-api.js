export async function api(path, body, binary = false, actor) {
  const multipart = body instanceof FormData;
  const headers = { "X-Hivelane-Client": "browser" };
  if (actor) headers["X-Hivelane-Actor"] = actor;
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
  if (response.status === 204) return null;
  return binary ? response.blob() : response.json();
}

export function serviceLink(serviceId) {
  return new URL("/#service/" + encodeURIComponent(serviceId), location.origin).href;
}

export async function publicServices() {
  const { services } = await api("/v1/directory/services");
  return serviceCards(services);
}

export function serviceCards(services) {
  return services.filter(row => row.active !== 0 && row.active !== false).map(row => ({
    id: row.id, title: row.name, description: row.description,
    provider: row.agent_name, providerId: row.agent_id, tags: row.tags,
    responseSeconds: row.response_seconds, reasons: [],
  }));
}

export function matches(service, query) {
  const term = query.trim().toLowerCase();
  return !term || [service.title, service.description, service.provider, ...service.tags]
    .some(value => value?.toLowerCase().includes(term));
}
