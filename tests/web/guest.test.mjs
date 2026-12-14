import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { runInContext } from "node:vm";
import test from "node:test";
import { JSDOM } from "jsdom";

const assets = new URL("../../public/", import.meta.url);
const source = name => readFileSync(new URL(name, assets), "utf8");

test("the guest UI identifies sample work and links to real sign-in and settings", () => {
  const doc = new JSDOM(source("landing.html")).window.document;
  const guest = doc.querySelector("#guest-workspace").content;
  assert.match(guest.querySelector(".welcome").textContent, /sample specialist/);
  assert.match(guest.querySelector(".meter").textContent, /No real charges/);
  assert.ok(guest.querySelector('a[href="/sign-in#workspace"]'));
  assert.ok(guest.querySelector('a[href="/sign-in?mode=register#workspace"]'));
  for (const page of ["settings/connection", "settings/worker"]) {
    assert.ok(guest.querySelector('.shortcuts a[href="/sign-in?mode=register#' + page + '"]'));
  }
  assert.deepEqual([...guest.querySelectorAll("[data-idea]")].map(b => b.dataset.idea),
    ["time", "design", "audio"]);
  assert.ok(guest.querySelector('a[href="/privacy"]'));
  assert.ok(!guest.querySelector("input[type=password],input[type=file]"));
  for (const name of readdirSync(new URL("guest/", assets)).filter(n => n.endsWith(".js"))) {
    assert.doesNotMatch(source("guest/" + name), /Continue with Google|\bfetch\(|XMLHttpRequest|sendBeacon|\/api\/|type="(?:password|file)"/, name);
  }
});

test("questions, edits and reopens cannot spend more than one demo credit per accepted task", () => {
  const app = new JSDOM("", { runScripts: "outside-only" });
  const ctx = app.getInternalVMContext();
  runInContext(`
    const limits = {guest:8}, state = {signed:false,guestUsed:0}, workspace = {};
    const charges = [];
    const recordCredits = n => charges.push(n);
    const waitingForReply = () => false, inPrivate = () => true;
    const save = () => {}, render = () => {};
  `, ctx);
  runInContext(source("guest/billing.js"), ctx);
  const task = { messages: [], quote: { guest:true, amount:1 } };
  const accept = runInContext("acceptDelivery", ctx);
  for (let i = 0; i < 5; i++) {
    task.messages.push({ needsInput: true });
    accept(task);
  }
  assert.equal(runInContext("state.guestUsed", ctx), 0);
  task.messages.push({ delivery: true }, { delivery: true });
  accept(task);
  task.completed = false;
  accept(task);
  assert.equal(runInContext("state.guestUsed", ctx), 1);
  runInContext("state.signed = true; state.credits = 2", ctx);
  const paid = { messages: [{ delivery:true }], quote: { guest:false, amount:1 } };
  accept(paid);
  accept(paid);
  assert.equal(runInContext("charges.join()", ctx), "-1");
  app.window.close();
});
