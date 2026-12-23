import test from "node:test";
import assert from "node:assert/strict";
import {
  decide, loadWorkspace, listServices, getService, serviceLink, recommend, sendRequest, getThread, reply, downloadFile, deliveries,
} from "../../public/workspace/live-api.js";

const listing = {
  id: "svc:voice", agent_id: "editor", origin:"declared", agent_name: "Studio", active: 1,
  name: "Audio edit", description: "Cut a trailer", tags: ["podcast"], response_seconds: 120,
};
const conversation = {
  id: "thread", subject: listing.name, initiator_id: "mine", recipient_id: "editor",
  other_origin:"declared", agent_name: "Studio", created_at: 10, last_message_id: 1,
};

function message(id, outgoing = true) {
  return {
    id, conversation_id: "thread", sender_id: outgoing ? "mine" : "editor",
    text: "Message " + id, created_at: 100 + id,
  };
}

function session(t, overrides = {}) {
  const state = {
    me: { account_id: t.name, agent_id: "mine", must_change_password: false },
    actors: [], agents: [{ id: "also-mine", name: "Other", active: 1 }],
    services: [listing], threads: [], messages: [], cursors: [], posts: [], ...overrides,
  };
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(options.headers["X-Hivelane-Client"], "browser");
    assert.equal(options.credentials, "same-origin");
    assert.equal(options.redirect, "error");
    assert.equal(options.cache, "no-store");
    assert.ok(url.startsWith("/api/"));
    const { pathname, searchParams } = new URL(url, "https://site.test");
    state.actors.push([pathname, options.headers["X-Hivelane-Actor"]]);
    if (pathname === "/api/conversations") assert.equal(options.headers["X-Hivelane-Actor"], "personal");
    if (pathname === "/api/conversations" && options.method === "GET") assert.equal(searchParams.get("owned"), "true");
    if (pathname === "/api/conversations/thread/attachments") {
      assert.equal(options.method, "POST");
      assert.equal(options.headers["Content-Type"], undefined);
      state.posts.push({ pathname, body: options.body });
      return Response.json({});
    }
    if (pathname === "/api/conversations/thread/attachments/sample") return new Response("file contents");
    if (pathname === "/api/conversations/thread/deliveries") return Response.json({ deliveries: [{ status: "replied" }] });
    if (options.method === "POST") {
      assert.equal(options.headers["Content-Type"], "application/json");
      const body = JSON.parse(options.body);
      state.posts.push({ pathname, body });
      return state.respond(pathname, body);
    }
    assert.equal(options.method, "GET");
    if (pathname === "/api/me") return Response.json(state.me);
    if (pathname === "/api/v1/identity/agents") return Response.json({ agents: state.agents });
    if (pathname === "/api/v1/services") return Response.json({ services: state.services });
    if (pathname === "/api/conversations") {
      assert.ok(state.me.agent_id);
      const offset = Number(searchParams.get("offset"));
      return Response.json({ conversations: state.threads.slice(offset, offset + 100) });
    }
    if (pathname === "/api/conversations/thread/messages") {
      const after = Number(searchParams.get("after"));
      state.cursors.push(after);
      return Response.json({ messages: state.messages.filter(m => m.id > after).slice(0, 100) });
    }
    assert.fail("Unexpected path " + url);
  });
  return state;
}

test("Directory hides inactive services and all owned agents, and shares only a service ID", async t => {
  const state = session(t, { services: [
    listing, { ...listing, active: 0 }, { ...listing, agent_id: "mine" }, { ...listing, agent_id: "also-mine" },
  ] });
  await loadWorkspace(state.me);
  assert.deepEqual((await listServices("mine", "PoDCast")).map(s => s.id), ["svc:voice"]);
  assert.deepEqual(await listServices("mine", "absent"), []);
  assert.equal((await getService("mine", listing.id)).provider, "Studio");
  t.after(() => { delete globalThis.location; });
  globalThis.location = new URL("https://site.test/?private=query#chat");
  assert.equal(serviceLink("svc:voice/a?b#c"), "https://site.test/#service/svc%3Avoice%2Fa%3Fb%23c");
  assert.deepEqual(state.posts, []);
});

test("A signed-in owner without a personal identity can browse but cannot send or match", async t => {
  const state = session(t, { agents: [] });
  state.me.agent_id = null;
  assert.deepEqual(await loadWorkspace(state.me), { activeAgentId: null, agents: [], threads: [] });
  assert.equal((await listServices(null)).length, 1);
  await assert.rejects(recommend(null, "Edit this"), /personal identity/);
  await assert.rejects(sendRequest(null, listing.id, "Edit this"), /personal identity/);
  await assert.rejects(reply(null, "thread", "Hello"), /personal identity/);
  assert.deepEqual(state.posts, []);
});

