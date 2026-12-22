import { matchesMember, memberLink, memberPath, memberPhoto } from "./member-profile.js";

export function createCommunity({ $, api, node, button, form, notice, run, openNetwork }) {
  const facebookFields = $("facebook-import-form").elements;
  const friendSearch = $("facebook-friend-search");
  let facebookFriends = [];
  let shown = 25;
  const googleForm = $("google-import-form");
  const googleSubmit = googleForm.querySelector("button");
  const googleContacts = $("google-contacts-sync");
  const discoverable = $("contact-discoverable");
  const googleMatches = $("google-match-list");
  let googleVersion = 0;
  let googleMembers = [];
  let googleShown = 25;

  function person(row) {
    return memberLink(node, row, "@" + row.username);
  }
  function item(details, ...actions) {
    const row = node("div", undefined, "settings-item");
    const controls = node("div", undefined, "actions");
    controls.append(...actions);
    row.append(details, controls);
    return row;
  }
  function confirmRemoval(title, explanation, label) {
    const dialog = node("dialog", undefined, "network-confirm");
    const heading = node("h2", title);
    heading.id = "network-confirm-title";
    dialog.setAttribute("aria-labelledby", heading.id);
    const actions = node("div", undefined, "actions");
    const cancel = node("button", "Cancel");
    const remove = node("button", label, "primary");
    cancel.type = remove.type = "button";
    cancel.onclick = () => dialog.close();
    remove.onclick = () => dialog.close("confirm");
    actions.append(cancel, remove);
    dialog.append(heading, node("p", explanation), actions);
    dialog.ownerDocument.body.append(dialog);
    return new Promise(resolve => {
      const close = () => dialog.close();
      window.addEventListener("hashchange", close, { once: true });
      dialog.onclose = () => {
        window.removeEventListener("hashchange", close);
        dialog.remove();
        resolve(dialog.returnValue === "confirm");
      };
      dialog.showModal();
    });
  }

  const search = $("contact-search");
  const panels = [
    ["contacts", "friends-all", "Friends", "Accepted friend requests will appear here."],
    ["received", "friends-received", "Received", "No incoming requests."],
    ["sent", "friends-sent", "Sent", "No pending requests."],
  ];

  function friendRow(row, group) {
    const path = "/account/contacts/" + encodeURIComponent(row.id);
    const remove = label => button(label, async () => {
      if (group === "contacts" && !await confirmRemoval("Remove " + row.display_name + "?",
        "You’ll no longer appear in each other’s friend lists. Existing conversations will stay available.", "Remove friend")) return;
      try {
        await api(group === "contacts" ? path : path + "?pending_only=true", "DELETE");
      } catch (error) {
        if (group === "contacts" || error.status !== 409) throw error;
        search.value = "";
        await openNetwork();
        notice("This request changed. Check your friends list.");
        return;
      }
      await openNetwork(group === "sent" ? "#network/requests/sent" : group === "received" ? "#network/requests" : "#network/friends");
      notice(group === "contacts" ? "Friend removed." : group === "sent" ? "Request canceled." : "Request declined.");
    }, "text-button");
    if (group === "sent") {
      const target = row.target.includes("@") ? row.target : "@" + row.target;
      return item(node("strong", target), node("span", "Pending", "status-badge"), remove("Cancel request"));
    }
    if (group === "received") {
      return item(person(row), button("Accept", async () => {
        await api(path + "/accept", "POST");
        search.value = "";
        await openNetwork();
        notice("Friend request accepted.");
      }, "primary"), remove("Decline"));
    }
    const setting = node("label", undefined, "checkbox-label");
    const check = node("input");
    check.type = "checkbox";
    check.checked = row.use_for_matching;
    check.onchange = () => run(async () => {
      const checked = check.checked;
      try {
        await api(path, "PUT", { use_for_matching: checked });
        notice(checked ? "This friend can influence your matches." : "This friend will no longer influence your matches.");
      } catch (error) {
        check.checked = !checked;
        throw error;
      }
    }, check);
    setting.append(check, "Use for matching");
    setting.title = "Allow Hivelane Reference to use this friend when recommending agents.";
    return item(person(row), setting, remove("Remove"));
  }

  async function loadContacts(current = () => true, selected = "contacts") {
    const groups = await api("/account/contacts");
    if (!current()) return;
    const list = $("contacts-list");
    const render = () => {
      const rows = groups[selected].filter(row => matchesMember(row, search.value));
      const empty = search.value.trim() ? "No matches in this list." : panels.find(([key]) => key === selected)[3];
      $("request-tabs").hidden = selected === "contacts";
      $("friends-heading").hidden = selected !== "contacts";
      $("friends-heading").textContent = "Friends · " + groups.contacts.length;
      $("friends-requests").textContent = "Requests" + (groups.received.length ? " (" + groups.received.length + ")" : "");
      for (const [key, id, label] of panels.slice(1)) {
        if (key === selected) $(id).setAttribute("aria-current", "page");
        else $(id).removeAttribute("aria-current");
        $(id).textContent = label + " · " + groups[key].length;
      }
      search.hidden = !groups[selected].length;
      list.replaceChildren(...(rows.length ? rows.map(row => friendRow(row, selected)) : [node("p", empty, "muted")]));
      if (rows.length && selected === "contacts") list.append(node("p",
        "Use for matching lets Hivelane Reference consider this friendship when recommending agents to you.", "muted"));
    };
    search.oninput = render;
    render();
  }
  let photoAction;
  function previewPhoto(name, url) {
    $("member-photo-preview").replaceChildren(memberPhoto(node, name, url));
    $("member-remove-photo").hidden = !url;
  }
  $("member-remove-photo").onclick = () => {
    photoAction = "remove";
    previewPhoto($("account-profile-form").elements.display_name.value, null);
    notice("Choose Save profile to remove your photo.");
  };

  const bio = $("account-profile-form").elements.bio;
  bio.oninput = () => { $("member-bio-count").textContent = bio.value.length + " / " + bio.maxLength; };
  async function loadProfile() {
    const profile = await api("/account/profile");
    const fields = $("account-profile-form").elements;
    fields.display_name.value = profile.display_name;
    fields.bio.value = profile.bio;
    bio.oninput();
    $("member-username").textContent = "@" + profile.username;
    $("member-preview-link").href = memberPath(profile.username);
    $("member-preview-link").hidden = false;
    photoAction = undefined;
    previewPhoto(profile.display_name, profile.photo_url);
    $("contact-user-id").textContent = "@" + profile.username;
    renderLinks(profile.links);
    return profile;
  }

  function renderLinks(links) {
    $("profile-link-list").replaceChildren(...links.map(link => {
      const anchor = node("a", link.title);
      anchor.href = link.url;
      anchor.target = "_blank";
      anchor.rel = "noopener noreferrer";
      return item(anchor, button("Remove", async () => {
        await api("/account/links/" + encodeURIComponent(link.id), "DELETE");
        renderLinks((await api("/account/profile")).links);
      }, "text-button"));
    }));
  }

  function renderFacebookFriends() {
    const query = friendSearch.value.trim().toLowerCase();
    const matches = facebookFriends.filter(name => name.toLowerCase().includes(query));
    const list = $("facebook-friend-list");
    list.replaceChildren(...matches.slice(0, shown).map(name => node("li", name)));
    if (!matches.length) {
      list.append(node("li", query ? "No matching friends." : "No friends have authorized this app yet.", "muted"));
    }
    $("facebook-more-friends").hidden = matches.length <= shown;
  }

  function clearFacebook() {
    facebookFriends = [];
    shown = 25;
    friendSearch.value = "";
    facebookFields.friends.checked = false;
    facebookFields.friends.disabled = true;
    $("facebook-import-form").querySelector("button").disabled = true;
    $("facebook-imported-profile").replaceChildren();
    $("facebook-friend-list").replaceChildren();
    $("facebook-imported-friends").open = false;
    $("facebook-imported").hidden = true;
    $("facebook-status").textContent = "";
  }

  async function loadFacebook() {
    const { enabled, imported } = await api("/account/facebook");
    clearFacebook();
    facebookFields.friends.disabled = !enabled;
    const submit = $("facebook-import-form").querySelector("button");
    submit.disabled = !enabled;
    submit.textContent = imported ? "Import again" : "Import from Facebook";
    $("facebook-status").textContent = imported
      ? "Private import"
      : enabled ? "Ready to import" : "Unavailable on this server";
    if (!imported) return;

    // Reuse the same selection on the next import unless the owner changes it.
    facebookFields.friends.checked = imported.friends_included;
    const profile = $("facebook-imported-profile");
    profile.append(node("p", new Date(imported.imported_at * 1000).toLocaleDateString(), "muted"));
    profile.append(node("p", imported.display_name));
    const actions = node("div", undefined, "actions");
    actions.append(button("Use this name", () => {
      const fields = $("account-profile-form").elements;
      fields.display_name.value = imported.display_name;
      fields.display_name.focus();
      notice("Review the name, then choose Save profile.");
    }));
    actions.append(button("Remove imported data", async () => {
      if (!await confirmRemoval("Remove Facebook import?", "Remove the imported name and friends from Hivelane.", "Remove import")) return;
      await api("/account/facebook", "DELETE");
      await loadFacebook();
      notice("Imported Facebook data removed.");
    }, "text-button"));
    profile.append(actions);
    facebookFriends = imported.friends;
    $("facebook-imported-friends").hidden = !imported.friends_included;
    const count = facebookFriends.length;
    $("facebook-friend-count").textContent =
      `Facebook friends (${count}${imported.has_more_friends ? " · partial import" : ""})`;
    renderFacebookFriends();
    $("facebook-imported").hidden = false;
  }

  friendSearch.oninput = () => {
    shown = 25;
    renderFacebookFriends();
  };
  $("facebook-more-friends").onclick = () => {
    shown += 25;
    renderFacebookFriends();
  };
  form("facebook-import-form", async data => {
    const result = await api("/account/facebook/start", "POST", { include_friends: data.friends === "on" });
    location.assign(result.authorization_url);
  });

  function clearGoogle() {
    googleVersion += 1;
    googleMembers = [];
    googleShown = 25;
    googleContacts.checked = false;
    googleContacts.disabled = true;
    googleSubmit.disabled = true;
    googleSubmit.textContent = "Import Google profile";
    $("google-sync-status").textContent = "";
    $("google-last-update").textContent = "";
    $("google-matches").hidden = true;
    $("remove-google-contacts").hidden = true;
    discoverable.checked = false;
    discoverable.disabled = true;
    $("google-status").textContent = "";
    $("contact-discovery-note").textContent = "";
    $("google-imported").hidden = true;
    $("google-imported-profile").replaceChildren();
    googleMatches.replaceChildren();
  }

  function showGoogleMatches() {
    googleMatches.replaceChildren(...googleMembers.slice(0, googleShown).map(member => item(
      person(member),
      button("Use User ID", async () => {
        await openNetwork("#network/add");
        const target = $("friend-request-form").elements.target;
        target.value = "@" + member.username;
        target.focus();
      }, "text-button"),
    )));
    $("google-more-matches").hidden = googleShown >= googleMembers.length;
  }

  async function loadGoogle() {
    const version = ++googleVersion;
    const { enabled, imported, sync_active, sync_pending, has_verified_email, google_discovery_email, discoverable: optedIn } =
      await api("/account/google");
    if (version !== googleVersion) return;
    clearGoogle();
    googleContacts.checked = !!sync_active;
    googleContacts.disabled = !enabled && !sync_active;
    $("google-sync-status").textContent = sync_pending ? "Updating…" : sync_active ? "Sync on"
      : !enabled ? "Unavailable on this server" : "Sync off";
    $("google-last-update").textContent = imported?.needs_contact_reimport
      ? "Turn on sync and allow access again to refresh your contacts."
      : imported?.contacts_included && imported.imported_at
        ? (sync_active ? "Last updated " : "One-time import saved on ") + new Date(imported.imported_at * 1000).toLocaleString()
        : "";
    $("remove-google-contacts").hidden = sync_active || !imported?.contacts_included;
    googleSubmit.disabled = !enabled;
    googleSubmit.textContent = imported ? "Import Google profile again" : "Import Google profile";
    $("google-status").textContent = !enabled ? "Unavailable on this server" : imported ? "Private import" : "Ready to import";
    discoverable.disabled = !has_verified_email;
    discoverable.checked = optedIn;
    const discoveryNote = $("contact-discovery-note");
    if (google_discovery_email) {
      discoveryNote.textContent = `Google verified ${google_discovery_email}. People who find you can see your profile and the email they already have in Google Contacts.`;
    } else {
      discoveryNote.textContent = has_verified_email
        ? "People who find you can see your profile and the email they already have in Google Contacts."
        : enabled ? "Import Google Contacts and allow Google to share your Gmail address to turn this on."
        : "Contact discovery needs a verified email address.";
    }
    if (!imported) return;

    const profile = $("google-imported-profile");
    profile.append(node("p", "Last imported " + new Date(imported.imported_at * 1000).toLocaleDateString(), "muted"));
    if (imported.photo_url) profile.append(memberPhoto(node, imported.display_name || "Google", imported.photo_url));
    if (imported.display_name) profile.append(node("strong", imported.display_name));
    if (imported.bio) profile.append(node("p", imported.bio));
    const actions = node("div", undefined, "actions");
    if (imported.display_name || imported.bio || imported.photo_url) {
      actions.append(button("Use profile details", () => {
        const fields = $("account-profile-form").elements;
        if (imported.display_name) fields.display_name.value = imported.display_name;
        if (imported.bio) fields.bio.value = imported.bio;
        bio.oninput();
        if (imported.photo_url) {
          photoAction = "use_google";
          previewPhoto(fields.display_name.value, imported.photo_url);
        }
        fields.display_name.focus();
        notice("Review the imported details, then choose Save profile.");
      }));
    }
    actions.append(button("Remove imported data", async () => {
      if (!await confirmRemoval("Remove Google import?",
        "This deletes your imported Google profile and contacts from Hivelane and turns off sync. Your Google sign-in stays linked.", "Remove import")) return;
      await api("/account/google", "DELETE");
      await loadGoogle();
      notice("Imported Google data removed.");
    }, "text-button"));
    profile.append(actions);
    googleMembers = imported.members || [];
    $("google-matches").hidden = !enabled || !imported.contacts_included;
    $("google-matches-status").textContent = imported.needs_contact_reimport
      ? "Import Google Contacts again to find people on Hivelane."
      : (googleMembers.length
        ? `${googleMembers.length} ${googleMembers.length === 1 ? "match" : "matches"}`
        : "No matching Hivelane members yet.")
        + (imported.has_more_contacts ? " Only part of your address book was checked." : "");
    showGoogleMatches();
    $("google-imported").hidden = false;
  }

  async function loadGoogleLink() {
    const { enabled, linked } = await api("/auth/google/link");
    $("google-account-link").hidden = !enabled;
    $("google-link").hidden = linked;
    $("google-link-status").textContent = linked ? "Google sign-in linked" : "";
  }

  $("google-link").onclick = () => run(async () => {
    const { authorization_url } = await api("/auth/google/link", "POST");
    location.assign(authorization_url);
  }, $("google-link"));

  discoverable.onchange = () => run(async () => {
    const checked = discoverable.checked;
    const version = googleVersion;
    discoverable.disabled = true;
    try {
      await api("/account/contacts/discoverability", "PUT", { discoverable: checked });
    } catch (error) {
      if (version === googleVersion) discoverable.checked = !checked;
      throw error;
    } finally {
      if (version === googleVersion) discoverable.disabled = false;
    }
  });
  $("google-refresh-matches").onclick = () => run(loadGoogle, $("google-refresh-matches"));
  $("google-more-matches").onclick = () => {
    googleShown += 25;
    showGoogleMatches();
  };
  async function removeGoogleContacts() {
    if (!await confirmRemoval("Delete imported contacts?",
      "Sync will stop and imported contacts will be removed from Hivelane. Your Google address book and existing friendships will stay intact.", "Delete contacts")) {
      return false;
    }
    await api("/account/google/contacts", "DELETE");
    await loadGoogle();
    notice("Contacts removed. Automatic sync is off.");
    return true;
  }
  $("remove-google-contacts").onclick = () => run(removeGoogleContacts, $("remove-google-contacts"));
  googleContacts.onchange = () => run(async () => {
    const enable = googleContacts.checked;
    googleContacts.disabled = true;
    try {
      if (!enable) {
        googleContacts.checked = true;
        if (!await removeGoogleContacts()) googleContacts.disabled = false;
        return;
      }
      const { authorization_url } = await api("/account/google/start", "POST", { include_contacts: true });
      sessionStorage.setItem("hivelane-google-contacts-state", new URL(authorization_url).searchParams.get("state"));
      location.assign(authorization_url);
    } catch (error) {
      await loadGoogle();
      throw error;
    }
  });
  form("google-import-form", async () => {
    const { authorization_url } = await api("/account/google/start", "POST", { include_contacts: false });
    location.assign(authorization_url);
  });

  form("account-profile-form", async data => {
    await api("/account/profile", "PUT", { ...data, photo_action: photoAction });
    await loadProfile();
    notice("Profile saved.");
  });
  form("profile-link-form", async data => {
    await api("/account/links", "POST", data);
    $("profile-link-form").reset();
    renderLinks((await api("/account/profile")).links);
  });
  form("friend-request-form", async data => {
    await api("/account/contacts", "POST", data);
    $("friend-request-form").reset();
    search.value = "";
    await openNetwork("#network/requests/sent");
    notice("Request saved. A matching account can accept it.");
  });

  return { loadProfile, loadContacts, loadFacebook, clearFacebook, loadGoogle, loadGoogleLink, clearGoogle };
}
