import axios from "axios";
import { io } from "socket.io-client";

import config from "./config";
import "./style.css";
import "./performance.css";
import "./redesign.css";
import "./polish.css";
import { themes, applyTheme as setTheme, initThemePicker } from "./services/theme.js";
import {
  fetchWithAuth,
  initNavAuth,
  getToken,
  getUser
} from "./services/api";
import { initAvatarPicker } from "./services/avatarPicker.js";
import { registerOfflineShell } from "./services/offlineShell.js";
import { createWatchHistory } from "./services/watchHistory.mjs";
import { parseListExport } from "./services/listImport.js";

initNavAuth();
initAvatarPicker();
registerOfflineShell();
const isPublicPreview = !getToken();
const watchAccount = getUser()?._id;
const watchHistory = watchAccount && !isPublicPreview ? createWatchHistory({
  storage: localStorage,
  account: watchAccount,
  origin: config.API_URL,
  online: () => navigator.onLine,
  uuid: () => crypto.randomUUID(),
  lock: navigator.locks ? (key, task) => navigator.locks.request(key, task) : null,
  request: async (path, method, payload) => {
    const token = getToken();
    if (!token || getUser()?._id !== watchAccount) throw new Error("The active account changed.");
    const headers = { Authorization: `Bearer ${token}` };
    if (payload) headers["Content-Type"] = "application/json";
    const response = await fetch(config.API_URL + path, {
      method,
      headers,
      body: payload ? JSON.stringify(payload) : undefined,
      signal: AbortSignal.timeout(6500)
    });
    return { status: response.status, data: await response.json().catch(() => null) };
  }
}) : null;

function showWatchSync({ pending, blocked, unavailable }) {
  const panel = document.getElementById("watch-sync");
  panel.hidden = !pending && !unavailable;
  document.getElementById("watch-sync-discard").hidden = !blocked;
  document.getElementById("watch-sync-message").textContent = blocked
    ? `Sync paused. ${blocked}`
    : pending
      ? `${pending} watch-history change${pending === 1 ? "" : "s"} waiting to sync. Saved in this browser.`
      : "Showing the watch history saved in this browser. Reconnect to refresh it.";
}

async function changeWatchHistory(method, id, payload) {
  if (!watchHistory) throw new Error("Please sign in again to change your watch history.");
  showWatchSync(await watchHistory.change(method, id, payload));
}

document.getElementById("watch-sync-retry")?.addEventListener("click", loadAnime);
document.getElementById("watch-sync-discard")?.addEventListener("click", async () => {
  if (!watchHistory || !window.confirm("Discard the blocked local change? Changes that depend on an unsaved title will also be discarded.")) return;
  try {
    showWatchSync(await watchHistory.discardBlocked());
    await loadAnime();
  } catch (error) {
    document.getElementById("watch-sync-message").textContent = error.message;
  }
});

if (watchHistory) {
  window.addEventListener("online", loadAnime);
  window.addEventListener("storage", event => {
    if ((event.key === "token" || event.key === "user" || event.key === null) &&
        (!getToken() || getUser()?._id !== watchAccount)) window.location.reload();
  });
  window.setInterval(() => {
    if (!navigator.onLine || document.hidden) return;
    try {
      const { pending, blocked } = watchHistory.current();
      if (pending && !blocked) loadAnime();
    } catch {
      // The sync panel reports storage failures when the user next requests a load.
    }
  }, 30_000);
}

function syncSectionNavigation() {
  const currentHash = window.location.hash || "#home";
  document.querySelectorAll('.nav-links .nav-item[href^="#"]').forEach((link) => {
    const current = link.getAttribute("href") === currentHash;
    link.classList.toggle("active", current);
    if (current) link.setAttribute("aria-current", "location");
    else link.removeAttribute("aria-current");
  });
}

syncSectionNavigation();
window.addEventListener("hashchange", syncSectionNavigation);

const socket = getToken() ? io(config.API_URL, { auth: { token: getToken() } }) : null;

const animeList = document.getElementById("anime-list");
const searchInput = document.getElementById("search");
const loader = document.getElementById("loader");
const errorMessage = document.getElementById("error-message");
const modal = document.getElementById("modal");
const modalBody = document.getElementById("modal-body");
const closeModal = document.getElementById("close-modal");
const filterButtons = document.querySelectorAll(".filter-btn");
const heroPanel = document.querySelector(".hero-panel");
const heroBackgroundFront = document.querySelector(".hero-background-front");
const heroBackgroundBack = document.querySelector(".hero-background-back");
const heroOverlay = document.querySelector(".hero-overlay");
const featuredTitle = document.getElementById("featured-title");
const featuredDesc = document.getElementById("featured-desc");
const featuredCategory = document.getElementById("featured-category");
const featuredRating = document.getElementById("featured-rating");
const featuredDuration = document.getElementById("featured-duration");
const featuredEpisodes = document.getElementById("featured-episodes");
const featuredImdb = document.getElementById("featured-imdb");
const featuredStatus = document.getElementById("featured-status");
const featuredStatusLabel = document.getElementById("featured-status-label");
const featuredGenres = document.getElementById("featured-genres");
const featuredStudio = document.getElementById("featured-studio");
const featuredButton = document.getElementById("featured-button");
const heroTag = featuredCategory;
const heroPosterImg = document.querySelector(".hero-poster-img");
const heroPoster = document.getElementById("hero-poster");
const bookmarkButton = document.getElementById("bookmark-btn");
const trailerButton = document.getElementById("trailer-btn");
const quickCards = document.querySelectorAll(".quick-card");
const navbar = document.querySelector(".navbar");
const weatherIcon = document.querySelector(".weather-icon");
const weatherTemp = document.querySelector(".weather-temp");
const weatherDesc = document.querySelector(".weather-desc");
const statusText = document.getElementById("system-status");
const storageText = document.getElementById("storage-used");
const activityText = document.getElementById("recent-activity");
const mediaFormDialog = document.getElementById("media-form-dialog");
const mediaForm = document.getElementById("media-form");
const mediaFormError = document.getElementById("media-form-error");
let editingMediaId = null;
let activeTypeFilter = "All";
let modalOpener = null;

let allAnime = [];
let searchDebounceTimer = null;
let animeLoadPromise = null;
let animeReloadRequested = false;
const animeDetailsCache = new Map();
let scrollRafId = null;
let heroParallaxFrame = null;
let heroParallaxX = 0;
let heroParallaxY = 0;
let featuredRotationTimer = null;
let quoteRotationTimer = null;
let clockTimer = null;
const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
const isLowEndDevice = (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 4) || (navigator.deviceMemory && navigator.deviceMemory <= 4);
const shouldReduceMotion = reducedMotionQuery.matches || isLowEndDevice;
let revealObserver = null;

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character]);
}

function openMediaEditor(media = null) {
  if (isPublicPreview) {
    window.location.href = "/register.html";
    return;
  }
  if (!mediaFormDialog || !mediaForm) return;
  editingMediaId = media?._id || null;
  document.getElementById("media-form-title").textContent = media ? "Edit title" : "Add a title";
  document.getElementById("media-form-submit").textContent = media ? "Save changes" : "Save title";
  document.getElementById("media-title").value = media?.animeTitle || "";
  document.getElementById("media-type").value = media?.type || "Anime";
  document.getElementById("media-episode").value = media?.episode || "Episode 1";
  document.getElementById("media-current-time").value = media?.currentTime || 0;
  document.getElementById("media-duration").value = media?.duration || 0;
  document.getElementById("media-url").value = media?.url || "";
  document.getElementById("media-status").value = media?.status || "Watching";
  document.getElementById("media-rating").value = media?.rating ?? "";
  document.getElementById("media-genres").value = (media?.genres || []).join(", ");
  document.getElementById("media-year").value = media?.releaseYear || "";
  document.getElementById("media-format").value = media?.format || "";
  document.getElementById("media-synopsis").value = media?.synopsis || "";
  document.getElementById("media-notes").value = media?.notes || "";
  document.getElementById("media-favorite").checked = Boolean(media?.favorite);
  mediaFormError.textContent = "";
  mediaFormDialog.showModal();
  document.getElementById("media-title").focus();
}

function enablePosterFallback(container) {
  container.querySelectorAll("img").forEach((image) => {
    image.addEventListener("error", () => {
      image.src = "/poster-fallback.svg";
    }, { once: true });
  });
}

