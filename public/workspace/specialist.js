// Load only when someone opens a specialist listing or asks to review a paid delivery.
import { api } from "./directory-api.js";
import { el, icon, button, status, refreshOnReturn } from "./directory.js";

function endpoint({ id, hosted }, account) {
  if (hosted) {
    const base = account ? "/v1/hosted/skills/" : "/v1/hosted/directory/";
    return base + encodeURIComponent(hosted.id) + "/review";
  }
  const base = account ? "/v1/services/" : "/v1/directory/services/";
  return base + encodeURIComponent(id) + "/review";
}

function read(service, account, offset = 0, sort = "newest") {
  const query = new URLSearchParams();
  if (sort !== "newest") query.set("sort", sort);
  if (offset) query.set("offset", offset);
  return api(endpoint(service, account) + "s" + (query.size ? "?" + query : ""),
    undefined, false, account && !service.hosted ? "personal" : undefined, { account });
}

function denied(error) {
  return [401, 403, 404].includes(error.status) || error.code === "AGENT_CHANGED";
}

function edit(area, service, account, { my_review: current, can_review: editable }, onSaved, invalidate) {
  const provider = service.hosted ? service.title : service.provider;
  if (!area.isConnected || area.querySelector(".rating-dialog")) return;
  const modal = el("dialog", "rating-dialog");
  const heading = el("h2", "", (editable ? "Rate " : "Your review of ") + provider);
  heading.id = "rating-title";
  modal.setAttribute("aria-labelledby", heading.id);
  const group = el("fieldset", "rating-scale", el("legend", "", "Your rating"));
  const selection = el("span", "rating-selection");
  const text = Object.assign(el("textarea"), { maxLength: 1000, rows: 4, value: current?.comment || "" });
  const submit = Object.assign(el("button", "primary", current ? "Save changes" : "Publish review"), { type: "submit" });
  const note = status();
  const notice = service.hosted
    ? "Reviews follow the listing’s visibility. More people may see your review if the author changes it. Leave private details out."
    : "Your review will be public on all of this agent’s listings. Leave private details out.";
  const form = el("form", "", heading, el("p", "", editable ? notice
    : "You can remove your review. Editing requires a verified delivery."),
    group, el("label", "", "Comment (optional)", text), note);
  function select(value) {
    submit.disabled = !value;
    selection.textContent = value ? value + " / 5" : "";
  }
  for (let stars = 1; stars <= 5; stars++) {
    const input = Object.assign(el("input"), { type: "radio", name: "stars", value: String(stars),
      required: true, checked: current?.stars === stars, onchange: () => select(stars) });
    input.setAttribute("aria-label", stars + (stars === 1 ? " star" : " stars"));
    group.append(el("label", "", input, el("span", "", "★")));
  }
  group.append(selection);
  select(current?.stars);
  function pending(busy) {
    for (const control of form.elements) control.disabled = busy;
    if (!editable) group.disabled = text.disabled = true;
  }
  let busy = false;
  async function save(remove) {
    if (!modal.open || !modal.isConnected || busy || (!remove && !editable)) return;
    if (remove && !window.confirm("Delete your review of " + provider + "?")) return;
    const body = remove ? undefined : { stars: Number(form.elements.stars.value), comment: text.value.trim() };
    if (!remove && !body.stars) return;
    busy = true;
    note.textContent = "Saving…";
    pending(true);
    try {
      const result = await api(endpoint(service, account), body, false, service.hosted ? undefined : "personal",
        { account, method: remove ? "DELETE" : "PUT" });
      if (!modal.isConnected) return;
      modal.close();
      if (service.hosted && result?.deleted && !result.specialist && invalidate) return invalidate();
      onSaved(result, remove ? "Review deleted." : "Review published.");
    } catch (error) {
      if (service.hosted && denied(error) && invalidate) return invalidate();
      note.textContent = error.message;
      pending(false);
      busy = false;
    }
  }
  form.append(el("div", "actions", editable ? submit : null, button("Cancel", "secondary", () => modal.close()),
    current ? button("Delete review", "text-link", () => save(true)) : null));
  if (!editable) pending(false);
  form.onsubmit = event => { event.preventDefault(); save(false); };
  modal.oncancel = event => { if (busy) event.preventDefault(); };
  modal.onclose = () => modal.remove();
  modal.append(form);
  area.append(modal);
  modal.showModal();
}

export async function reviewTask(area, task, account, note) {
  // Only the server can confirm eligibility, including current listing visibility.
  const service = { id: task.serviceId, provider: task.provider };
  const detail = await read(service, account);
  if (!area.isConnected) return;
  if (!detail.can_review && !detail.my_review) {
    note.textContent = "This specialist can’t be reviewed right now.";
    return;
  }
  edit(area, service, account, detail, (_, message) => { note.textContent = message; });
}