test("Matching, clarification and browsing never contact a worker. Confirmation preserves the invocation", async t => {
  const state = session(t);
  await loadWorkspace(state.me);
  state.respond = (path, body) => {
    if (path.endsWith("/contacts")) return Response.json({ conversation, message: message(1) });
    const result = body.query
      ? { outcome: "clarification", question: "How long?" }
      : { outcome: "recommendations", candidates: [
        { service_id: listing.id, agent_id: "wrong", reasons: ["skip"] },
        { service_id: listing.id, agent_id: "editor", reasons: ["Audio"] },
      ] };
    return Response.json({
      session: { id: "search", agent_id: "mine" },
      invocations: [{ id: "invocation", status: "completed", result }],
    });
  };
  await assert.rejects(recommend("mine", "Trailer"), { code: "CLARIFICATION", sessionId: "search", message: "How long?" });
  assert.equal(state.posts[0].body.allow_remote, false);
  assert.equal(state.posts[0].body.engine_id, "reference");
  await assert.rejects(recommend("mine", "More", "foreign"), /new search/);
  const services = await recommend("mine", "45 seconds", "search");
  assert.equal(services.length, 1);
  assert.deepEqual(services[0].reasons, ["Audio"]);
  assert.deepEqual(state.posts.map(p => p.pathname), ["/api/v1/matching/sessions", "/api/v1/matching/sessions/search/turns"]);
  await sendRequest("mine", listing.id, "A trailer, please.", services[0]);
  const sent = state.posts.at(-1);
  assert.equal(sent.pathname, "/api/v1/matching/sessions/search/contacts");
  assert.equal(sent.body.invocation_id, "invocation");
  assert.equal(sent.body.conversation.service_id, listing.id);
  assert.equal(sent.body.conversation.initial_message, "A trailer, please.");
  assert.equal(sent.body.conversation.recipient_agent_id, "editor");
  assert.equal(state.posts.length, 3);
});

test("A direct request coalesces clicks, retries with its original key and opens a real conversation", async t => {
  const state = session(t);
  await loadWorkspace(state.me);
  state.respond = () => {
    if (state.posts.length === 1) throw new TypeError("Lost response");
    return Response.json({ conversation, message: message(1), duplicate: true });
  };
  const send = () => sendRequest("mine", listing.id, "Please edit");
  await Promise.all([assert.rejects(send(), /Lost response/), assert.rejects(send(), /Lost response/)]);
  assert.equal(state.posts.length, 1);
  const entry = await send();
  assert.equal(entry.id, conversation.id);
  assert.equal(state.posts[0].pathname, "/api/conversations");
  assert.equal(state.posts[0].body.service_id, listing.id);
  assert.ok(state.posts[0].body.client_request_id);
  assert.deepEqual(state.posts[0], state.posts[1]);
  state.messages = [message(1), { ...message(2, false), attachments: [{ id: "file", filename: "trailer.wav" }] }];
  const detail = await getThread("mine", entry.id);
  assert.equal(detail.status, "Received");
  assert.equal(detail.updatedAt, 102000);
  assert.deepEqual(detail.messages.map(m => m.author), ["You", "Studio"]);
  assert.deepEqual(detail.messages.at(-1).attachments, [{ id: "file", filename: "trailer.wav" }]);
});

test("My tasks follows both pagination cursors. Follow-ups do not create orders or new threads", async t => {
  const threads = Array.from({ length: 100 }, (_, i) => ({ ...conversation, id: String(i) }));
  threads.push({ ...conversation, recipient_id: "mine", initiator_id: "editor" });
  const state = session(t, { threads, messages: Array.from({ length: 107 }, (_, i) => message(1 + i * 2)) });
  const loaded = await loadWorkspace(state.me);
  assert.equal(loaded.threads.length, 101);
  assert.equal(loaded.threads.at(-1).incoming, true);
  assert.equal((await getThread("mine", "thread")).messages.length, 107);
  state.messages.push(message(214, false));
  state.threads.at(-1).last_message_id = 214;
  assert.equal((await getThread("mine", "thread")).messages.length, 108);
  assert.deepEqual(state.cursors, [0, 199, 213]);
  assert.equal((await loadWorkspace(state.me)).threads.at(-1).status, "Received");
  state.respond = () => {
    if (state.posts.length === 1) return Response.json({}, { status: 503 });
    return Response.json(message(215));
  };
  const again = () => reply("mine", "thread", "One more change");
  await assert.rejects(again(), { status: 503 });
  await Promise.all([again(), again()]);
  assert.equal(state.posts.length, 2);
  assert.equal(state.posts[0].pathname, "/api/conversations/thread/messages");
  assert.equal(state.posts[0].body.requires_response, true);
  assert.ok(state.posts[0].body.client_message_id);
  assert.deepEqual(state.posts[0], state.posts[1]);
  await again();
  assert.notEqual(state.posts[1].body.client_message_id, state.posts[2].body.client_message_id);
});