function initRevealObserver() {
  if (revealObserver || shouldReduceMotion) {
    document.querySelectorAll(".reveal").forEach((element) => element.classList.add("is-visible"));
    return;
  }

  if (!("IntersectionObserver" in window)) {
    document.querySelectorAll(".reveal").forEach((element) => element.classList.add("is-visible"));
    return;
  }

  revealObserver = new IntersectionObserver((entries, observer) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) {
        entry.target.classList.add("is-visible");
        observer.unobserve(entry.target);
      }
    });
  }, {
    rootMargin: "90px 0px 90px 0px",
    threshold: 0.12
  });

  document.querySelectorAll(".reveal").forEach((element) => revealObserver.observe(element));
}

function observeRevealElement(element) {
  if (!element) return;
  element.classList.add("reveal");
  if (shouldReduceMotion) {
    element.classList.add("is-visible");
    return;
  }
  if (revealObserver) {
    revealObserver.observe(element);
  }
}

function formatTimeAgo(dateString) {
  if (!dateString) {
    return "Unknown";
  }

  const seconds = Math.floor((Date.now() - new Date(dateString)) / 1000);

  if (seconds < 60) {
    return "Just now";
  }

  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) {
    return `${minutes} min${minutes === 1 ? "" : "s"} ago`;
  }

  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  }

  const days = Math.floor(hours / 24);
  if (days === 1) {
    return "Yesterday";
  }
  if (days < 7) {
    return `${days} days ago`;
  }

  return new Date(dateString).toLocaleDateString();
}

