import { matchesMember, memberLink, memberPhoto } from "./member-profile.js";
import { isNetworkRoute, networkInvite, networkMember } from "./workspace-route.js";
import { createFriendInvites } from "./friend-invites.js";

export { isNetworkRoute };

export function createNetwork({ $, api, node, button, notice, run, loadContacts, workers, account, switchAccount }) {
  const container = $("tab-network");
  const invites = createFriendInvites({ panel: $("network-invite"), api, node, button, switchAccount });
  let version = 0;
  let offerings = [];
  let providers = {};
  let candidates = [];
  let mutual = [];
  let shown = 25;
  let previousPage = "#network";
  let previousList;

  function addFriend(person) {
    return button("Add friend", async () => {
      await api("/account/contacts", "POST", { target: "@" + person.username });
      location.hash = "#network/requests/sent";
      notice("Friend request sent.");
    });
  }

  function suggest(person, note) {
    const row = node("div", undefined, "settings-item network-person");
    row.append(memberLink(node, person, note), addFriend(person));
    return row;
  }

  function contactDetails(person) {
    const sources = person.sources || [];
    return {
      source: sources.map(item => item.label).join(", ") || "Hivelane",
      email: [...new Set(sources.map(item => item.email).filter(Boolean))].join(", ") || "Not available",
    };
  }

  function previewRow(person) {
    const row = node("tr");
    const identity = node("th");
    identity.scope = "row";
    identity.append(memberLink(node, person, "@" + person.username));
    const { source, email } = contactDetails(person);
    const action = node("td");
    action.append(addFriend(person));
    row.append(identity, node("td", person.bio || "No introduction yet.", person.bio ? "" : "muted"),
      node("td", source), node("td", email), action);
    return row;
  }

  function showSuggestions() {
    const matches = candidates.filter(person => matchesMember(person, $("network-search").value));
    $("network-google-matches").replaceChildren(...matches.slice(0, shown).map(previewRow));
    $("suggested-friends-table").hidden = !matches.length;
    $("network-filter-empty").hidden = !candidates.length || !!matches.length;
    $("network-more").hidden = matches.length <= shown;
  }
  $("network-search").oninput = () => {
    shown = 25;
    showSuggestions();
  };
  $("network-more").onclick = () => {
    shown += 25;
    showSuggestions();
  };

  function showMutual() {
    const people = mutual.filter(person => matchesMember(person, $("mutual-search").value))
      .map(person => suggest(person, "Through " + person.via.join(", ")));
    const empty = mutual.length ? "No one matches your search."
      : "When a friend and one of their friends allow discovery, you’ll see them here.";
    $("network-suggestions").replaceChildren(...(people.length ? people : [node("p", empty, "muted")]));
  }
  $("mutual-search").oninput = showMutual;

  function renderWorkers() {
    const list = $("network-workers");
    const only = $("network-only-workers").checked;
    const search = $("network-worker-search").value.trim().toLowerCase();
    const filtered = offerings.filter(service => !search ||
      [service.name, service.description, service.agent_name, providers[service.agent_id], ...(service.tags || [])]
        .some(value => value?.toLowerCase().includes(search)));
    const cards = workers(filtered, providers, only);
    list.replaceChildren(...cards);
    if (!cards.length) list.append(node("p", search ? "No services match this search." : only
      ? "No one in your visible network has a listed Worker yet. Turn off the filter to browse all Workers."
      : "No Workers have published a service yet.", "muted"));
  }

  function renderGoogle(google) {
    const imported = google.imported;
    candidates = imported?.members || [];
    $("network-search").hidden = !candidates.length;
    $("network-google").hidden = !google.enabled;
    $("network-import").textContent = google.sync_active ? "Manage contact sync" : "Connect Google Contacts";
    $("network-discovery-note").textContent = !google.has_verified_email
      ? "Verify your email to let contacts find you."
      : google.discoverable ? "People who saved your email can find you." : "Discovery by email is off.";

    let status = "Connect Google Contacts to find people you know. Your contacts refresh when you use the website or a connected agent, at most once every 24 hours.";
    if (!google.enabled) status = "Google Contacts is unavailable on this server.";
    else if (imported?.needs_contact_reimport) status = "Sync Google Contacts to check for matches.";
    else if (imported?.contacts_included) {
      status = candidates.length
        ? "People from your Google Contacts who allow others to find them."
        : "No new suggestions. Matches appear when a saved contact joins Hivelane and allows discovery.";
      if (imported.has_more_contacts) status += " Only part of your address book was checked.";
    }
    if (imported?.contacts_included && !google.sync_active) status += " Connect Google Contacts to enable automatic updates.";
    $("network-google-status").textContent = google.sync_pending ? "Updating your suggested friends…" : status;
    showSuggestions();
  }

  async function loadMember(username, current) {
    const panel = $("network-member");
    panel.replaceChildren(node("p", "Loading member profile…", "muted"));
    let person, shared, contacts;
    const path = "/account/network/members/" + encodeURIComponent(username);
    try {
      person = await api(path);
      if (current !== version || networkMember(location.hash) !== username) return;
      [contacts, shared] = await Promise.all([
        api("/account/contacts"), api(path + "/friends").catch(error => {
          // A member can make this list private independently of their profile.
          if (error.status === 404) return null;
          throw error;
        }),
      ]);
    } catch (error) {
      if (current === version) panel.replaceChildren(node("p", error.message, "muted"));
      return;
    }
    if (current !== version || networkMember(location.hash) !== username) return;
    const back = node("a", "Back to my network", "net-link");
    back.href = previousPage;
    const heading = node("header", undefined, "member-heading");
    const identity = node("div");
    identity.append(node("h2", person.display_name), node("p", "@" + person.username, "muted"));
    heading.append(memberPhoto(node, person.display_name, person.photo_url), identity);
    const self = $("contact-user-id").textContent === "@" + username;
    const mine = new Set(contacts.contacts.map(row => row.username));
    const received = contacts.received.some(row => row.username === username);
    const sent = contacts.sent.some(row => row.target === username || row.target === "@" + username);
    const action = self ? ["Edit profile", "#settings/profile"] : mine.has(username) ? ["Manage friends", "#network/friends"]
      : received ? ["Review request", "#network/requests"] : sent ? ["Request sent", "#network/requests/sent"] : null;
    if (action) {
      const manage = node("a", action[0], "secondary");
      manage.href = action[1];
      heading.append(manage);
    } else heading.append(addFriend(person));
    const details = node("dl", undefined, "member-contact-details");
    const { source, email } = contactDetails(person);
    details.append(node("dt", "Network source"), node("dd", source), node("dt", "Email"), node("dd", email));
    const about = node("section");
    about.append(node("h3", "About"), node("p", person.bio || "No introduction yet.", person.bio ? "" : "muted"));
    const directory = node("section");
    directory.append(node("h3", "Workers"));
    const grid = node("div", undefined, "grid");
    grid.replaceChildren(...workers(person.services, {}, false, true));
    directory.append(grid.childElementCount ? grid : node("p", "No published Workers yet.", "muted"));
    panel.replaceChildren(back, heading, about, ...(person.sources?.length ? [details] : []), directory);
    // Never reconstruct a private list from suggestions, contacts or a previous page.
    if (shared?.friends.length) {
      for (const known of [true, false]) {
        const rows = shared.friends.filter(item => mine.has(item.username) === known);
        if (!rows.length) continue;
        const people = node("section", undefined, "member-friends");
        people.append(node("h3", !self && known ? "Mutual friends" : "Friends"));
        for (const item of rows) {
          const entry = node("div", undefined, "network-person");
          entry.append(memberLink(node, item, "@" + item.username));
          people.append(entry);
        }
        panel.append(people);
      }
    }
  }

  async function load() {
    const hash = isNetworkRoute(location.hash) ? location.hash : "#network";
    const username = networkMember(hash);
    const current = ++version;
    const requests = hash === "#network/requests" || hash === "#network/requests/sent";
    const invite = hash === "#network/share" || hash === "#network/invite" || Boolean(networkInvite(hash));
    const section = invite ? "invite" : username ? "member" : requests ? "#network/friends" : hash;
    if (!username) {
      previousPage = invite ? "#network/friends" : hash;
      $("network-member").replaceChildren();
    }
    const owner = account?.();
    const enabled = owner?.friend_invites_enabled === true;
    $("share-invite").hidden = $("enter-invite").hidden = !enabled || invite;
    if (!invite) invites.clear();
    container.querySelector(".net-add").hidden = hash === "#network/add" || invite;
    container.querySelector(".net-actions").hidden = invite;
    for (const panel of container.querySelectorAll("[data-network-page]")) {
      panel.hidden = panel.dataset.networkPage !== section;
    }
    for (const link of container.querySelectorAll(".network-nav a")) {
      if (link.hash === (requests ? "#network/requests" : hash)) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    }
    container.setAttribute("aria-busy", "true");
    try {
      if (invite) await invites.open(hash, enabled ? owner.username : null);
      else if (username) await loadMember(username, current);
      else if (section === "#network/friends") {
        if (previousList !== hash) {
          $("contact-search").value = "";
          $("contacts-list").replaceChildren();
        }
        previousList = hash;
        await loadContacts(() => current === version,
          !requests ? "contacts" : hash.endsWith("/sent") ? "sent" : "received");
      } else if (hash === "#network/add") {
        $("friend-request-form").elements.target.focus();
      } else if (hash === "#network") {
        const google = await api("/account/google?include_connected=false&preview=true");
        if (current === version) {
          renderGoogle(google);
          if (google.sync_pending) setTimeout(() => {
            if (current === version && !document.hidden && !container.hidden) run(load);
          }, 3500);
        }
      } else if (hash === "#network/friends-of-friends") {
        const network = await api("/account/network");
        if (current !== version) return;
        $("network-visibility-note").textContent = network.visible
          ? "Friends can introduce you through their network."
          : "Introductions through friends are off.";
        mutual = network.suggestions;
        $("mutual-search").hidden = !mutual.length;
        showMutual();
      } else {
        const [network, catalog] = await Promise.all([api("/account/network"), api("/v1/services")]);
        if (current !== version) return;
        providers = network.workers;
        offerings = catalog.services;
        renderWorkers();
      }
    } finally {
      if (current === version) container.removeAttribute("aria-busy");
    }
  }

  $("contacts-refresh").onclick = () => run(async () => {
    notice();
    await load();
  }, $("contacts-refresh"));
  $("network-import").onclick = () => { location.hash = "#settings/sources/google"; };
  $("network-only-workers").onchange = renderWorkers;
  $("network-worker-search").oninput = renderWorkers;

  return {
    load,
    clearInvite: invites.clear,
    clear() {
      version += 1;
      invites.clear();
      offerings = [];
      providers = {};
      $("network-google").hidden = true;
      $("suggested-friends-table").hidden = true;
      candidates = [];
      mutual = [];
      shown = 25;
      previousPage = "#network";
      $("network-only-workers").checked = true;
      for (const id of ["network-search", "mutual-search", "network-worker-search", "contact-search"]) $(id).value = "";
      previousList = undefined;
      $("contact-search").oninput = null;
      $("friends-requests").textContent = "Requests";
      $("contacts-list").replaceChildren();
      $("friend-request-form").reset();
      $("network-more").hidden = true;
      $("network-filter-empty").hidden = true;
      for (const id of ["network-google-status", "network-google-matches", "contact-user-id", "member-username", "member-photo-preview", "network-suggestions", "network-workers", "network-member"]) $(id).replaceChildren();
    },
  };
}