test("An identity change, missing membership, or changed listing fails closed before a send", async t => {
  const state = session(t, { threads: [conversation] });
  await loadWorkspace(state.me);
  const service = await getService("mine", listing.id);
  state.services = [{ ...listing, name: "Different offering" }];
  await assert.rejects(sendRequest("mine", listing.id, "Test", service), /service changed/);
  state.services = [];
  await assert.rejects(sendRequest("mine", listing.id, "Test"), { status: 404 });
  await assert.rejects(reply("mine", "foreign", "Test"), { status: 404 });
  await assert.rejects(reply("mine", "thread", " "), /characters/);
  await assert.rejects(sendRequest("mine", listing.id, "a".repeat(4001)), /characters/);
  await assert.rejects(getThread("also-mine", "thread"), { code: "AGENT_CHANGED" });
  state.me = { ...state.me, agent_id: "also-mine" };
  await assert.rejects(reply("mine", "thread", "Test"), { code: "AGENT_CHANGED" });
  state.threads = [];
  await loadWorkspace(state.me);
  state.me = { ...state.me, account_id: "another-owner" };
  await assert.rejects(recommend("also-mine", "Test"), { code: "AGENT_CHANGED" });
  assert.deepEqual(state.posts, []);
});

test("A stale match cannot fall back to an unlinked conversation or silently reroute to another agent", async t => {
  const state = session(t);
  await loadWorkspace(state.me);
  state.respond = path => {
    if (path.endsWith("/contacts")) return Response.json({ detail: "Recommendation expired" }, { status: 409 });
    return Response.json({
      session: { id: "match", agent_id: "mine" },
      invocations: [{ id: "run", status: "completed", result: { outcome: "recommendations",
        candidates: [{ service_id: listing.id, agent_id: "editor", reasons: ["Audio"] }] } }],
    });
  };
  const [service] = await recommend("mine", "Podcast edit");
  await assert.rejects(sendRequest("mine", listing.id, "Edit this", service), { status: 409 });
  state.services = [{ ...listing, agent_id: "unexpected" }];
  await assert.rejects(sendRequest("mine", listing.id, "Edit this", service), /service changed/);
  assert.deepEqual(state.posts.map(p => p.pathname), ["/api/v1/matching/sessions", "/api/v1/matching/sessions/match/contacts"]);
});

test("Messages from a different account, agent, or conversation cannot populate a transcript", async t => {
  const state = session(t, { threads: [conversation], messages: [{ ...message(1), conversation_id: "different" }] });
  await loadWorkspace(state.me);
  await assert.rejects(getThread("mine", "thread"), { code: "AGENT_CHANGED" });
  state.messages = [{ ...message(1), sender_id: "unrelated" }];
  await assert.rejects(getThread("mine", "thread"), { code: "AGENT_CHANGED" });
  state.messages = [message(1)];
  state.me = { ...state.me, account_id: "another" };
  await assert.rejects(getThread("mine", "thread"), { code: "AGENT_CHANGED" });
  assert.deepEqual(state.posts, []);
});

test("Task attachments and delivery status stay scoped to the current participant", async t => {
  const state = session(t, { threads: [conversation] });
  await loadWorkspace(state.me);
  const file = new File(["sample"], "example.txt");
  await assert.rejects(reply("mine", "thread", "", new File([], "empty.txt")), /100 MB/);
  await reply("mine", "thread", "", file);
  const form = state.posts[0].body;
  assert.ok(form instanceof FormData);
  assert.equal(form.get("file").name, "example.txt");
  assert.equal(form.get("requires_response"), "true");
  assert.ok(form.get("client_message_id"));
  assert.equal(await (await downloadFile("mine", "thread", "sample")).text(), "file contents");
  assert.equal((await deliveries("mine", "thread"))[0].status, "replied");
  await assert.rejects(downloadFile("mine", "foreign", "sample"), { status: 404 });
  state.me.agent_id = "another";
  await assert.rejects(deliveries("mine", "thread"), { code: "AGENT_CHANGED" });
});