function formatTimecode(seconds) {
  const total = Math.max(0, Math.floor(seconds || 0));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

function getPercentWatched(anime) {
  return Math.floor(
    Math.min(((anime.currentTime || 0) / (anime.duration || 1)) * 100, 100)
  );
}

function toLocalDateString(dateInput) {
  if (!dateInput) return "";
  const d = new Date(dateInput);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const anilistQueue = [];
let activeAnilistRequests = 0;
const MAX_CONCURRENT_ANILIST = 3;

function enqueueAnilistRequest(fn) {
  return new Promise((resolve, reject) => {
    anilistQueue.push({ fn, resolve, reject });
    processAnilistQueue();
  });
}

function processAnilistQueue() {
  if (activeAnilistRequests >= MAX_CONCURRENT_ANILIST || anilistQueue.length === 0) return;
  const { fn, resolve, reject } = anilistQueue.shift();
  activeAnilistRequests++;
  fn()
    .then(resolve)
    .catch(reject)
    .finally(() => {
      activeAnilistRequests--;
      setTimeout(processAnilistQueue, 120);
    });
}

async function getAnimeDetails(title) {
  const cacheKey = String(title || "").trim();
  if (animeDetailsCache.has(cacheKey)) {
    return animeDetailsCache.get(cacheKey);
  }

  const detailsPromise = loadAnimeDetails(cacheKey);
  animeDetailsCache.set(cacheKey, detailsPromise);
  return detailsPromise;
}

async function loadAnimeDetails(title) {
  let cachedDetails = null;
  try {
    cachedDetails = localStorage.getItem(`details-${title}`);
  } catch {
    // Storage can be unavailable in private browsing; the in-memory cache still works.
  }
  if (cachedDetails) {
    try {
      const parsed = JSON.parse(cachedDetails);
      if (parsed?.providerId) return {...parsed, poster: "/poster-fallback.svg"};
    } catch (e) {
      // ignore cache parse error
    }
  }

  const fallback = {
    poster: "/poster-fallback.svg",
    genres: ["Action", "Fantasy"]
  };
  if (!navigator.onLine) return fallback;

  try {
    const query = `
      query ($search: String) {
        Media(search: $search, type: ANIME) {
          id
          seasonYear
          format
          description(asHtml: false)
          coverImage {
            large
          }
          genres
        }
      }
    `;

    const response = await enqueueAnilistRequest(() => axios.post("https://graphql.anilist.co", {
      query,
      variables: { search: title }
    }, { timeout: 8000 }));

    const media = response.data?.data?.Media;
    const details = {
      poster: fallback.poster,
      genres: media?.genres || fallback.genres,
      provider: "anilist",
      providerId: media?.id ? String(media.id) : "",
      releaseYear: media?.seasonYear || null,
      format: media?.format || "",
      synopsis: media?.description || ""
    };

    try {
      localStorage.setItem(`details-${title}`, JSON.stringify(details));
      localStorage.setItem(`poster-${title}`, details.poster);
    } catch {
      // Avoid failing the dashboard if the browser has disabled or filled storage.
    }

    return details;
  } catch (error) {
    return fallback;
  }
}

async function getAnimePoster(title) {
  const details = await getAnimeDetails(title);
  return details.poster;
}

function getEpisodeNumber(episodeStr) {
  if (!episodeStr) return 0;
  const epMatch = episodeStr.match(/EP\s*(\d+)/i);
  if (epMatch) {
    return parseInt(epMatch[1], 10);
  }
  const numMatch = episodeStr.match(/\d+/);
  if (numMatch) {
    return parseInt(numMatch[0], 10);
  }
  return 1;
}

function calculateCurrentStreak(data) {
  if (!data || !data.length) return 0;
  const dates = [...new Set(
    data
      .filter(anime => anime.updatedAt)
      .map(anime => toLocalDateString(anime.updatedAt))
      .filter(Boolean)
  )].sort((a, b) => b.localeCompare(a));

  if (dates.length === 0) return 0;

  const todayStr = toLocalDateString(new Date());
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  const yesterdayStr = toLocalDateString(yesterday);

  if (dates[0] !== todayStr && dates[0] !== yesterdayStr) {
    return 0;
  }

  let streak = 1;
  let current = new Date(dates[0] + 'T00:00:00');

  for (let i = 1; i < dates.length; i++) {
    const nextDate = new Date(dates[i] + 'T00:00:00');
    const diffDays = Math.round((current - nextDate) / (1000 * 60 * 60 * 24));

    if (diffDays === 1) {
      streak++;
      current = nextDate;
    } else if (diffDays > 1) {
      break;
    }
  }
  return streak;
}

function calculateFavoriteGenre(data) {
  if (!data || !data.length) return '—';
  const genreCounts = {};
  for (const anime of data) {
    let genres = Array.isArray(anime.genres) && anime.genres.length ? anime.genres : [];
    if (!genres.length && anime.animeTitle) {
      try {
        const cached = localStorage.getItem(`details-${anime.animeTitle}`);
        if (cached) {
          const parsed = JSON.parse(cached);
          if (Array.isArray(parsed?.genres) && parsed.genres.length) genres = parsed.genres;
        }
      } catch {}
    }
    for (const genre of genres) {
      genreCounts[genre] = (genreCounts[genre] || 0) + 1;
    }
  }
  let fav = '—';
  let maxCount = 0;
  for (const [genre, count] of Object.entries(genreCounts)) {
    if (count > maxCount) {
      maxCount = count;
      fav = genre;
    }
  }
  return fav;
}

function animateCounter(elementId, targetValue, suffix = "", duration = 1000) {
  const element = document.getElementById(elementId);
  if (!element) return;

  const startValue = 0;
  const isFloat = typeof targetValue === "number" && targetValue % 1 !== 0;
  const target = parseFloat(targetValue) || 0;

  if (target === 0) {
    element.innerText = "0" + suffix;
    return;
  }

  const startTime = performance.now();

  function update(currentTime) {
    const elapsed = currentTime - startTime;
    const progress = Math.min(elapsed / duration, 1);
    const easeProgress = progress * (2 - progress);
    const currentValue = startValue + easeProgress * (target - startValue);
    
    if (isFloat) {
      element.innerText = currentValue.toFixed(1) + suffix;
    } else {
      element.innerText = Math.floor(currentValue) + suffix;
    }

    if (progress < 1) {
      requestAnimationFrame(update);
    } else {
      if (isFloat) {
        element.innerText = target.toFixed(1) + suffix;
      } else {
        element.innerText = target + suffix;
      }
    }
  }

  requestAnimationFrame(update);
}

function animateWeeklyGoal(elementId, currentVal, targetGoal = 10, duration = 1000) {
  const element = document.getElementById(elementId);
  if (!element) return;

  const startTime = performance.now();
  function update(currentTime) {
    const elapsed = currentTime - startTime;
    const progress = Math.min(elapsed / duration, 1);
    const easeProgress = progress * (2 - progress);
    const current = Math.floor(easeProgress * currentVal);
    element.innerText = `${current} / ${targetGoal}`;
    if (progress < 1) {
      requestAnimationFrame(update);
    } else {
      element.innerText = `${currentVal} / ${targetGoal}`;
    }
  }
  requestAnimationFrame(update);
}

async function renderAnime(data) {
  if (data.length === 0) {
    const noMedia = allAnime.length === 0;
    animeList.innerHTML = `
      <div class="empty-state" role="status">
        <h2>${noMedia ? "Your library is ready" : "No titles match"}</h2>
        <p>${noMedia ? "Add a title to start your collection, or sync progress from the browser extension." : "Try another search or choose a different filter."}</p>
        ${noMedia ? '<button class="library-add-button" type="button" data-action="add-media">+ Add a title</button>' : '<button class="library-add-button" type="button" data-action="clear-library-filters">Clear filters</button>'}
      </div>
    `;
    animeList.querySelector('[data-action="add-media"]')?.addEventListener("click", () => openMediaEditor());
    animeList.querySelector('[data-action="clear-library-filters"]')?.addEventListener("click", () => {
      if (searchInput) searchInput.value = "";
      activeTypeFilter = "All";
      filterButtons.forEach((button) => {
        const active = button.textContent.trim() === "All";
        button.classList.toggle("active", active);
        button.setAttribute("aria-pressed", String(active));
      });
      refreshLibraryResults();
    });
    return;
  }

  const detailsResults = await Promise.all(data.map(async (anime) => {
    if (isPublicPreview) {
      const featured = featuredMedia.find((item) => item.title === anime.animeTitle);
      return { anime, details: { poster: featured?.poster || "", genres: featured?.genres || [], featured } };
    }
    if (anime.type === "Anime" && anime.provider !== "import") {
      return { anime, details: { ...(await getAnimeDetails(anime.animeTitle)), ...(anime.genres?.length ? { genres: anime.genres } : {}) } };
    }
    return { anime, details: { poster: "/poster-fallback.svg", genres: anime.genres || [] } };
  }));

  const fragment = document.createDocumentFragment();

  detailsResults.forEach(({ anime, details }) => {
    const poster = details.poster;
    const pct = getPercentWatched(anime);
    const runtimeStr = formatTimecode(anime.duration);

    const card = document.createElement("div");
    if (isPublicPreview) {
      const featured = details.featured || {};
      const category = featured.category === "Movie" ? "Film" : featured.category || anime.type;
      const score = featured.imdb ? `IMDb ${featured.imdb}` : "Curated pick";
      card.className = "preview-library-card reveal";
      card.dataset.category = category.toLowerCase().replace(/[^a-z]+/g, "-");
      card.tabIndex = 0;
      card.setAttribute("role", "button");
      card.setAttribute("aria-label", `Explore ${anime.animeTitle}`);
      card.innerHTML = `
        <div class="preview-poster-art">
          <span class="preview-poster-fallback" aria-hidden="true">${escapeHtml(category)}</span>
          ${poster ? `<img src="${escapeHtml(poster)}" class="preview-poster-image" alt="${escapeHtml(anime.animeTitle)} poster" loading="lazy" decoding="async">` : ""}
          <span class="preview-category-pill">${escapeHtml(category)}</span>
          <span class="preview-view-hint">View details <span aria-hidden="true">↗</span></span>
        </div>
        <div class="preview-card-content">
          <p class="preview-card-genres">${escapeHtml((featured.genres || []).slice(0, 3).join(" · "))}</p>
          <h3>${escapeHtml(anime.animeTitle)}</h3>
          <p class="preview-card-description">${escapeHtml(featured.desc || "Discover this curated pick in MediaVault.")}</p>
          <div class="preview-card-footer"><span>✦ ${escapeHtml(score)}</span><span>Explore title</span></div>
        </div>
      `;
      const posterImage = card.querySelector(".preview-poster-image");
      posterImage?.addEventListener("error", () => {
        posterImage.remove();
        card.querySelector(".preview-poster-art")?.classList.add("poster-missing");
      }, { once: true });
      card.addEventListener("click", () => {
        modalOpener = document.activeElement;
        modal.style.display = "flex";
        modalBody.innerHTML = `
          <div class="preview-detail">
            ${poster ? `<img src="${escapeHtml(poster)}" alt="${escapeHtml(anime.animeTitle)} poster" loading="lazy">` : ""}
            <div class="preview-detail-copy"><p class="preview-card-genres">${escapeHtml(category)}${featured.genres?.length ? ` · ${escapeHtml(featured.genres.join(" · "))}` : ""}</p>
              <h2>${escapeHtml(anime.animeTitle)}</h2><p>${escapeHtml(featured.desc || "Discover this curated pick in MediaVault.")}</p>
              <p class="preview-detail-rating">★ ${escapeHtml(featured.rating || "—")} <span>${escapeHtml(score)}</span></p>
              <a class="library-add-button" href="/register.html">Create an account to track it</a>
            </div>
          </div>`;
        const detailImage = modalBody.querySelector("img");
        detailImage?.addEventListener("error", () => detailImage.remove(), { once: true });
        closeModal.focus();
      });
      card.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          card.click();
        }
      });
      observeRevealElement(card);
      fragment.appendChild(card);
      return;
    }
    card.className = "history-card reveal";
    card.innerHTML = `
      <div class="history-card-media">
        <img src="${escapeHtml(poster)}" class="anime-cover" alt="${escapeHtml(anime.animeTitle)} poster" loading="lazy" decoding="async">
        <span class="history-card-badge">${isPublicPreview ? "PREVIEW" : `${pct}% watched`}</span>
        <div class="history-card-overlay"></div>
        ${isPublicPreview ? "" : `<button class="history-resume-btn" aria-label="Resume">
          <span>▶</span>
        </button>`}
        ${isPublicPreview ? "" : `<div class="history-card-context">
          <button class="history-card-context-btn" aria-label="More Options">⋮</button>
        </div>`}
      </div>

      <div class="history-card-body">
        <h3>${escapeHtml(anime.animeTitle)}</h3>
        <p class="history-card-meta">${escapeHtml(isPublicPreview ? "Sample title · preview only" : anime.episode)}</p>
        ${isPublicPreview ? "" : `<div class="library-card-tags"><span>${escapeHtml(anime.status || "Watching")}</span>${anime.rating !== null && anime.rating !== undefined ? `<span>★ ${escapeHtml(anime.rating)}/10</span>` : ""}${anime.favorite ? "<span>♥ Favorite</span>" : ""}</div>`}
        ${isPublicPreview ? "" : `<div class="history-card-progress">
          <div class="progress-container">
            <div class="progress-fill" style="width: ${pct}%;"></div>
          </div>
          <span class="continue-pct">${pct}%</span>
        </div>`}
        <div style="font-size: 10px; color: var(--text-muted); margin-top: 6px; display: flex; justify-content: space-between;">
          <span>${isPublicPreview ? "Demo title" : `Runtime: ${runtimeStr}`}</span>
          <span>${formatTimeAgo(anime.updatedAt)}</span>
        </div>
      </div>
    `;
    enablePosterFallback(card);

    card.addEventListener("click", () => {
      modalOpener = document.activeElement;
      modal.style.display = "flex";
      modalBody.innerHTML = `
        <div class="modal-detail-wrapper" style="display: flex; gap: 20px;">
          <img src="${escapeHtml(poster)}" alt="${escapeHtml(anime.animeTitle)} poster" style="width: 150px; border-radius: 12px; object-fit: cover;" loading="lazy" decoding="async">
          <div>
            <h1 style="font-family: var(--font-display); font-size: 28px; margin-bottom: 10px; color: var(--text);">${escapeHtml(anime.animeTitle)}</h1>
            <p style="font-family: var(--font-mono); color: var(--primary); margin-bottom: 8px;">${escapeHtml(anime.episode)}</p>
            <p style="font-size: 14px; margin-bottom: 8px; color: var(--text-muted);">Last Position: ${formatTimecode(anime.currentTime)} / ${formatTimecode(anime.duration)}</p>
            <div class="progress-container" style="height: 6px; margin: 12px 0;">
              <div class="progress-fill" style="width: ${pct}%; background: linear-gradient(90deg, var(--primary), var(--secondary));"></div>
            </div>
            <div style="display: flex; gap: 8px; margin-top: 15px; flex-wrap: wrap;">
              ${details.genres.map(g => `<span class="genre-chip" style="font-size: 11px; padding: 4px 8px;">${escapeHtml(g)}</span>`).join("")}
            </div>
          </div>
        </div>
      `;
      enablePosterFallback(modalBody);
      closeModal.focus();
    });

    observeRevealElement(card);

    const resumeBtn = card.querySelector(".history-resume-btn");
    resumeBtn?.addEventListener("click", (e) => {
      e.stopPropagation();
      if (anime.url) {
        window.open(anime.url, "_blank");
      }
    });

    const contextBtn = card.querySelector(".history-card-context-btn");
    contextBtn?.addEventListener("click", (e) => {
      e.stopPropagation();

      document.querySelectorAll(".context-dropdown-menu").forEach(el => el.remove());

      const dropdown = document.createElement("div");
      dropdown.className = "context-dropdown-menu glass-widget";
      dropdown.style.position = "absolute";
      dropdown.style.top = `${Math.max(12, Math.min(e.clientY, window.innerHeight - 190)) + window.scrollY}px`;
      dropdown.style.left = `${Math.max(12, Math.min(e.clientX, window.innerWidth - 190)) + window.scrollX}px`;
      dropdown.style.zIndex = "1000";
      dropdown.style.padding = "8px 0";
      dropdown.style.borderRadius = "12px";
      dropdown.style.background = "rgba(12, 14, 28, 0.95)";
      dropdown.style.border = "1px solid rgba(255, 255, 255, 0.1)";
      dropdown.style.boxShadow = "0 10px 30px rgba(0,0,0,0.6)";
      dropdown.style.backdropFilter = "blur(16px)";
      dropdown.style.minWidth = "160px";

      dropdown.setAttribute("role", "group");
      dropdown.setAttribute("aria-label", `Actions for ${anime.animeTitle}`);
      dropdown.innerHTML = `
        <button class="context-item" type="button" style="padding: 10px 16px; transition: background 0.2s; font-size: 13px;" data-action="resume">▶ Resume watch</button>
        <button class="context-item" type="button" style="padding: 10px 16px; transition: background 0.2s; font-size: 13px;" data-action="details">ℹ Show details</button>
        <button class="context-item" type="button" style="padding: 10px 16px; transition: background 0.2s; font-size: 13px;" data-action="edit">✎ Edit title</button>
        <button class="context-item" type="button" style="padding: 10px 16px; transition: background 0.2s; font-size: 13px;" data-action="delete">⌫ Remove title</button>
        <button class="context-item" type="button" style="padding: 10px 16px; transition: background 0.2s; font-size: 13px;" data-action="copy">🔗 Copy watch link</button>
      `;
      document.body.appendChild(dropdown);
      dropdown.querySelector("button")?.focus();

      const closeMenu = () => {
        dropdown.remove();
        document.removeEventListener("click", closeMenu);
        document.removeEventListener("keydown", onMenuKeydown);
        if (card.isConnected) contextBtn.focus();
      };
      const onMenuKeydown = (keyEvent) => {
        if (keyEvent.key === "Escape") closeMenu();
      };
      document.addEventListener("keydown", onMenuKeydown);

      dropdown.addEventListener("click", (itemEvent) => {
        itemEvent.stopPropagation();
        const action = itemEvent.target.dataset.action;
        if (action === "resume") {
          if (anime.url) window.open(anime.url, "_blank");
        } else if (action === "details") {
          card.click();
        } else if (action === "edit") {
          openMediaEditor(anime);
        } else if (action === "delete") {
          removeMedia(anime);
        } else if (action === "copy") {
          if (anime.url) {
            navigator.clipboard.writeText(anime.url).then(() => {
              alert("Watch link copied to clipboard!");
            });
          }
        }
        closeMenu();
      });

      setTimeout(() => document.addEventListener("click", closeMenu), 10);
    });

    fragment.appendChild(card);
  });

  requestAnimationFrame(() => {
    animeList.replaceChildren(fragment);
  });
}

