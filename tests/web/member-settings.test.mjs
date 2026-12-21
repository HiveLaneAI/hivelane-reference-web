import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { settingsPage, personalMenu } from "../../public/workspace/settings.js";

async function open(t, section, overrides = {}) {
  const dom = new JSDOM("<body></body>", { url: "https://example.test/app#settings/" + section });
  const { window } = dom;
  const { document } = window;
  Object.assign(window.HTMLDialogElement.prototype, {
    showModal() { this.open = true; }, close() { this.open = false; this.dispatchEvent(new window.Event("close")); },
  });
  for (const [key, value] of Object.entries({ window, document, location: window.location })) {
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => { delete globalThis[key]; });
  }
  t.after(() => window.close());
  const posts = [];
  let signedOut = false;
  const account = { username: "sample", has_password: true, profile_audience: "friends",
    friends_audience: "private", discovery_email: null, sessions: [
      { id: "here", current: true, label: "Browser" }, { id: "there", label: "Phone" },
    ], ...overrides };
  const me = { username: account.username, display_name: "Sage" };
  const controls = {
    api: async (path, method = "GET", body) => {
      if (method !== "GET") {
        posts.push({path, method, body});
        if (path === "/account/email/start") return {challenge_id:"one"};
        return;
      }
      if (path === "/account/settings") return account;
      if (path === "/account/profile") return { display_name: "Sage", bio: "Hello", tone: "sage" };
      if (path === "/account/google") return {enabled:true, sync_active:true, imported:{contacts_included:true, members:[]}};
      if (path.endsWith("/friends")) return {friends:[]};
      throw new Error("Unexpected read " + path);
    },
    signOut() { signedOut = true; },
  };
  const menu = personalMenu(me, controls);
  document.body.append(menu.footer, await settingsPage(section, me, controls, menu.update, () => {}));
  const find = text => [...document.querySelectorAll("button")].find(b => b.textContent.trim() === text);
  const set = (name,value) => {
    const input = document.querySelector('[name="'+name+'"]');
    input.value = value;
    input.dispatchEvent(new window.Event("input",{bubbles:true}));
    input.dispatchEvent(new window.Event("change",{bubbles:true}));
  };
  const click = async text => {
    const b = find(text);
    assert.ok(b, text);
    b.click();
    await new Promise(r => setImmediate(r));
  };
  return { document, find, click, posts, set, signedOut: () => signedOut };
}

test("One account settings link keeps indexers and search available and respects admin access", async t => {
  const { document } = await open(t, "profile");
  const destinations = footer => [...footer.querySelectorAll("a")].map(a => [a.textContent, a.hash]);
  const common = [["Settings", "#settings/profile"], ["My indexers", "#settings/indexers"], ["Advanced search", "#advanced"]];
  assert.deepEqual(destinations(document.querySelector("footer")), common);
  const admin = personalMenu({ username: "operator" }, { admin: true });
  assert.deepEqual(destinations(admin.footer), [...common, ["Admin console", "#admin"]]);
});

test("Profile saves to the owner and sign out is available only from the account menu", async t => {
  const {document, click, posts, set, signedOut} = await open(t,"profile");
  assert.equal(document.querySelectorAll('nav[aria-label="Settings"] a').length,5);
  assert.ok(document.querySelector('nav[aria-label="Settings"] a[href="#settings/billing"]'));
  assert.doesNotMatch(document.querySelector(".s20").textContent,/Sign out/);
  set("display_name", "Renamed");
  await click("Save changes");
  assert.equal(posts[0].path, "/account/profile");
  assert.equal(posts[0].body.display_name, "Renamed");
  document.querySelector("footer button").click();
  await click("Sign out");
  assert.ok(signedOut());
});

test("Privacy requires a verified address and commits each audience independently", async t => {
  const {document, posts, set} = await open(t,"privacy");
  assert.ok(document.querySelector('[name="discoverable"]').disabled);
  set("friends_audience","extended");
  assert.deepEqual(posts,[{path:"/account/privacy",method:"PUT",body:{friends_audience:"extended"}}]);
});

test("Pausing Contacts requires no new OAuth grant and no delete", async t => {
  const {click, posts} = await open(t,"sources/google");
  await click("Pause sync");
  assert.deepEqual(posts,[{path:"/account/google/contacts/sync",method:"POST",body:{action:"pause"}}]);
});

test("Sensitive changes require confirmation and email verification uses a server challenge", async t => {
  const {click, posts, set} = await open(t,"account",{email_enabled:true});
  await click("Verify address");
  assert.equal(posts.length,0);
  set("email","sample@example.org");
  set("current_password","synthetic password");
  await click("Send code");
  set("code","123456");
  await click("Verify email");
  assert.deepEqual(posts[1], {path:"/account/email/verify", method:"POST",body:{challenge_id:"one",code:"123456"}});
});

test("Verification-only email retry keeps the address but drops the previous password and code", async t => {
  const {document, click, posts, set} = await open(t,"account",{email_enabled:true, email_signin_enabled:false});
  await click("Verify address");
  assert.match(document.querySelector("dialog").textContent,/sign-in stays the same/);
  set("email","sample@example.org");
  set("current_password","synthetic password");
  await click("Send code");
  assert.deepEqual(posts[0].body,{email:"sample@example.org",current_password:"synthetic password"});
  assert.match(document.querySelector("dialog").textContent,/sample@example.org/);
  assert.match(document.querySelector("dialog").textContent,/10 minutes/);
  assert.equal(document.querySelector('[name=current_password]'), null);
  set("code","100000");
  await click("Request another code");
  assert.equal(document.querySelector('[name=email]').value,"sample@example.org");
  assert.equal(document.querySelector('[name=current_password]').value,"");
  assert.equal(document.querySelector('[name=code]'), null);
  assert.equal(posts.length,1);
  await click("Cancel");
  assert.equal(document.querySelector("dialog"), null);
});

test("Verified email status is separate from mail delivery and discovery", async t => {
  const {document,find} = await open(t,"account",{
    email_enabled:false, email_verified:true, email:"member@example.org", discoverable:false,
  });
  assert.match(document.querySelector(".s20").textContent,/Verified · member@example.org/);
  assert.ok(!find("Verify address") && !find("Change email"));
  assert.ok(find("Remove"));
});

test("An unconfigured mail server does not offer a verification action",async t => {
  const {document,find} = await open(t,"account",{email_enabled:false});
  assert.match(document.querySelector(".s20").textContent,/Email verification is unavailable/);
  assert.ok(!find("Verify address") && !find("Change email"));
});

test("Only other browser sessions can be revoked from security settings", async t => {
  const {click, posts, document} = await open(t,"account");
  await click("Manage devices");
  assert.equal([...document.querySelectorAll("button")].filter(b => b.textContent === "Sign out device").length,1);
  await click("Sign out device");
  assert.equal(posts.length,0);
  await click("Confirm sign out");
  assert.deepEqual(posts[0],{path:"/account/sessions/revoke",method:"POST",body:{id:"there"}});
});

test("Network avatars accept JPEG thumbnails but never executable data URLs", async () => {
  const { memberPhoto } = await import("../../public/member-profile.js");
  const dom = new JSDOM("<body></body>");
  const node = tag => dom.window.document.createElement(tag);
  assert.ok(memberPhoto(node,"Alex","data:image/jpeg;base64,/9j/2Q==").querySelector("img"));
  assert.equal(memberPhoto(node,"Alex","data:image/svg+xml;base64,YWJj").querySelector("img"),null);
  dom.window.close();
});