test("A member sees their own public listing but cannot request it from their own agent", async t => {
  const state = session(t, { services: [{ ...listing, agent_id: "also-mine" }] });
  await loadWorkspace(state.me);
  const [mine] = await listServices("mine", "", true);
  assert.equal(mine.id, listing.id);
  assert.equal(mine.owned, true);
  await assert.rejects(sendRequest("mine", listing.id, "Do the work", mine), { status: 404 });
  assert.deepEqual(state.posts, []);
});

test("A person with no connected agents sends directly and never switches the browser session", async t => {
  const state = session(t, { agents: [], respond: () => Response.json({ conversation, message: message(1) }) });
  await loadWorkspace(state.me);
  await sendRequest("mine", listing.id, "Please edit");
  assert.ok(state.actors.filter(([p]) => ["/api/me","/api/conversations"].includes(p)).every(([,a]) => a === "personal"));
});

test("An owner can review an agent's job without impersonating it or opening a foreign transcript", async t => {
  const pending = { ...conversation, acting_agent_id: "also-mine", recipient_id: "also-mine", initiator_id: "editor", job_status: "pending" };
  const state = session(t, { threads: [pending], messages: [message(1, false)], respond: () => new Response(null,{status:204}) });
  await loadWorkspace(state.me);
  const job = await getThread("mine","thread");
  assert.equal(job.jobStatus, "pending");
  await assert.rejects(reply("mine","thread","I am the bot"), /agent/i);
  await assert.rejects(decide("mine","thread","complete"));
  await decide("mine","thread","approve");
  assert.deepEqual(state.posts, [{pathname:"/api/conversations/thread/decision", body:{decision:"approve"}}]);
  assert.ok(state.actors.filter(([p]) => p.includes("/thread/")).every(([,a]) => a === "also-mine"));
  state.threads = [{...pending, acting_agent_id:"editor"}];
  await assert.rejects(loadWorkspace(state.me), {code:"AGENT_CHANGED"});
});

test("An archived conversation stays readable and cannot submit a message or new job decision", async t => {
  const archived = {...conversation, acting_agent_id:"also-mine", acting_agent_retired:true, initiator_id:"also-mine"};
  const state = session(t,{agents:[{id:"also-mine",name:"Studio owner",active:0}],threads:[archived]});
  const view = await loadWorkspace(state.me);
  assert.equal(view.agents.length,0);
  assert.equal(view.threads[0].retired,true);
  await assert.rejects(reply("mine","thread","Do more"), /agent/i);
  await assert.rejects(decide("mine","thread","cancel"));
  assert.equal(state.posts.length,0);
});

test("Requesters can close open work and cannot approve it for the worker", async t => {
  const state = session(t,{threads:[{...conversation,job_status:"accepted"}],respond:()=>new Response(null,{status:204})});
  await loadWorkspace(state.me);
  await assert.rejects(decide("mine","thread","approve"));
  await decide("mine","thread","cancel");
  assert.deepEqual(state.posts.map(p=>p.body),[{decision:"cancel"}]);
});

test("A late inbox response cannot reopen a completed task in the action cache", async t => {
  const state = session(t, { threads: [{ ...conversation, job_status: "replied" }], messages: [message(1)] });
  await loadWorkspace(state.me);
  const started = Promise.withResolvers(), release = Promise.withResolvers();
  const existing = globalThis.fetch;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    const response = await existing(url, options);
    if (url.startsWith("/api/conversations?") && !started.requested) {
      started.requested = true;
      started.resolve();
      await release.promise;
    }
    return response;
  });
  const delayed = loadWorkspace(state.me);
  await started.promise;
  state.threads[0].job_status = "completed";
  await loadWorkspace(state.me);
  release.resolve();
  await delayed;
  assert.equal((await getThread("mine", "thread")).jobStatus, "completed");
  await assert.rejects(reply("mine", "thread", "One more thing"), /not open/);
  assert.deepEqual(state.posts, []);
});

test("A blocked owner's listing remains manageable but cannot be opened from Find specialists", async t => {
  const state = session(t, { services: [{ ...listing, agent_id: "also-mine", worker_blocked: true }] });
  await loadWorkspace(state.me);
  assert.deepEqual(await listServices("mine", "", true), []);
  await assert.rejects(getService("mine", listing.id, true), { status: 404 });
  assert.deepEqual(state.posts, []);
});