async function renderContinueWatching() {
  const container = document.getElementById("continue-watching");
  if (!container) return;

  const recent = allAnime.filter((item) => Number(item.currentTime) > 0 || Number(item.duration) > 0).slice(0, 10);
  const detailsResults = await Promise.all(recent.map(async (anime) => {
    if (isPublicPreview) {
      const item = featuredMedia.find((featured) => featured.title === anime.animeTitle);
      return { anime, details: { poster: item?.poster || "/poster-fallback.svg" } };
    }
    return { anime, details: anime.type === "Anime" ? await getAnimeDetails(anime.animeTitle) : { poster: "/poster-fallback.svg" } };
  }));

  const fragment = document.createDocumentFragment();

  detailsResults.forEach(({ anime, details }) => {
    const poster = details.poster;
    const pct = getPercentWatched(anime);
    const runtimeStr = formatTimecode(anime.duration);

    const card = document.createElement("div");
    card.className = "continue-card";

    card.innerHTML = `
      <div class="continue-media">
        <img src="${escapeHtml(poster)}" alt="${escapeHtml(anime.animeTitle)} poster" loading="lazy" decoding="async" />
        <span class="continue-badge-ep">${escapeHtml(anime.episode)}</span>
        <div class="continue-play-overlay">
          <div class="play-btn-circle">▶</div>
        </div>
      </div>

      <div class="continue-info">
        <h3>${escapeHtml(anime.animeTitle)}</h3>
        <p class="continue-meta">Runtime: ${runtimeStr}</p>

        <div class="continue-progress-row">
          <div class="progress-container">
            <div class="progress-fill" style="width: ${pct}%;"></div>
          </div>
          <span class="continue-pct">${pct}%</span>
        </div>
        ${isPublicPreview ? '<a class="resume-btn" href="/register.html">Sign in to track</a>' : '<button class="resume-btn">▶ Resume</button>'}
      </div>
    `;
    enablePosterFallback(card);

    const resumeAction = (e) => {
      e.stopPropagation();
      if (anime.url) {
        window.open(anime.url, "_blank");
      }
    };

    card.addEventListener("click", resumeAction);
    const resumeBtn = card.querySelector(".resume-btn");
    if (resumeBtn && !isPublicPreview) {
      resumeBtn.addEventListener("click", resumeAction);
    }

    fragment.appendChild(card);
  });

  requestAnimationFrame(() => {
    container.replaceChildren(fragment);
  });

  const prevBtn = document.getElementById("carousel-prev");
  const nextBtn = document.getElementById("carousel-next");
  if (prevBtn && nextBtn && !container.dataset.scrollBound) {
    container.dataset.scrollBound = "true";
    prevBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      container.scrollBy({ left: -320, behavior: "smooth" });
    });
    nextBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      container.scrollBy({ left: 320, behavior: "smooth" });
    });

    container.addEventListener("wheel", (e) => {
      if (e.deltaY !== 0) {
        e.preventDefault();
        container.scrollLeft += e.deltaY;
      }
    }, { passive: false });
  }
}

async function loadAnime() {
  if (animeLoadPromise) {
    animeReloadRequested = true;
    return animeLoadPromise;
  }

  animeLoadPromise = loadAnimeData();
  try {
    await animeLoadPromise;
  } finally {
    animeLoadPromise = null;
    if (animeReloadRequested) {
      animeReloadRequested = false;
      loadAnime();
    }
  }
}

function getFilteredLibrary() {
  const search = searchInput?.value.trim().toLowerCase() || "";
  const selectedStatus = document.getElementById("status-filter")?.value || "All statuses";
  const filtered = allAnime.filter((anime) => {
    const matchesType = activeTypeFilter === "All" || (anime.type || "Anime") === activeTypeFilter;
    const matchesStatus = selectedStatus === "All statuses" || (anime.status || "Watching") === selectedStatus;
    const matchesSearch = !search ||
      String(anime.animeTitle || "").toLowerCase().includes(search) ||
      String(anime.type || "").toLowerCase().includes(search);
    return matchesType && matchesStatus && matchesSearch;
  });
  const sort = document.getElementById("library-sort")?.value || "updated";
  if (sort === "rating") filtered.sort((a, b) => (b.rating ?? -1) - (a.rating ?? -1));
  if (sort === "title") filtered.sort((a, b) => a.animeTitle.localeCompare(b.animeTitle));
  return filtered;
}

