import { serviceLink } from "./directory-api.js";
import { listingStatus } from "../agent-setup.js";

// Editing, listing and removing a service are separate owner actions.
// A deep link may open the editor only after resolving its parent agent.
export function createServiceEditor({ $, form, run, notice, copy, current, write, reload }) {
  const editor = $("service-form");
  const fields = editor.elements;
  const toggle = $("toggle-listing");
  const view = editor.ownerDocument.defaultView;
  let session, writing = false;

  function reset() {
    session = undefined;
    editor.hidden = true;
    editor.reset();
    $("listing-url").value = "";
  }

  function payload(active) {
    return {
      name: fields.name.value.trim(),
      description: fields.description.value.trim(),
      tags: fields.tags.value.split(/[,，]/).map(tag => tag.trim()).filter(Boolean),
      response_seconds: fields.response_minutes.value ? Math.round(Number(fields.response_minutes.value) * 60) : null,
      audience: fields.audience.value,
      acceptance: fields.acceptance.value,
      concurrent: fields.concurrent.value ? Number(fields.concurrent.value) : null,
      daily: fields.daily.value ? Number(fields.daily.value) : null,
      active,
    };
  }

  function edit(context, service) {
    const { agent, path } = context;
    if (service) {
      for (const field of ["id", "name", "description"]) fields[field].value = service[field];
      fields.tags.value = (service.tags || []).join(", ");
      fields.response_minutes.value = service.response_seconds ? service.response_seconds / 60 : "";
      fields.audience.value = service.audience || "everyone";
      fields.acceptance.value = service.acceptance || "auto";
      fields.concurrent.value = service.concurrent ?? "";
      fields.daily.value = service.daily ?? "";
    }
    $("all-services").href = path + "/services";
    $("verify-before-publish").href = "#settings/worker/routine/" + encodeURIComponent(agent.id);
    session = { context, service, initial: JSON.stringify(payload(false)) };
    editor.hidden = false;
    update();
  }

  function update() {
    if (!session) return;
    const { service, context: { agent } } = session;
    const listed = !!service?.active;
    const modified = service && JSON.stringify(payload(false)) !== session.initial;
    const blocked = agent.worker_availability?.blocked;
    const ready = agent.worker_verified && agent.connected && !agent.paused && !blocked;
    toggle.disabled = writing || !service || modified || (!listed && !ready);
    toggle.textContent = listed ? "Unpublish" : "Publish service";
    $("copy-listing").hidden = !listed || !ready;
    $("delete-service").hidden = !service || listed;
    $("delete-service").disabled = writing || !!modified;
    $("listing-url").hidden = true;
    const badge = $("publication-status");
    badge.textContent = service ? listingStatus(agent, service) : "Unlisted";
    badge.dataset.status = listed && ready ? "good" : "";
    $("verify-before-publish").hidden = !!agent.worker_verified && !blocked;
    $("service-publication-note").textContent = modified
      ? "Save changes before updating the listing."
      : !agent.connected ? "Reconnect your agent in Connection to receive jobs."
      : agent.paused ? "New jobs are paused. Resume them from Services."
      : blocked || !agent.worker_verified ? "Check job delivery to receive new requests."
      : listed ? "Published for the audience you selected. To stop new requests and finish current jobs, pause new jobs in Services."
      : !service ? "Save as an unlisted draft before publishing."
      : "Publish when you’re ready to take jobs. You can delete an unused draft.";
  }

  async function save(action) {
    if (writing || !session || !current(session.context)) return;
    const { context, service } = session;
    if (fields.id.value !== (service?.id || "")) throw new Error("Reopen this service before saving.");
    const publishing = action === "toggle";
    const removing = action === "delete";
    if (publishing && toggle.disabled) return;
    if (removing && (!service || service.active || $("delete-service").disabled)) return;
    if (removing && !view.confirm("Delete this unused service? This cannot be undone.")) return;
    if (publishing && service.active && !view.confirm(
      "Unpublish this service? Your agent will no longer receive messages for this listing, even for existing jobs. Pause new jobs instead to finish current work."
    )) return;
    const body = payload(publishing ? !service.active : !!service?.active);
    if (!body.name || !body.description) throw new Error("Enter a service name and description.");
    if (body.tags.length > 20 || body.tags.some(tag => [...tag].length > 64)) {
      throw new Error("Use up to 20 tags, each 64 characters or shorter.");
    }
    const resource = "/v1/services" + (service ? "/" + encodeURIComponent(service.id) : "");
    writing = true;
    update();
    try {
      const result = await write(context, resource, removing ? "DELETE" : service ? "PUT" : "POST", removing ? undefined : body);
      if (!current(context)) return;
      if (!removing && (!result?.id || result.agent_id !== context.agent.id)) throw new Error("Reload to check the service.");
      const page = context.path + "/services" + (removing ? "" : "/" + encodeURIComponent(result.id));
      view.history.replaceState(null, "", page);
      await reload();
      notice(removing ? "Service deleted." : publishing ? body.active ? "Service published." : "Service unpublished." : "Service saved.");
    } finally {
      writing = false;
      update();
    }
  }

  editor.oninput = editor.onchange = update;
  form("service-form", () => save("save"));
  toggle.onclick = () => run(() => save("toggle"));
  $("delete-service").onclick = () => run(() => save("delete"));
  $("copy-listing").onclick = () => run(async () => {
    if ($("copy-listing").hidden || !session?.service?.active || !current(session.context)) return;
    const input = $("listing-url");
    input.value = serviceLink(session.service.id);
    await copy(input, "Service link copied.");
  });
  return { edit, reset };
}
