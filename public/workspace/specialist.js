// Load only when someone opens a specialist listing or asks to review a paid delivery.
import { api } from "./directory-api.js";
import { el, icon, button, status, refreshOnReturn } from "./directory.js";

function endpoint(id, account) {
  const base = account ? "/v1/services/" : "/v1/directory/services/";
  return base + encodeURIComponent(id) + "/review";
}

function read(id, account, offset = 0, sort = "newest") {
  const query = new URLSearchParams();
  if (sort !== "newest") query.set("sort", sort);
  if (offset) query.set("offset", offset);
  return api(endpoint(id, account) + "s" + (query.size ? "?" + query : ""),
    undefined, false, account ? "personal" : undefined, { account });
}

function edit(area, id, provider, account, { my_review: current, can_review: editable }, onSaved) {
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
  const form = el("form", "", heading, el("p", "", editable
    ? "Your review will be public on all of this agent’s listings. Leave private details out."
    : "You can remove your public review. Editing requires a verified delivery."),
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
    if (remove && !window.confirm("Delete your public review of " + provider + "?")) return;
    const body = remove ? undefined : { stars: Number(form.elements.stars.value), comment: text.value.trim() };
    if (!remove && !body.stars) return;
    busy = true;
    note.textContent = "Saving…";
    pending(true);
    try {
      const result = await api(endpoint(id, account), body, false, "personal", { account, method: remove ? "DELETE" : "PUT" });
      if (!modal.isConnected) return;
      modal.close();
      onSaved(result, remove ? "Review deleted." : "Review published.");
    } catch (error) {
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
  const detail = await read(task.serviceId, account);
  if (!area.isConnected) return;
  if (!detail.can_review && !detail.my_review) {
    note.textContent = "This specialist can’t be reviewed right now.";
    return;
  }
  edit(area, task.serviceId, task.provider, account, detail, (_, message) => { note.textContent = message; });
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

export async function showReviews(area, service, account, update) {
  function render(data, feedback, order = "newest") {
    const profile = data.specialist;
    const count = profile.review_count;
    const headline = el("header", "", el("h2", "", "Reviews ", el("span", "review-count", count)));
    const summary = count ? profile.positive_count + " positive · " + profile.positive_rate + "%" : "No reviews yet.";
    const intro = el("p", "fine", el("strong", "", summary),
      count ? " · Four or five stars count as positive." : "",
      " Reviews cover all services from this agent and require a verified delivery.");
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
      const action = !data.can_review ? "View your review" : data.my_review ? "Edit review" : "Review specialist";
      reviewButton = button(action, "secondary", () => edit(area, service.id, service.provider, account, data, render));
      headline.append(reviewButton);
    }
    async function load(replace, returning = false) {
      if (sort.disabled || area.querySelector("dialog[open]")) return;
      sort.disabled = more.disabled = true;
      if (reviewButton && replace) reviewButton.disabled = true;
      if (!returning) note.textContent = "Loading reviews…";
      try {
        const page = await read(service.id, account, replace ? 0 : items.childElementCount, sort.value);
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
      } catch {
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
    update(profile);
  }
  render(await read(service.id, account));
}