function refreshLibraryResults() {
  return renderAnime(getFilteredLibrary());
}

async function loadRecommendations({ ai = false, query = "" } = {}) {
  const container = document.getElementById("recommendations-list");
  if (!container) return;
  const status = document.getElementById("recommendation-status");
  const askButton = document.getElementById("ask-recommendations");
  if (askButton) askButton.disabled = ai;
  if (status) status.textContent = ai ? "Finding thoughtful matches…" : "";
  try {
    const response = await fetchWithAuth(`${config.API_URL}/api/recommendations${ai ? "/ai" : ""}`, ai ? {
      method: "POST", body: JSON.stringify({ query })
    } : undefined);
    if (!response.ok) throw new Error("Recommendations are unavailable.");
    const { recommendations = [], method, message } = await response.json();
    if (status) status.textContent = message || (method === "ai" ? "AI matched these picks to your library and request." : "Ranked from your genres, formats, ratings, and favorites.");
    const posterResults = await Promise.all(recommendations.map(async (item) => {
      if (item.type === "Anime") return (await getAnimeDetails(item.title)).poster;
      return featuredMedia.find((featured) => featured.title.toLowerCase() === item.title.toLowerCase() || featured.title.toLowerCase().replace(/^the /, "") === item.title.toLowerCase().replace(/^the /, ""))?.poster || "/poster-fallback.svg";
    }));
    container.innerHTML = recommendations.length ? recommendations.map((item, index) => `
      <article class="recommendation-card">
        <img class="recommendation-poster" src="${escapeHtml(posterResults[index])}" alt="${escapeHtml(item.title)} poster" loading="lazy" decoding="async">
        <div class="recommendation-copy">
          <div class="recommendation-meta"><span>${escapeHtml(item.type)}</span><span>${escapeHtml(item.year)}</span><span class="recommendation-rating">★ ${escapeHtml(item.rating)}</span></div>
          <h4>${escapeHtml(item.title)}</h4>
          <p>${escapeHtml(item.reason)}</p>
          <small>${escapeHtml(item.genres.join(" · "))}</small>
        </div>
        <div class="recommendation-actions"><button type="button" data-rec-add="${escapeHtml(item.id)}">Add to plan</button><button type="button" data-rec-hide="${escapeHtml(item.id)}" aria-label="Hide ${escapeHtml(item.title)}">Hide</button></div>
      </article>`).join("") : '<p>We need a little more library activity to find fresh picks.</p>';
    container.querySelectorAll("[data-rec-add]").forEach((button) => button.addEventListener("click", async () => {
      const item = recommendations.find((entry) => entry.id === button.dataset.recAdd);
      if (!item) return;
      try {
        await changeWatchHistory("POST", null, { animeTitle: item.title, type: item.type, episode: item.type === "Movies" ? "Movie" : "Episode 1", status: "Plan to watch", provider: item.id.split(":")[0], providerId: item.id, genres: item.genres, releaseYear: item.year, format: item.type, synopsis: item.synopsis });
        await loadAnime();
      } catch (error) { errorMessage.textContent = error.message; errorMessage.style.display = "block"; }
    }));
    enablePosterFallback(container);
    container.querySelectorAll("[data-rec-hide]").forEach((button) => button.addEventListener("click", async () => {
      const response = await fetchWithAuth(`${config.API_URL}/api/recommendations/dismiss`, { method: "POST", body: JSON.stringify({ providerId: button.dataset.recHide }) });
      if (response.ok) loadRecommendations();
    }));
  } catch {
    container.innerHTML = '<p>Recommendations will appear when the API is available.</p>';
    if (status) status.textContent = "Could not load recommendations. Check your connection and try again.";
  } finally {
    if (askButton) askButton.disabled = false;
  }
}

document.getElementById("refresh-recommendations")?.addEventListener("click", loadRecommendations);
document.getElementById("ai-recommendation-form")?.addEventListener("submit", (event) => {
  event.preventDefault();
  const query = document.getElementById("recommendation-query")?.value.trim() || "";
  loadRecommendations({ ai: true, query });
});

async function removeMedia(media) {
  if (!media?._id || !window.confirm(`Remove “${media.animeTitle}” from your library?`)) return;
  try {
    await changeWatchHistory("DELETE", media._id);
    await loadAnime();
  } catch (error) {
    errorMessage.textContent = error.message || "Could not remove this title. Check your connection and try again.";
    errorMessage.style.display = "block";
  }
}

async function loadAnimeData() {
  loader.style.display = "flex";
  errorMessage.style.display = "none";

  let data = [];
  let syncUnavailable = false;

  if (isPublicPreview) {
    data = featuredMedia.map((item) => ({
      animeTitle: item.title,
      type: item.category === "Movie" ? "Movies" : item.category,
      episode: item.episodes,
      currentTime: 0,
      duration: 0,
      updatedAt: "",
      status: "Plan to watch",
      genres: item.genres
    }));
  } else {
    try {
      if (!watchHistory) throw new Error("Sign in again to load your watch history.");
      const sync = await watchHistory.refresh();
      syncUnavailable = sync.unavailable;
      showWatchSync(sync);
      if (sync.unavailable && !sync.cached && !sync.pending && !sync.items.length) {
        throw new Error("No watch history has been saved in this browser yet.");
      }
      data = sync.items;
    } catch (error) {
      console.error(error);
      loader.style.display = "none";
      errorMessage.style.display = "block";
      errorMessage.replaceChildren();
      const message = document.createElement("p");
      message.textContent = error.message || "MediaVault could not load your watch history.";
      const retryButton = document.createElement("button");
      retryButton.type = "button";
      retryButton.className = "library-add-button";
      retryButton.textContent = "Try again";
      retryButton.addEventListener("click", loadAnime);
      errorMessage.append(message, retryButton);
      return;
    }
  }

  allAnime = data
    .map(anime => ({ ...anime, type: anime.type || "Anime" }))
    .sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));

  refreshWatchHistory();
  await updateFeatured();

  const totalAnime = allAnime.length;
  const playbackItems = allAnime.filter((item) => Number(item.currentTime) > 0 || Number(item.duration) > 0);
  const episodeTitles = allAnime.filter((item) => ["Anime", "TV", "K-Drama"].includes(item.type) && /\d+/.test(item.episode || ""));
  const totalHours = parseFloat((
    playbackItems.reduce((sum, anime) => sum + (anime.currentTime || 0), 0) / 3600
  ).toFixed(1));
  const totalEpisodes = episodeTitles.reduce((sum, anime) => sum + getEpisodeNumber(anime.episode), 0);
  const currentStreak = calculateCurrentStreak(playbackItems);
  const averageCompletion = parseFloat((playbackItems.length ? (
    playbackItems.reduce((sum, anime) => {
      const duration = anime.duration || 1;
      return sum + Math.min(((anime.currentTime || 0) / duration) * 100, 100);
    }, 0) / playbackItems.length
  ) : 0).toFixed(1));

  const oneWeekAgo = new Date();
  oneWeekAgo.setDate(oneWeekAgo.getDate() - 7);
  const weeklyGoalVal = playbackItems.filter(item => {
    if (!item.updatedAt) return false;
    return new Date(item.updatedAt) >= oneWeekAgo;
  }).length;

  animateCounter("anime-count", totalAnime);
  animateCounter("hours-watched", totalHours);
  animateCounter("total-episodes", totalEpisodes);
  animateCounter("streak-count", currentStreak);
  document.getElementById("current-streak")?.replaceChildren(String(currentStreak));
  animateCounter("completion-pct", averageCompletion, "%");
  animateWeeklyGoal("weekly-goal", weeklyGoalVal, 10);

  const goalFill = document.getElementById("goal-bar-fill");
  const goalText = document.getElementById("watch-goal");
  if (goalFill && goalText) {
    const monthlyGoal = 100;
    goalFill.style.width = `${Math.min((totalEpisodes / monthlyGoal) * 100, 100)}%`;
    goalText.textContent = `${totalEpisodes} / ${monthlyGoal} episodes`;
  }

  const topAnime = [...playbackItems].sort((a, b) => b.currentTime - a.currentTime)[0];
  const topAnimeEl = document.getElementById("top-anime");
  if (topAnimeEl) {
    topAnimeEl.innerText = topAnime ? topAnime.animeTitle : "-";
  }

  const fav = calculateFavoriteGenre(allAnime);
  const favEl = document.getElementById('fav-genre');
  if (favEl) {
    favEl.innerText = fav;
  }

  await refreshLibraryResults();
  if (!isPublicPreview && !syncUnavailable) await loadRecommendations();
  await renderContinueWatching();

  loader.style.display = "none";
}