export async function reviewSkillTask(area, task, account, note, reload) {
  const service = { hosted: { id: task.service_id }, title: task.title };
  let detail;
  if (task.can_review) {
    try {
      detail = await read(service, account);
    } catch (error) {
      // Recheck even when the task was opened before the listing became unavailable.
      if (error.status !== 404 || !task.has_review) throw error;
    }
  }
  if (!area.isConnected) return;
  if (!detail && task.has_review) {
    if (!window.confirm("This listing is unavailable. Delete your review of this skill?")) return;
    await api(endpoint(service, account), undefined, false, undefined, { method: "DELETE", account });
    if (area.isConnected) reload();
    return;
  }
  if (!detail) return;
  if (!detail.can_review && !detail.my_review) {
    note.textContent = "This skill can’t be reviewed right now.";
    return;
  }
  edit(area, service, account, detail, reload, reload);
}

function entry(review) {
  const stars = el("span", "rating-mark", "★".repeat(review.stars) + "☆".repeat(5 - review.stars));
  stars.setAttribute("role", "img");
  stars.setAttribute("aria-label", review.stars + " out of 5 stars");
  const date = new Date(review.updated_at * 1000);
  const time = el("time", "", date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }));
  time.dateTime = date.toISOString();
  return el("article", "specialist-review", el("span", "client-avatar", icon("user")),
    el("div", "", el("header", "", el("strong", "", "Verified client"), time, stars),
      review.comment ? el("p", "", review.comment) : null));
}

export async function showReviews(area, service, account, update, invalidate) {
  const skill = !!service.hosted;
  function render(data, feedback, order = "newest") {
    const profile = data.specialist;
    const count = profile.review_count;
    const headline = el("header", "", el("h2", "", "Reviews ", el("span", "review-count", skill ? "(" + count + ")" : count)));
    const summary = count ? profile.positive_count + " positive · " + profile.positive_rate + "%" : "No reviews yet.";
    const intro = el("p", skill && !count ? "fine skill-empty" : "fine",
      skill && !count ? icon("star") : null,
      el("strong", "", summary),
      count ? " · Four or five stars count as positive." : "",
      skill ? " Only clients who received a delivery from this skill can review it."
        : " Reviews cover all services from this agent and require a verified delivery.");
    const items = el("div", "review-list");
    const note = status(feedback);
    const sort = el("select");
    sort.setAttribute("aria-label", "Sort reviews");
    for (const [value, label] of [["newest", "Newest"], ["highest", "Highest rated"], ["lowest", "Lowest rated"]]) {
      sort.append(new Option(label, value));
    }
    sort.value = order;
    if (count > 1) headline.append(el("label", "review-sort", icon("sort"), sort));
    let reviewButton;
    if (account && (data.can_review || data.my_review)) {
      const action = !data.can_review ? "View your review" : data.my_review ? "Edit review"
        : skill ? "Write a review" : "Review specialist";
      reviewButton = button(action, "secondary", () => edit(area, service, account, data, render, invalidate));
      headline.append(reviewButton);
    }
    async function load(replace, returning = false) {
      if (sort.disabled || area.querySelector("dialog[open]")) return;
      sort.disabled = more.disabled = true;
      if (reviewButton && replace) reviewButton.disabled = true;
      if (!returning) note.textContent = "Loading reviews…";
      try {
        const page = await read(service, account, replace ? 0 : items.childElementCount, sort.value);
        if (!area.isConnected || !area.contains(items)) return;
        if (replace) {
          if (returning && JSON.stringify(page) === JSON.stringify(data)) {
            note.textContent = "";
            return;
          }
          render(page, "", sort.value);
          if (!returning) area.querySelector("select")?.focus({ preventScroll: true });
        } else {
          note.textContent = "";
          append(page.reviews);
        }
      } catch (error) {
        if (skill && denied(error) && area.contains(items)) return invalidate();
        sort.value = order;
        if (returning) {
          note.textContent = "Unable to refresh reviews. Reload to try again.";
          return;
        }
        note.textContent = replace ? "Unable to sort reviews. Try again." : "Unable to load more reviews. Try again.";
      } finally {
        sort.disabled = more.disabled = false;
        if (reviewButton) reviewButton.disabled = false;
      }
    }
    sort.onchange = () => load(true);
    const more = button("Show more reviews", "secondary", () => load(false));
    function append(reviews) {
      items.append(...reviews.map(entry));
      more.hidden = !reviews.length || items.childElementCount >= count;
    }
    append(data.reviews);
    area.replaceChildren(headline, intro, note, items, more);
    refreshOnReturn(area, () => load(true, true));
    update(profile, data.accepted_count);
  }
  try {
    render(await read(service, account));
  } catch (error) {
    if (skill && denied(error)) return invalidate();
    throw error;
  }
}
