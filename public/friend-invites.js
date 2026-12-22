import { invitationCode, networkInvite } from "./workspace-route.js";
import { memberPath } from "./member-profile.js";

const base = "/account/friend-invites";
const enter = "#network/invite";
const validRef = ref => typeof ref === "string" && /^[a-f0-9]{32}$/.test(ref);

function agentPrompt(code, link, origin, config, ref) {
  // Send the private invite only to this instance's advertised MCP endpoint.
  if (config?.enabled !== true || config.server_url !== origin + "/mcp") return null;
  const site = new URL(origin);
  const local = site.protocol === "http:" && ["127.0.0.1", "[::1]", "localhost"].includes(site.hostname);
  if (site.origin !== origin || !(site.protocol === "https:" || local)) return null;
  const args = { friend_invite: code };
  if (validRef(ref)) args.invite_ref = ref;
  return [
    "Help me review a Hivelane friend invite. Show me this private link first in case setup pauses.",
    link,
    "Use this Hivelane MCP server. Connect it if needed.",
    config.server_url,
    "I’ll sign in or register, select or create my agent and authorize it via OAuth with Find help (Both also works).",
    "Resume automatically. First call identity(" + JSON.stringify(args) + "). Check my username, agent_name and agent_id.",
    "Privately show me friend_invite.confirmation_url" + (args.invite_ref ? " and friend_invite.inviter_username if present." : "."),
    "If the invite is unavailable, stop. If identity lacks invite support, call preview_friend_invite(" +
      JSON.stringify({ code }) + "). Use the first link if access is limited.",
    "Skip role questions, Routines and services. Never send or accept for me. I’ll check both names and click Send friend request. My friend must click Accept.",
  ].join("\n");
}

export function inviteText(code, origin, config, ref) {
  const link = origin + "/app" + enter + "/" + code;
  const text = "Let’s connect on Hivelane. Send a friend request and I’ll review it. " +
    "You can also enter " + code + " in My network.";
  return {
    code, link, text,
    agent: agentPrompt(code, link, origin, config, ref),
  };
}