let reloadTimeout;

socket?.on("history-updated", () => {
  clearTimeout(reloadTimeout);
  reloadTimeout = setTimeout(loadAnime, 900);
});

if (searchInput) {
  searchInput.addEventListener("input", () => {
    clearTimeout(searchDebounceTimer);
    searchDebounceTimer = window.setTimeout(refreshLibraryResults, 120);
  });
}

document.getElementById("add-media-btn")?.addEventListener("click", () => openMediaEditor());
document.getElementById("mylist-btn")?.addEventListener("click", () => {
  if (isPublicPreview) window.location.href = "/register.html";
  else document.getElementById("anime-list")?.scrollIntoView({ behavior: "smooth" });
});
document.getElementById("status-filter")?.addEventListener("change", refreshLibraryResults);
document.getElementById("library-sort")?.addEventListener("change", refreshLibraryResults);
const listImportFile = document.getElementById("list-import-file");
const listImportSource = document.getElementById("list-import-source");
const listImportStatus = document.getElementById("list-import-status");
const listImportPreview = document.getElementById("list-import-preview");
const listImportSubmit = document.getElementById("list-import-submit");
const listImportForm = document.getElementById("list-import-form");
const listImportAuth = document.getElementById("list-import-auth");
let stagedListImport = [];
if (isPublicPreview) {
  if (listImportForm) listImportForm.hidden = true;
  if (listImportAuth) listImportAuth.hidden = false;
}

async function previewTrackerExport() {
  stagedListImport = [];
  listImportPreview?.replaceChildren();
  if (listImportPreview) listImportPreview.hidden = true;
  if (listImportSubmit) listImportSubmit.disabled = true;
  const file = listImportFile?.files?.[0];
  if (!file || !listImportStatus) return;
  listImportStatus.textContent = "Reading this file locally…";
  try {
    stagedListImport = await parseListExport(file, listImportSource?.value || "myanimelist");
    if (listImportPreview) {
      const items = stagedListImport.slice(0, 8).map((entry) => {
        const item = document.createElement("li");
        item.textContent = `${entry.animeTitle} · ${entry.type}`;
        return item;
      });
      listImportPreview.replaceChildren(...items);
      listImportPreview.hidden = false;
    }
    listImportStatus.textContent = `${stagedListImport.length} title${stagedListImport.length === 1 ? "" : "s"} ready. Previewing the first ${Math.min(stagedListImport.length, 8)}.`;
    if (listImportSubmit) listImportSubmit.disabled = false;
  } catch (error) {
    listImportStatus.textContent = error.message || "Could not read this list export.";
  }
}

listImportFile?.addEventListener("change", previewTrackerExport);
listImportSource?.addEventListener("change", () => { if (listImportFile?.files?.[0]) previewTrackerExport(); });
listImportSubmit?.addEventListener('click', async () => {
  if (!stagedListImport.length) return;
  listImportSubmit.disabled = true;
  const totalItems = stagedListImport.length;
  const chunkSize = 100;
  const totalBatches = Math.ceil(totalItems / chunkSize);
  let totalImported = 0;

  try {
    for (let batchIndex = 0; batchIndex < totalBatches; batchIndex++) {
      const start = batchIndex * chunkSize;
      const end = Math.min(start + chunkSize, totalItems);
      const batch = stagedListImport.slice(start, end);

      if (listImportStatus) {
        listImportStatus.textContent = `Importing batch ${batchIndex + 1} of ${totalBatches} (${start + 1}–${end} of ${totalItems})…`;
      }
      listImportSubmit.textContent = `Importing ${Math.round((end / totalItems) * 100)}%…`;

      const response = await fetchWithAuth(`${config.API_URL}/api/progress/import`, {
        method: 'POST',
        body: JSON.stringify({ items: batch })
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.message || `Failed to import batch ${batchIndex + 1}.`);
      totalImported += result.imported || batch.length;
    }

    stagedListImport = [];
    if (listImportFile) listImportFile.value = '';
    if (listImportPreview) { listImportPreview.replaceChildren(); listImportPreview.hidden = true; }
    if (listImportStatus) listImportStatus.textContent = `Successfully imported ${totalImported} title${totalImported === 1 ? '' : 's'} into your library!`;
    await loadAnime();
  } catch (error) {
    if (listImportStatus) listImportStatus.textContent = error.message || 'Import failed. Try again.';
  } finally {
    listImportSubmit.disabled = !stagedListImport.length;
    listImportSubmit.textContent = 'Import titles';
  }
});
document.getElementById("media-form-close")?.addEventListener("click", () => mediaFormDialog.close());
document.getElementById("media-form-cancel")?.addEventListener("click", () => mediaFormDialog.close());
mediaFormDialog?.addEventListener("click", (event) => {
  if (event.target === mediaFormDialog) mediaFormDialog.close();
});

mediaForm?.addEventListener("submit", async (event) => {
  event.preventDefault();
  mediaFormError.textContent = "";
  const submitButton = document.getElementById("media-form-submit");
  submitButton.disabled = true;
  submitButton.textContent = "Saving…";

  const payload = {
    animeTitle: document.getElementById("media-title").value.trim(),
    type: document.getElementById("media-type").value,
    episode: document.getElementById("media-episode").value.trim(),
    currentTime: Number(document.getElementById("media-current-time").value),
    duration: Number(document.getElementById("media-duration").value),
    url: document.getElementById("media-url").value.trim(),
    status: document.getElementById("media-status").value,
    rating: document.getElementById("media-rating").value === "" ? null : Number(document.getElementById("media-rating").value),
    genres: document.getElementById("media-genres").value.split(",").map((genre) => genre.trim()).filter(Boolean),
    releaseYear: document.getElementById("media-year").value ? Number(document.getElementById("media-year").value) : null,
    format: document.getElementById("media-format").value.trim(),
    synopsis: document.getElementById("media-synopsis").value.trim(),
    notes: document.getElementById("media-notes").value.trim(),
    favorite: document.getElementById("media-favorite").checked
  };

  try {
    if (payload.type === "Anime" && navigator.onLine) {
      const details = await getAnimeDetails(payload.animeTitle);
      payload.provider = details.provider || "anilist";
      payload.providerId = details.providerId || "";
      if (!payload.genres.length && details.genres) payload.genres = details.genres;
      payload.releaseYear ||= details.releaseYear || null;
      payload.format ||= details.format || "";
      payload.synopsis ||= details.synopsis || "";
    }
    await changeWatchHistory(editingMediaId ? "PATCH" : "POST", editingMediaId, payload);

    mediaFormDialog.close();
    mediaForm.reset();
    editingMediaId = null;
    await loadAnime();
  } catch (error) {
    mediaFormError.textContent = error.message || "Could not save this title. Check your connection and try again.";
  } finally {
    submitButton.disabled = false;
    submitButton.textContent = editingMediaId ? "Save changes" : "Save title";
  }
});

closeModal.addEventListener("click", () => {
  modal.style.display = "none";
  if (modalOpener?.isConnected) modalOpener.focus();
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && modal.style.display === "flex") {
    modal.style.display = "none";
    if (modalOpener?.isConnected) modalOpener.focus();
  }
});

modal.addEventListener("click", (event) => {
  if (event.target === modal) {
    modal.style.display = "none";
    if (modalOpener?.isConnected) modalOpener.focus();
  }
});

filterButtons.forEach(button => {
  button.addEventListener("click", async () => {
    activeTypeFilter = button.innerText.trim();
    filterButtons.forEach(btn => btn.classList.remove("active"));
    button.classList.add("active");
    filterButtons.forEach((btn) => btn.setAttribute("aria-pressed", String(btn === button)));
    await refreshLibraryResults();
  });
});

