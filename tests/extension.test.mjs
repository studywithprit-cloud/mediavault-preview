import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";

function setup() {
  const db = {};
  const calls = [];
  let listener;
  const local = {
    async get(keys) {
      return structuredClone(Object.fromEntries([keys].flat().map(k => [k, db[k]])));
    },
    async set(values) { Object.assign(db, structuredClone(values)); },
    async remove(keys) { keys.forEach(k => delete db[k]); }
  };
  const context = vm.createContext({
    URL, AbortSignal, API_URL: "https://example.invalid",
    chrome: { storage: {local}, runtime: {
      onMessage: {addListener(fn) {listener=fn;}},
      getURL: name => "chrome-extension://test/" + name
    }},
    fetch: async (_, opts) => {
      calls.push([opts.headers.Authorization, JSON.parse(opts.body)]);
      return {status: 503};
    }
  });
  for (const file of ["sites.js", "background.js"]) {
    const code = readFileSync(new URL("../extension/" + file, import.meta.url), "utf8");
    vm.runInContext(code.replace(/^import .*$/gm, ""), context);
  }
  const send = (message,url) => new Promise(resolve => listener(message,{url},resolve));
  const save = (name, time=15, sender="https://youtube.com") => send({
    type:"SAVE_ANIME",data:{animeTitle:name,episode:"Video",currentTime:time,duration:120,
    url:"https://youtube.com/watch?v=" + name}
  },sender);
  const retry = () => send({type:"RETRY_SYNC"},"chrome-extension://test/popup.html");
  const login = id => Object.assign(db,{token:id,user:{_id:id}});
  return {db,send,save,login,calls,context,retry};
}

test("device history is limited to 20 and never uploaded on login", async()=>{
  const {db,save,login,calls,retry}=setup();
  for(let i=0;i<22;i++) await save("video"+i);
  assert.equal(db["history:guest"].recent.length,20);
  login("account");
  await retry();
  assert.equal(calls.length,0);
});

test("failed saves retry only the latest position for their owner", async()=>{
  const {db,save,login,calls,context,retry}=setup();
  login("A");
  await save("one",15);
  await save("one",45);
  await save("two");
  assert.equal(db["history:A"].pending.length,2);
  login("B");
  await retry();
  assert.equal(calls.length,3);
  login("A");
  context.fetch=async(_,o)=>{calls.push([o.headers.Authorization,JSON.parse(o.body)]);return {status:200}};
  await retry();
  assert.equal(calls[3][1].currentTime,45);
  assert.equal(calls[4][0],"Bearer A");
  assert.equal(db["history:A"].pending.length,0);
});

test("expiry preserves unsynced progress for reauthentication",async()=>{
  const {db,save,login,context}=setup();
  login("A");
  context.fetch=async()=>({status:401});
  await save("one");
  assert.equal(db.token,undefined);
  assert.equal(db["history:A"].pending.length,1);
});

test("late expiry response cannot log out the next account",async()=>{
  const {db,save,login,context}=setup();
  login("A");
  context.fetch=async()=>{login("B");return {status:401}};
  await save("one");
  assert.equal(db.token,"B");
});

test("reject untrusted pages and invalid times", async()=>{
  const {save,db}=setup();
  assert.equal((await save("bad",15,"https://youtube.com.invalid")).ok,false);
  assert.equal((await save("bad",-10)).ok,false);
  assert.deepEqual(db,{});
});

test("strip private URL fields from playback history and sync", async () => {
  const {send, db, login, calls} = setup();
  login("viewer");
  await send({type:"SAVE_ANIME", data:{animeTitle:"Test", episode:"Video", currentTime:20,
    duration:80, url:"https://youtube.com/watch?v=abc&token=private#secret"}}, "https://youtube.com");
  assert.equal(db["history:viewer"].recent[0].url, "https://youtube.com/watch?v=abc");
  assert.equal(calls[0][1].url, "https://youtube.com/watch?v=abc");
});

test("an older acknowledgement cannot discard a newer position in the same millisecond", async () => {
  const {save, db, login, context} = setup();
  login("viewer");
  context.Date = class extends Date { constructor() { super(0); } };
  const sent = [];
  let second;
  context.fetch = async (_, opts) => {
    sent.push(JSON.parse(opts.body).currentTime);
    if (sent.length === 1) {
      second = save("video", 46);
      await new Promise(resolve => setImmediate(resolve));
    }
    return {status:200};
  };
  await save("video", 15);
  await second;
  assert.deepEqual(sent, [15,46]);
  assert.equal(db["history:viewer"].pending.length, 0);
});

test("offline extension retry reaches PostgreSQL and stays scoped to one user",
  {skip: process.env.MEDIAVAULT_DB_TEST !== "1"}, async t => {
    const { createRequire } = await import("node:module");
    const require = createRequire(new URL("../backend/package.json", import.meta.url));
    const { PGlite } = await import("@electric-sql/pglite");
    const express = require("express");
    process.env.JWT_SECRET = require("node:crypto").randomUUID();
    process.env.DATABASE_URL = "postgres://localhost/test";
    const sql = new PGlite();
    t.after(() => sql.close());
    const { pool, initializeDatabase } = require("./config/db");
    pool.query = (query, params) => params ? sql.query(query, params) : sql.exec(query);
    await initializeDatabase();
    const app = express();
    app.use(express.json());
    app.use("/api/auth", require("./routes/authRoutes"));
    app.use("/api/progress", require("./routes/progressRoutes"));
    const server = app.listen(0, "127.0.0.1");
    await new Promise(resolve => server.once("listening", resolve));
    t.after(() => server.close());
    const base = "http://127.0.0.1:" + server.address().port;
    async function account(username, action = "register") {
      const res = await fetch(base + "/api/auth/" + action, {method:"POST",
        headers:{"Content-Type":"application/json"},
        body:JSON.stringify({username, email:username+"@example.invalid", password:process.env.JWT_SECRET})});
      assert.ok(res.ok, String(res.status));
      return res.json();
    }
    async function list(user) {
      const res = await fetch(base + "/api/progress", {headers:{Authorization:"Bearer " + user.token}});
      assert.equal(res.status, 200);
      return res.json();
    }
    const user = await account("alice");
    const other = await account("bob");
    const {db, context, save, retry} = setup();
    Object.assign(db, {user, token:user.token});
    await save("video", 25);
    assert.deepEqual(await list(user), []);
    Object.assign(context, {API_URL:base, fetch});
    await retry();
    await save("video", 55);
    const history = await list(await account("alice","login"));
    assert.equal(history.length, 1);
    assert.equal(history[0].currentTime, 55);
    assert.deepEqual(await list(other), []);
    assert.equal(db["history:" + user._id].pending.length, 0);
  });

test("one rejected title does not block another or loop forever", async () => {
  const {save, db, login, context, retry} = setup();
  login("viewer");
  await save("invalid");
  await save("valid");
  const sent = [];
  context.fetch = async (_, options) => {
    const {animeTitle} = JSON.parse(options.body);
    sent.push(animeTitle);
    return {status: animeTitle === "invalid" ? 422 : 200};
  };
  await retry();
  assert.deepEqual(sent, ["invalid", "valid"]);
  assert.equal(db["history:viewer"].pending.length, 1);
  assert.equal(db["history:viewer"].state, "rejected");
  context.fetch = async () => ({status:200});
  await save("invalid", 40);
  assert.equal(db["history:viewer"].pending.length, 0);
});