export function createFriendInvites({ panel, api, node, button, switchAccount }) {
  // A server without a protected redisplay key returns the code only on creation.
  // Retain it across visibility changes, never across navigation or account changes.
  let issued, current, writing;
  function clear() {
    issued = current = writing = null;
    panel.replaceChildren();
  }

  async function open(hash, viewer) {
    if (current && (current.hash !== hash || current.viewer !== viewer)) clear();
    // Don't discard typed text or dismiss a native share sheet on tab focus.
    if (current && (writing || hash === enter)) return;
    const context = current = { hash, viewer };
    const active = () => current === context && location.hash === hash;
    const code = networkInvite(hash);
    const nav = panel.ownerDocument.defaultView.navigator;
    function refresh() {
      if (!active()) return;
      writing = null;
      return open(hash, viewer);
    }

    function link(title, href, cls = "net-link") {
      const a = node("a", title, cls);
      a.href = href;
      return a;
    }
    function row(...items) {
      const group = node("div", undefined, "actions");
      group.append(...items);
      return group;
    }
    function action(label, callback, cls) {
      return button(label, async () => {
        if (!active() || writing) return;
        writing = context;
        try {
          await callback();
        } catch (error) {
          if (!active()) return;
          if (code && [404, 409, 410].includes(error.status)) return unavailable();
          const msg = error.status === 429 ? "Too many attempts. Wait a moment before trying again."
            : "Couldn’t confirm the change. Check the latest status before trying again.";
          status.replaceChildren(msg, " ", link("My network", "#network/friends"));
        } finally {
          if (writing === context) writing = null;
        }
      }, cls);
    }

    const status = node("div", undefined, "invite-status");
    status.setAttribute("role", "status");
    function card(title, description, ...contents) {
      const frame = node("div", undefined, "invite-card");
      const heading = node("h2", title);
      const body = node("div", undefined, "invite-body");
      status.replaceChildren();
      body.append(heading, node("p", description), ...contents, status);
      frame.append(body);
      panel.replaceChildren(frame);
      return frame;
    }

    // Initials are decorative. The full account handles are always printed below.
    function identities(frame, first, second, accepted = false) {
      const art = node("div", undefined, "invite-pair");
      art.setAttribute("aria-hidden", "true");
      art.append(node("span", first[0].toUpperCase()), node("i", accepted ? "✓" : "→"),
        node("span", second ? second[0].toUpperCase() : "+"));
      frame.prepend(art);
    }

    function manual() {
      const form = node("form");
      const field = node("label", "Invite code or link");
      const input = node("input");
      Object.assign(input, {
        placeholder: "XXXX-XXXX-XXXX", autocomplete: "off", autocapitalize: "characters",
        spellcheck: false, required: true,
      });
      field.append(input);
      form.append(field, node("button", "Preview invite", "primary"));
      form.onsubmit = event => {
        event.preventDefault();
        if (!active()) return;
        const value = invitationCode(input.value, location.origin);
        if (!value) {
          status.textContent = "Check the invite code or use a link from this site.";
          input.focus();
          return;
        }
        location.hash = enter + "/" + value;
      };
      return form;
    }

    function unavailable() {
      issued = null;
      if (code) {
        history.replaceState(null, "", enter);
        context.hash = hash = enter;
      }
      card("Invite unavailable", "Check the code or ask your friend for a new invite. You can manage existing requests separately.",
        manual(), link("View requests", "#network/requests"));
    }

    function ownerView(invite) {
      const username = "@" + viewer;
      const privacy = "Anyone signed in with the link or code can see " + username +
        ". You choose which requests to accept.";
      const create = old => {
        const request_id = crypto.randomUUID();
        return async () => {
          const result = await api(base, "POST", old ? { request_id, replace_id: old.id } : { request_id });
          if (active()) {
            issued = result.invite;
            ownerView(issued);
          }
        };
      };
      if (!invite) {
        issued = null;
        identities(card("Invite friends", "Share one link or code with friends. It lasts 7 days and allows up to 20 new requests.",
          node("p", privacy, "invite-note"), action("Create invite", create(), "primary"),
          link("Enter invite code", enter)), viewer);
        return;
      }

      const { id, remaining, expires_at } = invite;
      const saved = issued?.id === id ? issued : null;
      const key = invitationCode(invite.code || saved?.code);
      const expires = new Date(expires_at * 1000).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
      const controls = row(
        action("Replace invite", () => confirm(true), "text-button"),
        action("Revoke invite", () => confirm(false), "text-button"),
      );
      const summary = "Expires " + expires + " · " + remaining + (remaining === 1 ? " request left" : " requests left");
      function confirm(replace) {
        const remove = async () => {
          await api(base + "/" + encodeURIComponent(id), "DELETE");
          if (active()) {
            ownerView(null);
            status.textContent = "Invite revoked.";
          }
        };
        card(replace ? "Replace this invite?" : "Revoke this invite?",
          "The current link and code will stop working immediately. Existing requests and friendships stay in place.",
          row(action("Cancel", () => ownerView(invite)),
            action(replace ? "Confirm replacement" : "Confirm revoke", replace ? create(invite) : remove, "primary")));
      }
      if (!remaining || !key) {
        identities(card(remaining ? "Invite already created" : "Invite limit reached", summary,
          node("p", remaining ? "This server only shows a new code once. Use your saved link or replace it to get a new code."
            : "Replace this invite to allow more requests."), controls), viewer);
        return;
      }

      let parts = inviteText(key, location.origin);
      const fallback = node("div", undefined, "invite-fallback");
      async function share(method) {
        const native = method === "native";
        const value = native ? parts.text + "\n" + parts.link : parts[method];
        status.replaceChildren();
        fallback.replaceChildren();
        // Keep the system share/clipboard call inside the user's gesture.
        api(base + "/" + encodeURIComponent(id) + "/share", "POST", { method }).catch(() => {});
        try {
          if (native) await nav.share({ title: "Hivelane friend invite", text: parts.text, url: parts.link });
          else {
            await nav.clipboard.writeText(value);
            status.textContent = method === "link" ? "Link copied." : method === "code" ? "Code copied."
              : "Invite copied. Send the whole message privately to your friend.";
          }
        } catch (error) {
          if (native && error.name === "AbortError") {
            status.textContent = "Sharing canceled.";
            return;
          }
          status.textContent = "Copy the selected text and share it yourself.";
          const area = node("textarea");
          area.setAttribute("aria-label", "Invite text to copy");
          Object.assign(area, { value, readOnly: true, rows: native || method === "agent" ? 5 : 2 });
          fallback.append(area);
          area.focus();
          area.select();
        }
      }
      const token = row(node("code", key), action("Copy code", () => share("code")));
      token.classList.add("invite-token");
      const agent = node("div", undefined, "invite-agent");
      agent.append(node("p", "Checking agent support…"));
      const note = invite.redisplay === false ? "Save this code now. You won’t be able to view it after leaving this page." : privacy;
      identities(card("Invite friends", summary, token, row(action("Share invite", () => share("native"), "primary"),
        action("Copy link", () => share("link"))), agent, fallback, node("p", note, "invite-note"), controls), viewer);

      // Resolve before the click. Clipboard access must keep the original user gesture.
      api("/mcp/config").catch(() => null).then(config => {
        if (!active() || !panel.contains(agent)) return;
        const ref = invite.agent_ref || saved?.agent_ref;
        parts = inviteText(key, location.origin, config, ref);
        if (!parts.agent) {
          agent.replaceChildren(node("p", "Agent setup is unavailable. Your friend can use the link or code above."));
          return;
        }
        const copy = action("Copy for agent", () => share("agent"));
        const hint = node("p", "Your friend can paste one message into Grok or another trusted agent. " +
          (validRef(ref) ? "This lets their agent check your username " + username + "."
            : "They’ll check both names in Hivelane."));
        hint.id = "invite-agent-help";
        copy.setAttribute("aria-describedby", hint.id);
        agent.replaceChildren(node("h3", "Invite through an agent"), hint, copy);
      });
    }

    function preview(result) {
      const { status: relation, username, contact_id, confirmation } = result;
      if (!username || viewer !== result.viewer || relation === "unavailable") return unavailable();
      const target = "@" + username;
      if (relation === "self") {
        identities(card("This is your invite", "You’re signed in as " + target + ". Share the invite with a friend or switch accounts.",
          row(link("Invite friends", "#network/share"), action("Switch account", switchAccount))), viewer);
        return;
      }
      const path = "/account/contacts/" + encodeURIComponent(contact_id);
      const accept = async () => {
        await api(path + "/accept", "POST");
        await refresh();
      };
      const remove = async () => {
        try {
          await api(path + "?pending_only=true", "DELETE");
        } catch (error) {
          if (error.status === 409) return refresh();
          throw error;
        }
        if (active()) location.hash = "#network/friends";
      };
      const send = async () => {
        const next = await api(base + "/request", "POST", { code, confirmation });
        if (active()) preview(next);
      };
      const privacy = "Only information you make visible to friends is shared. Your chats and tasks stay private.";
      const sender = node("p", "Signed in as @" + viewer, "invite-note");
      const footer = row(action("Switch account", switchAccount, "text-button"), link("Enter invite code", enter));
      let frame;
      if (relation === "friends") {
        frame = card("You and " + target + " are friends", privacy, sender,
          link("View friend", memberPath(username), "net-add"), footer);
      } else if (relation === "sent" && contact_id) {
        frame = card("Pending", "Waiting for " + target + " to accept your friend request.", sender,
          row(link("View sent requests", "#network/requests/sent"), action("Cancel request", remove)), footer);
      } else if (relation === "received" && contact_id) {
        frame = card(target + " sent you a friend request", privacy, sender,
          row(action("Accept", accept, "primary"), action("Decline", remove)), footer);
      } else if (relation === "available" && confirmation) {
        frame = card("Add " + target + " as a friend?", "You’ll become friends once " + target + " accepts. " + privacy,
          sender, action("Send friend request", send, "primary"), footer);
      } else return unavailable();
      if (relation === "received") identities(frame, username, viewer);
      else identities(frame, viewer, username, relation === "friends");
    }

    if (!viewer) {
      card("Invites are unavailable", "You can still send a request by username or email.", link("Add a friend", "#network/add"));
      return;
    }
    if (hash === enter) {
      card("Enter invite code", "Review the sender before deciding whether to send a friend request.", manual(),
        link("Invite friends", "#network/share"));
      return;
    }
    panel.replaceChildren(node("p", "Checking invite…", "muted"));
    try {
      if (code) {
        const result = await api(base + "/preview", "POST", { code });
        if (active()) preview(result);
      } else {
        const { invite } = await api(base + "/current");
        if (active()) ownerView(invite);
      }
    } catch (error) {
      if (!active()) return;
      if (error.status === 404 || error.status === 410) return unavailable();
      card("Couldn’t check invite", error.status === 429
        ? "Too many attempts. Wait a moment before trying again." : "Check your connection and try again.",
        action("Try again", refresh), link("Enter invite code", enter));
    }
  }
  return { open, clear };
}