quickCards.forEach(card => {
  const filter = card.dataset.filter || card.textContent.trim();
  card.addEventListener("click", async () => {
    activeTypeFilter = filter;
    filterButtons.forEach(btn => btn.classList.remove("active"));
    const activeButton = Array.from(filterButtons).find(btn => btn.innerText === filter);
    if (activeButton) activeButton.classList.add("active");
    filterButtons.forEach((btn) => btn.setAttribute("aria-pressed", String(btn === activeButton)));
    await refreshLibraryResults();
  });
});

featuredButton?.addEventListener("click", () => {
  document.getElementById("continue-watching")?.scrollIntoView({
    behavior: "smooth"
  });
});

bookmarkButton?.addEventListener("click", () => {
  if (isPublicPreview) {
    window.location.href = "/register.html";
    return;
  }
  bookmarkButton.classList.toggle("is-bookmarked");
  bookmarkButton.setAttribute("aria-pressed", bookmarkButton.classList.contains("is-bookmarked") ? "true" : "false");
});

trailerButton?.addEventListener("click", () => {
  trailerButton.classList.add("is-playing");
  window.setTimeout(() => trailerButton.classList.remove("is-playing"), 320);
});

window.addEventListener("scroll", () => {
  if (!navbar) return;

  if (scrollRafId) return;

  scrollRafId = requestAnimationFrame(() => {
    navbar.classList.toggle("navbar-shrink", window.scrollY > 24);
    scrollRafId = null;
  });
}, { passive: true });

document
  .querySelectorAll(".terminal-grid button")
  .forEach(button => {
    button.onclick = () => {
      const command = button.textContent;

      if (command === "/watching") {
        document.getElementById("continue-watching")?.scrollIntoView({
          behavior: "smooth"
        });
      }

      if (command === "/stats") {
        window.location.href = "/stats.html";
      }

      if (command === "/library") {
        document.getElementById("anime-list")?.scrollIntoView({
          behavior: "smooth"
        });
      }

      if (command === "/random") {
        if (!allAnime.length) {
          return;
        }

        const random = allAnime[Math.floor(Math.random() * allAnime.length)];

        if (random.url) {
          window.open(random.url, "_blank");
        }
      }
    };
  });

/* =========================
   LIVE CLOCK
========================= */

function updateClock() {
  const now = new Date();

  const clock = document.getElementById("clock");
  const date = document.getElementById("date");

  if (!clock) return;

  clock.textContent = now.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit"
  });

  date.textContent = now.toLocaleDateString([], {
    weekday: "long",
    month: "long",
    day: "numeric"
  });
}


/* =========================
   DYNAMIC WALLPAPER SYSTEM
========================= */

const initialSavedTheme = localStorage.getItem("mediavault-theme");
if (initialSavedTheme && themes[initialSavedTheme]) setTheme(initialSavedTheme);
if (isPublicPreview) {
  const banner = document.getElementById("public-preview-banner");
  if (banner) banner.hidden = false;
  const userLabel = document.getElementById("profile-user");
  if (userLabel) userLabel.textContent = "Guest preview";
  const welcome = document.querySelector(".profile-widget h3");
  if (welcome) welcome.textContent = "Welcome";
  const libraryHeading = document.querySelector(".library-heading .section-title");
  if (libraryHeading) libraryHeading.textContent = "Explore the library";
  const libraryKicker = document.querySelector(".library-heading .section-kicker");
  if (libraryKicker) libraryKicker.textContent = "CURATED STARTER SHELF";
  if (libraryHeading && !document.querySelector(".preview-library-intro")) {
    const intro = document.createElement("p");
    intro.className = "preview-library-intro";
    intro.textContent = "A handpicked mix of films, series, anime, and K-dramas. Open any poster to explore it.";
    libraryHeading.after(intro);
  }
  const carouselHeading = document.querySelector("#continue-watching")?.closest(".continue-carousel-wrapper")?.previousElementSibling?.querySelector(".section-title");
  if (carouselHeading) carouselHeading.textContent = "Featured picks";
  const addButton = document.getElementById("add-media-btn");
  if (addButton) addButton.textContent = "Create your library";
  const libraryToolbar = document.querySelector(".library-toolbar");
  if (libraryToolbar) libraryToolbar.hidden = true;
  const recommendationPanel = document.querySelector(".recommendation-panel");
  if (recommendationPanel) recommendationPanel.hidden = true;
}

/* =========================
   ROTATING FEATURED PRESENTATION
========================= */

const featuredMedia = ["Northbound Echo", "The Amber Observatory", "After the Crossing"].map((title,i)=>({
  title, category:"Movie", accentColor:["#65d7ba","#ffa65d","#98adff"][i],
  desc:["One last signal reaches a silent railway.", "Two sisters chart a star that appears only at sunrise.", "A ferryman returns to an island missing from the maps."][i],
  wallpaper:"/cover"+i+".svg", poster:"/cover"+i+".svg", buttonText:"Explore",
  rating:"8.1", imdb:"N/A", duration:"92 min", episodes:"Film", studio:"Demo catalog",
  status:"completed", genres:["Mystery","Adventure"]
}));

let featuredIndex = Math.floor(Math.random() * featuredMedia.length);
let activeBackground = heroBackgroundFront;
let heroHistoryTitles = new Set();
loadAnime();

function preloadImage(src) {
  return new Promise((resolve) => {
    if (!src) {
      resolve();
      return;
    }

    const image = new Image();
    image.onload = () => resolve();
    image.onerror = () => resolve();
    image.src = src;
  });
}

function getCategoryClass(category) {
  const normalized = category.toLowerCase().trim();
  if (normalized.includes("movie")) return "category-movie";
  if (normalized.includes("k-drama")) return "category-k-drama";
  if (normalized.includes("tv")) return "category-tv";
  if (normalized.includes("anime")) return "category-anime";
  return `category-${normalized.replace(/\s+/g, "-")}`;
}

function getCategoryAccentColor(category) {
  const normalized = category.toLowerCase().trim();
  if (normalized.includes("movie")) return "#FBBF24";
  if (normalized.includes("k-drama")) return "#EC4899";
  if (normalized.includes("tv")) return "#3B82F6";
  return "#7C5CFF";
}

function clearCategoryClasses(element) {
  if (!element) return;
  Array.from(element.classList).forEach(cls => {
    if (cls.startsWith("category-")) {
      element.classList.remove(cls);
    }
  });
}

function setHeroBackground(imageUrl) {
  if (!heroBackgroundFront || !heroBackgroundBack) {
    return;
  }

  const nextBackground = activeBackground === heroBackgroundFront ? heroBackgroundBack : heroBackgroundFront;
  nextBackground.style.backgroundImage = `linear-gradient(rgba(0,0,0,0.2), rgba(0,0,0,0.7)), url("${imageUrl}")`;
  nextBackground.classList.add("visible");
  activeBackground.classList.remove("visible");
  activeBackground = nextBackground;
}

function renderGenreChips(genres) {
  if (!featuredGenres) return;
  featuredGenres.innerHTML = genres
    .map(genre => `<span class="genre-chip">${escapeHtml(genre)}</span>`)
    .join("");
}

function refreshWatchHistory() {
  heroHistoryTitles = new Set(
    allAnime.map((anime) => (anime.animeTitle || "").toLowerCase())
  );
}

