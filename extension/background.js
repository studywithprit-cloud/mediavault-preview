import { API_URL } from "./config.js";
import "./sites.js";

const store = chrome.storage.local;
// Serialise local edits separately so a slow network never blocks local saves.
let writes = Promise.resolve();
function edit(fn) {
  const task = writes.then(fn);
  writes = task.catch(() => {});
  return task;
}

function validLink(value) {
  try {
    const u = new URL(value);
    return u.protocol === "https:" && !u.username && !u.password &&
      !!globalThis.findSupportedSite(u.hostname);
  } catch { return false; }
}

function normalize(input) {
  if (!input || !validLink(input.url) || input.url.length > 2048) return null;
  const { animeTitle, episode, currentTime, duration, url } = input;
  if (typeof animeTitle !== "string" || !animeTitle.trim() || animeTitle.length > 250 ||
      typeof episode !== "string" || !episode.trim() || episode.length > 160 ||
      ![currentTime, duration].every(n => Number.isFinite(n) && n >= 0 && n <= 86400)) return null;
  return { animeTitle: animeTitle.trim(), episode: episode.trim(), currentTime, duration, url: playbackUrl(url), type: "Anime", updatedAt: new Date().toISOString() };
}

async function session() {
  const { token, user } = await store.get(["token", "user"]);
  const id = token && user?._id;
  return { key: id ? "history:" + id : "history:guest", token: id ? token : null };
}

async function read(key) {
  const data = await store.get([key, "animeData"]);
  if (data[key]) return data[key];
  // Pre-upgrade records never carried an account ID. Keep them device-only.
  const legacy = key === "history:guest" && normalize(data.animeData);
  return { recent: legacy ? [legacy] : [], pending: [], state: "local" };
}

const jobs = new Map();
function drain(account) {
  if (jobs.has(account.key)) return jobs.get(account.key);
  const task = sync(account).finally(() => jobs.delete(account.key));
  jobs.set(account.key, task);
  return task;
}

async function sync({ key, token }) {
  const rejected = new Set();
  while (token && (await session()).token === token) {
    const item = (await read(key)).pending.find(entry => !rejected.has(entry.animeTitle));
    if (!item) return;
    let status = 0;
    try {
      const response = await fetch(API_URL + "/api/progress/save", {
        method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
        body: JSON.stringify({ ...item, url: playbackUrl(item.url) }), signal: AbortSignal.timeout(24000)
      });
      status = response.status;
    } catch { /* A later save or explicit retry will restart this queue. */ }
    // A permanently invalid record should not block other titles in this pass.
    const invalid = [400, 413, 422].includes(status);
    if (invalid) rejected.add(item.animeTitle);
    const again = await edit(async () => {
      if ((await session()).token !== token) return false;
      if (status === 401 || status === 403) {
        await store.remove(["token", "user"]);
        await store.set({ expired: true });
        return false;
      }
      const history = await read(key);
      const ok = status >= 200 && status < 300;
      if (ok) history.pending = history.pending.filter(p =>
        p.animeTitle !== item.animeTitle || p.updatedAt !== item.updatedAt ||
        p.currentTime !== item.currentTime || p.episode !== item.episode || p.url !== item.url || p.duration !== item.duration);
      history.state = !ok && !invalid ? "offline"
        : !history.pending.length ? "synced"
        : history.pending.some(p => rejected.has(p.animeTitle)) ? "rejected" : "saving";
      await store.set({ [key]: history });
      return ok || invalid;
    });
    if (!again) return;
  }
}

async function handle(message, sender) {
  const account = await session();
  const { key, token } = account;
  if (message.type === "RETRY_SYNC") {
    if (sender.url !== chrome.runtime.getURL("popup.html") || !token) return { ok: false };
  } else {
    const data = normalize(message.data);
    if (!validLink(sender.url) || !data) return { ok: false };
    await edit(async () => {
      const history = await read(key);
      history.recent = [data, ...history.recent.filter(p => p.url !== data.url ||
        p.episode !== data.episode)].slice(0, 20);
      if (token) {
        // The API stores one position per title. Newer episodes supersede older ones.
        history.pending = [...history.pending.filter(p => p.animeTitle !== data.animeTitle), data];
        history.state = "saving";
      }
      await store.set({ [key]: history });
    });
  }
  if (token) await drain(account);
  return { ok: true };
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (!["SAVE_ANIME", "RETRY_SYNC"].includes(message?.type)) return false;
  handle(message, sender).then(reply, () => reply({ ok: false }));
  return true;
});