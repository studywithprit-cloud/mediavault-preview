import assert from "node:assert/strict";
import { test } from "node:test";
import { createWatchHistory } from "../src/services/watchHistory.mjs";

function fixture() {
  const values = new Map();
  const storage = {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value)
  };
  let nowOnline = false;
  let count = 0;
  let request = async () => ({ status: 200, data: [] });
  const open = (account = "account-a", origin = "https://example.test") => createWatchHistory({
    storage, account, origin, online: () => nowOnline, uuid: () => String(++count),
    request: (...args) => request(...args)
  });
  return {
    open,
    online: () => { nowOnline = true; },
    respond: fn => { request = fn; }
  };
}

const title = { animeTitle: "Sample title", episode: "Movie", type: "Movies", currentTime: 14 };

test("pending changes survive reinitialization and are scoped to both account and API", async () => {
  const fake = fixture();
  const first = fake.open();
  await first.change("POST", null, title);
  const state = await fake.open().refresh();
  assert.equal(state.pending, 1);
  assert.equal(state.items[0].animeTitle, title.animeTitle);
  assert.equal(fake.open("account-b").current().pending, 0);
  assert.equal(fake.open("account-a", "https://another.example.test").current().pending, 0);
});

test("a rejected online save stays available for correction and leaves no phantom row", async () => {
  const fake = fixture();
  fake.online();
  fake.respond(async () => ({ status: 400, data: { message: "Invalid episode." } }));
  const history = fake.open();
  await assert.rejects(history.change("POST", null, title), /Invalid episode/);
  assert.equal(history.current().pending, 0);
  assert.deepEqual(history.current().items, []);
});

test("an expired session keeps pending changes, and a blocked create can be discarded with its dependent edit", async () => {
  const fake = fixture();
  const history = fake.open();
  const added = await history.change("POST", null, title);
  await history.change("PATCH", added.items[0]._id, { ...title, currentTime: 40 });
  fake.online();
  fake.respond(async () => ({ status: 401, data: {} }));
  assert.equal((await history.refresh()).pending, 2);
  fake.respond(async () => ({ status: 409, data: { message: "Title conflict." } }));
  const blocked = await history.refresh();
  assert.equal(blocked.pending, 2);
  assert.equal(blocked.blocked, "Title conflict.");
  const discarded = await history.discardBlocked();
  assert.equal(discarded.pending, 0);
  assert.deepEqual(discarded.items, []);
});

test("reconnect replays an offline create and its dependent edit in order", async () => {
  const fake = fixture();
  const history = fake.open();
  const added = await history.change("POST", null, title);
  await history.change("PATCH", added.items[0]._id, { ...title, currentTime: 42 });

  const calls = [];
  fake.online();
  fake.respond(async (path, method, payload) => {
    calls.push({ path, method, payload });
    if (method === "POST") return { status: 200, data: { progress: { ...payload, _id: "server-1" } } };
    if (method === "PATCH") return { status: 200, data: { progress: { ...payload, _id: "server-1" } } };
    return { status: 200, data: [{ ...title, currentTime: 42, _id: "server-1" }] };
  });

  const synced = await history.refresh();
  assert.deepEqual(calls.map(({ method }) => method), ["POST", "PATCH", "GET"]);
  assert.equal(calls[1].path, "/api/progress/server-1");
  assert.equal(synced.pending, 0);
  assert.equal(synced.unavailable, false);
  assert.equal(synced.items[0]._id, "server-1");
  assert.equal(synced.items[0].currentTime, 42);
});

test("reconnect creates then removes an item deleted while offline", async () => {
  const fake = fixture();
  const history = fake.open();
  const added = await history.change("POST", null, title);
  await history.change("DELETE", added.items[0]._id);
  assert.equal(history.current().items.length, 0);
  assert.equal(history.current().pending, 2);

  const calls = [];
  fake.online();
  fake.respond(async (path, method, payload) => {
    calls.push({ path, method, payload });
    if (method === "POST") return { status: 200, data: { progress: { ...payload, _id: "server-2" } } };
    if (method === "DELETE") return { status: 200, data: {} };
    return { status: 200, data: [] };
  });

  const synced = await history.refresh();
  assert.deepEqual(calls.map(({ method }) => method), ["POST", "DELETE", "GET"]);
  assert.equal(calls[1].path, "/api/progress/server-2");
  assert.equal(synced.pending, 0);
  assert.deepEqual(synced.items, []);
});