async function updateFeatured() {
  if (
    !heroPanel ||
    !heroOverlay ||
    !featuredTitle ||
    !featuredDesc ||
    !featuredCategory ||
    !featuredRating ||
    !featuredDuration ||
    !featuredEpisodes ||
    !featuredImdb ||
    !featuredGenres ||
    !featuredStudio ||
    !featuredButton ||
    !heroTag
  ) {
    return;
  }

  const item = featuredMedia[featuredIndex];
  if (!item) {
    return;
  }

  const categoryClass = getCategoryClass(item.category);

  clearCategoryClasses(heroPanel);
  heroPanel.classList.add(categoryClass);
  heroPanel.style.setProperty("--hero-accent", item.accentColor);
  heroPanel.style.setProperty("--hero-accent-soft", `${item.accentColor}22`);
  heroPanel.style.setProperty("--hero-accent-strong", `${item.accentColor}66`);
  heroPanel.style.setProperty("--hero-poster-glow", `${item.accentColor}55`);
  heroPanel.style.setProperty("--hero-poster-shadow", `${item.accentColor}33`);
  heroOverlay.classList.add("fade-out");

  await preloadImage(item.wallpaper);
  setHeroBackground(item.wallpaper);

  // Preload poster
  if (heroPosterImg && item.poster) {
    heroPosterImg.style.backgroundImage = `url("${item.poster}")`;
  }

  setTimeout(() => {
    heroTag.textContent = item.category;
    featuredCategory.textContent = item.category;
    featuredTitle.textContent = item.title;
    const featuredIndexLabel = document.getElementById("featured-index");
    if (featuredIndexLabel) featuredIndexLabel.textContent = `${String(featuredIndex + 1).padStart(2, "0")} / ${String(featuredMedia.length).padStart(2, "0")}`;
    featuredDesc.textContent = item.desc;
    featuredRating.textContent = `★★★★★ ${item.rating}`;
    featuredDuration.textContent = item.duration;
    featuredEpisodes.textContent = item.episodes;
    featuredImdb.textContent = item.imdb;

    // Status
    const statusColor = item.status === "airing" || item.status === "returning" ? "#22c55e" : "#94a3b8";
    const statusLabel = item.status === "airing" ? "Airing" : item.status === "returning" ? "Returning" : "Completed";
    if (featuredStatus) {
      featuredStatus.style.background = statusColor;
      featuredStatus.style.boxShadow = `0 0 6px ${statusColor}80`;
    }
    if (featuredStatusLabel) {
      featuredStatusLabel.textContent = statusLabel;
      featuredStatusLabel.style.color = statusColor;
    }

    // Studio
    if (featuredStudio) {
      featuredStudio.textContent = item.studio;
    }

    // Button
    featuredButton.textContent = item.buttonText;
    featuredButton.style.boxShadow = `0 8px 30px ${item.accentColor}55`;

    // Tag style
    heroTag.style.borderColor = `${item.accentColor}40`;
    heroTag.style.background = `${item.accentColor}15`;
    heroTag.style.color = getCategoryAccentColor(item.category);

    renderGenreChips(item.genres);
    heroOverlay.classList.remove("fade-out");
  }, 220);
}

function handleHeroParallax(event) {
  if (!heroBackgroundFront || !heroBackgroundBack || !heroPanel || shouldReduceMotion) return;

  const { left, top, width, height } = heroPanel.getBoundingClientRect();
  heroParallaxX = ((event.clientX - left) / width - 0.5) * 18;
  heroParallaxY = ((event.clientY - top) / height - 0.5) * 14;

  if (heroParallaxFrame) return;

  heroParallaxFrame = requestAnimationFrame(() => {
    heroBackgroundFront.style.transform = `translate3d(${heroParallaxX}px, ${heroParallaxY}px, 0) scale(1.06)`;
    heroBackgroundBack.style.transform = `translate3d(${heroParallaxX * 0.6}px, ${heroParallaxY * 0.6}px, 0) scale(1.05)`;
    heroParallaxFrame = null;
  });
}

function resetHeroParallax() {
  if (!heroBackgroundFront || !heroBackgroundBack || shouldReduceMotion) return;

  if (heroParallaxFrame) {
    cancelAnimationFrame(heroParallaxFrame);
    heroParallaxFrame = null;
  }

  heroBackgroundFront.style.transform = "scale(1.05)";
  heroBackgroundBack.style.transform = "scale(1.05)";
}

heroPanel?.addEventListener("mousemove", handleHeroParallax, { passive: true });
heroPanel?.addEventListener("mouseleave", resetHeroParallax, { passive: true });

function startFeaturedRotation() {
  if (featuredRotationTimer || shouldReduceMotion) return;

  featuredRotationTimer = window.setInterval(async () => {
    featuredIndex = (featuredIndex + 1) % featuredMedia.length;
    await updateFeatured();
  }, 8000);
}

function stopFeaturedRotation() {
  if (featuredRotationTimer) {
    window.clearInterval(featuredRotationTimer);
    featuredRotationTimer = null;
  }
}

function startQuoteRotation() {
  if (quoteRotationTimer || shouldReduceMotion) return;
  quoteRotationTimer = window.setInterval(rotateQuote, 10000);
}

function stopQuoteRotation() {
  if (quoteRotationTimer) {
    window.clearInterval(quoteRotationTimer);
    quoteRotationTimer = null;
  }
}

function startClock() {
  if (clockTimer) return;
  updateClock();
  clockTimer = window.setInterval(updateClock, 60000);
}

function stopClock() {
  if (clockTimer) {
    window.clearInterval(clockTimer);
    clockTimer = null;
  }
}

document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    stopFeaturedRotation();
    stopQuoteRotation();
    stopClock();
    return;
  }

  startFeaturedRotation();
  startQuoteRotation();
  startClock();
});

updateFeatured();
initRevealObserver();
startFeaturedRotation();
startQuoteRotation();
startClock();

/* =========================
   ROTATING QUOTES
========================= */

const quotes = {anime:["Start a new list for a rainy day."], movies:["Pick a film to share this weekend."], kdrama:["One episode left? Save it for tomorrow."]};
let currentQuoteIndex = 0;
const allQuotes = [...quotes.anime, ...quotes.movies, ...quotes.kdrama];

function rotateQuote() {
  const quoteText = document.getElementById("quote-text");
  if (!quoteText) return;

  quoteText.style.opacity = "0";
  quoteText.style.transition = "opacity 0.5s ease";

  setTimeout(() => {
    quoteText.textContent = `"${allQuotes[currentQuoteIndex]}"`;
    quoteText.style.opacity = "1";
  }, 500);

  currentQuoteIndex = (currentQuoteIndex + 1) % allQuotes.length;
}


/* =========================
   THEME DROPDOWN TOGGLE
========================= */

initThemePicker();

/* =========================
   COMMAND PALETTE
========================= */

const commandPalette = document.getElementById("command-palette");
const commandInput = document.getElementById("command-input");
const commandItems = document.querySelectorAll(".command-item");
let selectedIndex = 0;

function openCommandPalette() {
  commandPalette.classList.add("active");
  commandInput.value = "";
  selectedIndex = 0;
  updateSelectedCommand();
  commandInput.focus();
}

function closeCommandPalette() {
  commandPalette.classList.remove("active");
}

function updateSelectedCommand() {
  commandItems.forEach((item, index) => {
    item.classList.toggle("selected", index === selectedIndex);
  });
}

function executeCommand(command) {
  closeCommandPalette();

  switch (command) {
    case "/watching":
      document.getElementById("continue-watching")?.scrollIntoView({
        behavior: "smooth"
      });
      break;
    case "/stats":
      window.location.href = "/stats.html";
      break;
    case "/library":
      document.getElementById("anime-list")?.scrollIntoView({
        behavior: "smooth"
      });
      break;
    case "/random":
      if (allAnime.length) {
        const random = allAnime[Math.floor(Math.random() * allAnime.length)];
        if (random.url) {
          window.open(random.url, "_blank");
        }
      }
      break;
    case "/theme":
      const themeKeys = Object.keys(themes);
      const currentTheme = localStorage.getItem("mediavault-theme") || "animeNight";
      const currentIndex = themeKeys.indexOf(currentTheme);
      const nextIndex = (currentIndex + 1) % themeKeys.length;
      setTheme(themeKeys[nextIndex]);
      break;
    case "/settings":
      document.getElementById("theme-toggle")?.click();
      break;
  }
}

document.addEventListener("keydown", (e) => {
  if (e.key === "/" && !commandPalette.classList.contains("active")) {
    e.preventDefault();
    openCommandPalette();
  }

  if (commandPalette.classList.contains("active")) {
    if (e.key === "Escape") {
      closeCommandPalette();
    }

    if (e.key === "ArrowDown") {
      e.preventDefault();
      selectedIndex = (selectedIndex + 1) % commandItems.length;
      updateSelectedCommand();
    }

    if (e.key === "ArrowUp") {
      e.preventDefault();
      selectedIndex = (selectedIndex - 1 + commandItems.length) % commandItems.length;
      updateSelectedCommand();
    }

    if (e.key === "Enter") {
      const selectedCommand = commandItems[selectedIndex].dataset.command;
      executeCommand(selectedCommand);
    }
  }
});

commandItems.forEach((item, index) => {
  item.addEventListener("click", () => {
    executeCommand(item.dataset.command);
  });
});

commandPalette.addEventListener("click", (e) => {
  if (e.target === commandPalette) {
    closeCommandPalette();
  }
});
