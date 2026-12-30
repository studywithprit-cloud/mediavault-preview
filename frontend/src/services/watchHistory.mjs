function sameTitle(first, second) {
  return first.animeTitle === second.animeTitle && first.type === second.type;
}

function apply(items, operation) {
  if (operation.method === "DELETE") return items.filter(item => item._id !== operation.id);
  const current = items.find(item => item._id === operation.id);
  const projected = { ...current, ...operation.payload, _id: operation.id, updatedAt: operation.updatedAt };
  return [projected, ...items.filter(item => item._id !== operation.id)];
}

export function createWatchHistory({ storage, account, origin, request, online, uuid, lock }) {
  const key = "mediavault:watch-history:v1:" + encodeURIComponent(origin) + ":" + encodeURIComponent(account);
  let serial = Promise.resolve();

  function read() {
    const raw = storage.getItem(key);
    if (raw === null) return { items: [], queue: [], cached: false, blocked: "" };
    const state = JSON.parse(raw);
    if (!Array.isArray(state.items) || !Array.isArray(state.queue)) throw new Error("The local watch history could not be read.");
    return state;
  }

  function write(state) {
    try {
      storage.setItem(key, JSON.stringify(state));
    } catch {
      throw new Error("The browser could not save this change locally. Check site storage and try again.");
    }
  }

  function run(task) {
    const next = serial.then(() => lock ? lock(key, task) : task());
    serial = next.catch(() => {});
    return next;
  }

  function snapshot(state, unavailable = false) {
    return {
      items: state.queue.reduce(apply, state.items),
      pending: state.queue.length,
      blocked: state.blocked,
      cached: state.cached,
      unavailable
    };
  }

  async function flush(state, immediateId) {
    if (!online()) return false;
    while (state.queue.length) {
      const operation = state.queue[0];
      const suffix = operation.method === "POST" ? "save" : encodeURIComponent(operation.id);
      let result;
      try {
        result = await request("/api/progress/" + suffix, operation.method, operation.payload);
      } catch {
        return false;
      }

      const { status, data } = result;
      if ([401, 403, 408, 429].includes(status) || status >= 500) return false;
      if ((status < 200 || status >= 300) && !(status === 404 && operation.method === "DELETE")) {
        const message = data?.message || "The server rejected a watch-history change.";
        if (immediateId === operation.mutation) {
          state.queue.shift();
          state.blocked = "";
          write(state);
          throw new Error(message);
        }
        state.blocked = message;
        write(state);
        return false;
      }

      if (operation.method !== "DELETE" && !data?.progress?._id) return false;
      state.queue.shift();
      state.blocked = "";
      if (operation.method === "DELETE") {
        state.items = state.items.filter(item => item._id !== operation.id);
      } else {
        const saved = data.progress;
        state.items = [saved, ...state.items.filter(item => item._id !== saved._id && item._id !== operation.id)];
        for (const next of state.queue) if (next.id === operation.id) next.id = saved._id;
      }
      write(state);
    }
    return true;
  }

  function refresh() {
    return run(async () => {
      const state = read();
      const flushed = await flush(state);
      if (!flushed) return snapshot(state, true);
      let result;
      try {
        result = await request("/api/progress", "GET");
      } catch {
        return snapshot(state, true);
      }
      if (result.status !== 200 || !Array.isArray(result.data)) return snapshot(state, true);
      state.items = result.data;
      state.cached = true;
      write(state);
      return snapshot(state);
    });
  }

  function change(method, id, payload) {
    return run(async () => {
      const state = read();
      if (method === "POST") {
        const duplicate = state.queue.reduce(apply, state.items).find(item => sameTitle(item, payload));
        if (duplicate) {
          method = "PATCH";
          id = duplicate._id;
        } else {
          id = "local-" + uuid();
        }
      }
      if (method === "DELETE" && !state.queue.some(operation => operation.id === id) && !state.items.some(item => item._id === id)) {
        throw new Error("This title is no longer in the local library.");
      }
      const mutation = uuid();
      const operation = { mutation, method, id, payload, updatedAt: new Date().toISOString() };
      state.queue.push(operation);
      write(state);
      await flush(state, mutation);
      return snapshot(state);
    });
  }

  function discardBlocked() {
    return run(() => {
      const state = read();
      if (!state.blocked) return snapshot(state);
      const removed = state.queue.shift();
      if (removed?.method === "POST") state.queue = state.queue.filter(op => op.id !== removed.id);
      state.blocked = "";
      write(state);
      return snapshot(state);
    });
  }

  return { refresh, change, discardBlocked, current: () => snapshot(read()) };
}
