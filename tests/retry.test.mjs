import test from "node:test";
import assert from "node:assert/strict";
import { fetchWithRetry } from "../frontend/src/services/retry.js";

test("one request for a write even after a lost response", async t => {
  const fetch = t.mock.method(globalThis,"fetch",async()=>{ throw new Error("offline"); });
  await assert.rejects(fetchWithRetry("/register",{method:"POST"}),/offline/);
  assert.equal(fetch.mock.callCount(),1);
});
test("stops immediately during retry delay", async t => {
  const ctrl = new AbortController();
  const fetch = t.mock.method(globalThis,"fetch",async()=>new Response(null,{status:503}));
  const pending = fetchWithRetry("/list",{signal:ctrl.signal});
  await new Promise(resolve=>setImmediate(resolve));
  ctrl.abort();
  await assert.rejects(pending,{name:"AbortError"});
  assert.equal(fetch.mock.callCount(),1);
});
test("retries a transient read error",async t=>{
  let calls = 0;
  t.mock.method(globalThis,"fetch",async()=>new Response(null,{status:++calls===1?502:200}));
  assert.equal((await fetchWithRetry("/list")).status,200);
  assert.equal(calls,2);
});

test("does not replay a read before the server retry window",async t=>{
  const get=t.mock.method(globalThis,"fetch",async()=>new Response(null,{status:503,headers:{"Retry-After":"120"}}));
  assert.equal((await fetchWithRetry("/list")).status,503);
  assert.equal(get.mock.callCount(),1);
});
