function wait(ms, signal) {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", cancel);
      resolve();
    }, ms);
    function cancel() {
      clearTimeout(timer);
      reject(signal.reason);
    }
    signal?.addEventListener("abort", cancel, { once: true });
  });
}

export async function fetchWithRetry(url, options = {}, maxRetries = 3) {
  // A lost response does not mean a write failed. Only replay reads.
  const retries = ["GET","HEAD"].includes((options.method || "GET").toUpperCase())
    ? Math.min(5, Math.max(0, Math.trunc(maxRetries) || 0)) : 0;
  const { signal } = options;
  for (let attempt = 0; ; attempt++) {
    signal?.throwIfAborted();
    const controller = new AbortController();
    const abort = () => controller.abort(signal.reason);
    signal?.addEventListener("abort", abort, { once: true });
    const timer = setTimeout(() => controller.abort(), 35000);
    try {
      const res = await fetch(url, { ...options, signal: controller.signal });
      if (res.headers.has("retry-after") || ![502,503,504].includes(res.status) || attempt >= retries) return res;
      await res.body?.cancel();
    } catch (error) {
      if (signal?.aborted || attempt >= retries) throw error;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
    }
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("mediavault:server-waking", {detail:{attempt,maxRetries:retries}}));
    }
    await wait(1500 * 2 ** attempt, signal);
  }
}
