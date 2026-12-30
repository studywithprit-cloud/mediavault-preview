import { APP_URL, API_URL } from "./config.js";

const authSection = document.getElementById("auth-section");
const appSection = document.getElementById("app-section");
const title = document.getElementById("title");
const episode = document.getElementById("episode");
const time = document.getElementById("time");
const continueBtn = document.getElementById("continue-btn");
const syncStatus = document.getElementById("sync-status");
const loginBtn = document.getElementById("login-btn");
const authError = document.getElementById("auth-error");

let latestProgressUrl = "";

function showApp(user) {
  latestProgressUrl = "";
  authSection.hidden = true;
  appSection.hidden = false;
  document.getElementById("dashboard-btn").hidden = false;
  document.getElementById("logout-btn").hidden = false;
  document.getElementById("user-greeting").textContent = user?.username
    ? `Signed in as ${user.username}`
    : "Signed in to MediaVault";
  renderLocalProgress();
}

function showAuth() {
  latestProgressUrl = "";
  authSection.hidden = false;
  appSection.hidden = false;
  document.getElementById("user-greeting").textContent = "Local progress · sign in to sync";
  document.getElementById("dashboard-btn").hidden = true;
  document.getElementById("logout-btn").hidden = true;
  renderLocalProgress();
}

function formatDuration(seconds) {
  const totalMinutes = Math.floor(Math.max(0, Number(seconds) || 0) / 60);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  const remainder = Math.floor(Math.max(0, Number(seconds) || 0) % 60);
  if (hours) return `${hours}h ${minutes}m watched`;
  return `${minutes}m ${remainder}s watched`;
}

const retry = document.getElementById("retry-btn");
const recent = document.getElementById("recent");
let revision = 0;

async function renderLocalProgress() {
  const request = ++revision;
  const { user, token, expired, animeData } = await chrome.storage.local.get(["user","token","expired","animeData"]);
  const signedIn = token && user?._id;
  const key = "history:" + (signedIn || "guest");
  const history = (await chrome.storage.local.get(key))[key];
  if (request !== revision) return;
  const items = history?.recent || (!signedIn && animeData ? [animeData] : []);
  const pending = history?.pending.length || 0;
  const selected = recent.dataset.manual ? items.findIndex(item => item.url === latestProgressUrl) : 0;
  recent.replaceChildren(...items.map((item, i) =>
    new Option(item.animeTitle + " · " + item.episode, String(i))));
  recent.hidden = items.length < 2;
  recent.onchange = () => { recent.dataset.manual = "true"; display(items[Number(recent.value)]); };
  recent.selectedIndex = Math.max(0, selected);
  display(items[recent.selectedIndex]);
  retry.hidden = !signedIn || !pending;
  syncStatus.dataset.state = history?.state || "local";
  syncStatus.textContent = !signedIn
    ? expired ? "Session expired. Sign in again to retry your pending saves." : "Local only. Guest history stays on this device."
    : pending && history.state === "rejected" ? "Some progress was rejected. Play the title again to replace its local save."
    : pending ? pending + (pending === 1 ? " title" : " titles") + " waiting to sync. Saved on this device."
    : items.length ? "Progress synced to your account." : "Ready to sync.";
}

function display(item) {
  const hasProgress = Boolean(item?.url);
  title.textContent = item?.animeTitle || "Nothing playing yet";
  episode.textContent = item?.episode || "";
  time.textContent = hasProgress ? formatDuration(item.currentTime) : "";
  document.getElementById("empty-state").hidden = hasProgress;
  continueBtn.hidden = continueBtn.disabled = !hasProgress;
  latestProgressUrl = item?.url || "";
  const percent = item?.duration > 0 ? Math.min(100, item.currentTime / item.duration * 100) : 0;
  document.getElementById("progress-bar").style.width = percent + "%";
}

retry.onclick = async () => {
  retry.disabled = true;
  retry.textContent = "Syncing…";
  try {
    await chrome.runtime.sendMessage({type:"RETRY_SYNC"});
    await renderLocalProgress();
  } catch {
    syncStatus.textContent = "Reopen MediaVault to retry sync.";
  } finally {
    retry.disabled = false;
    retry.textContent = "Retry sync";
  }
};

document.getElementById("login-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  authError.textContent = "";
  loginBtn.disabled = true;
  loginBtn.textContent = "Signing in…";

  const email = document.getElementById("email").value.trim();
  const password = document.getElementById("password").value;
  try {
    const response = await fetch(`${API_URL}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
      signal: AbortSignal.timeout(45000)
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.message || "Could not sign in. Please try again.");
    if (!data.token) throw new Error("The server did not return a sign-in token.");

    const user = {
      _id: data._id,
      username: data.username,
      email: data.email
    };
    if (!user._id) throw new Error("Missing account details. Please retry.");
    await chrome.storage.local.set({ token: data.token, user, expired: false });
    event.target.reset();
    chrome.runtime.sendMessage({ type: "RETRY_SYNC" }).catch(() => {});
    showApp(user);
  } catch (error) {
    authError.textContent = error.name === "TimeoutError" || error instanceof TypeError
      ? "Could not reach MediaVault. Check your connection and retry in a minute." : error.message;
  } finally {
    loginBtn.disabled = false;
    loginBtn.textContent = "Sign in";
  }
});

document.getElementById("register-link").addEventListener("click", () => {
  chrome.tabs.create({ url: `${APP_URL}/register.html` });
});

document.getElementById("dashboard-btn").addEventListener("click", () => {
  chrome.tabs.create({ url: APP_URL });
});

continueBtn.addEventListener("click", () => {
  try {
    const url = new URL(latestProgressUrl);
    if (url.protocol !== "https:" || !globalThis.findSupportedSite(url.hostname)) throw new Error();
    chrome.tabs.create({ url: url.href });
  } catch {
    syncStatus.textContent = "This saved video link is no longer available.";
  }
});

document.getElementById("logout-btn").addEventListener("click", async () => {
  await chrome.storage.local.remove(["token", "user"]);
  await chrome.storage.local.set({
    expired: false
  });
  showAuth();
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== "local") return;
  if (changes.token || changes.user) {
    if (changes.token?.newValue && changes.user?.newValue) showApp(changes.user.newValue);
    else if (changes.token?.newValue === undefined) showAuth();
  }
  if (changes.expired || Object.keys(changes).some(k => k.startsWith("history:"))) renderLocalProgress();
});

chrome.storage.local.get(["token", "user"], ({ token, user }) => {
  if (token && user) showApp(user);
  else showAuth();
});
