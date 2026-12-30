import { AVATAR_CATEGORIES, AVATARS } from "./avatars.js";
import { getToken, getUser, updateUserAvatar } from "./api.js";

const defaultAvatarId = AVATARS[0]?.id || "";

function ensureDialog() {
  let dialog = document.getElementById("avatar-dialog");
  if (dialog) return dialog;

  dialog = document.createElement("dialog");
  dialog.id = "avatar-dialog";
  dialog.className = "avatar-dialog";
  dialog.setAttribute("aria-labelledby", "avatar-modal-title");
  dialog.innerHTML = `
    <div class="avatar-modal-content">
      <div class="avatar-modal-header">
        <div>
          <h2 id="avatar-modal-title">Choose your character avatar</h2>
          <p class="avatar-modal-subtitle">Pick a favorite from Peaky Blinders, films, anime, or K-dramas.</p>
        </div>
        <button class="avatar-modal-close" type="button" id="avatar-modal-close" aria-label="Close">×</button>
      </div>
      <div class="avatar-categories" id="avatar-categories" role="tablist" aria-label="Avatar categories"></div>
      <div class="avatar-search-row">
        <input type="search" id="avatar-search" aria-label="Search avatar characters" placeholder="Search characters or series…" />
      </div>
      <div class="avatar-grid" id="avatar-grid"></div>
      <p class="avatar-picker-status" id="avatar-picker-status" role="status" aria-live="polite"></p>
      <div class="avatar-modal-footer">
        <div class="avatar-selected-preview" id="avatar-selected-preview">
          <div class="avatar-preview-icon" id="avatar-preview-icon"></div>
          <div class="avatar-preview-info">
            <h4 id="avatar-preview-name">Select a character</h4>
            <span class="avatar-preview-title" id="avatar-preview-title">Series</span>
            <p class="avatar-preview-quote" id="avatar-preview-quote"></p>
          </div>
        </div>
        <div class="avatar-modal-actions">
          <button type="button" class="avatar-btn-cancel" id="avatar-modal-cancel">Cancel</button>
          <button type="button" class="avatar-btn-confirm" id="avatar-modal-confirm" disabled>Save profile avatar</button>
        </div>
      </div>
    </div>`;
  document.body.append(dialog);
  return dialog;
}

export function initAvatarPicker() {
  const dialog = ensureDialog();
  if (dialog.dataset.pickerReady === "true") return;

  const categoryList = document.getElementById("avatar-categories");
  const grid = document.getElementById("avatar-grid");
  const search = document.getElementById("avatar-search");
  const previewIcon = document.getElementById("avatar-preview-icon");
  const previewName = document.getElementById("avatar-preview-name");
  const previewTitle = document.getElementById("avatar-preview-title");
  const previewQuote = document.getElementById("avatar-preview-quote");
  const confirm = document.getElementById("avatar-modal-confirm");
  const status = document.getElementById("avatar-picker-status");
  const openers = [
    document.getElementById("nav-user-wrapper"),
    document.getElementById("profile-avatar-btn"),
    document.getElementById("change-avatar-btn")
  ].filter(Boolean);

  if (!categoryList || !grid || !search || !confirm || !status) return;
  dialog.dataset.pickerReady = "true";

  let activeCategory = "all";
  let selectedId = defaultAvatarId;
  let savedId = defaultAvatarId;
  let saving = false;

  function selectedAvatar() {
    return AVATARS.find((avatar) => avatar.id === selectedId) || AVATARS[0];
  }

  function renderPreview() {
    const avatar = selectedAvatar();
    if (!avatar) return;
    if (previewIcon) previewIcon.innerHTML = avatar.iconSvg;
    if (previewName) previewName.textContent = avatar.name;
    if (previewTitle) previewTitle.textContent = avatar.title;
    if (previewQuote) previewQuote.textContent = `“${avatar.tagline}”`;
    confirm.disabled = saving || avatar.id === savedId;
    confirm.textContent = saving ? "Saving…" : "Save Profile Avatar";
  }

  function renderCategories() {
    categoryList.replaceChildren();
    for (const category of AVATAR_CATEGORIES) {
      const button = document.createElement("button");
      const active = activeCategory === category.id;
      button.type = "button";
      button.className = `avatar-category-btn${active ? " active" : ""}`;
      button.id = `avatar-tab-${category.id}`;
      button.setAttribute("role", "tab");
      button.setAttribute("aria-selected", String(active));
      button.tabIndex = active ? 0 : -1;
      button.textContent = category.label;
      button.addEventListener("click", () => {
        activeCategory = category.id;
        renderCategories();
        renderGrid();
        categoryList.querySelector(`[aria-selected="true"]`)?.focus();
      });
      categoryList.append(button);
    }
  }

  function renderGrid() {
    const query = search.value.trim().toLocaleLowerCase();
    const visible = AVATARS.filter((avatar) => {
      const matchesCategory = activeCategory === "all" || avatar.category === activeCategory;
      const searchable = `${avatar.name} ${avatar.title} ${avatar.tagline}`.toLocaleLowerCase();
      return matchesCategory && (!query || searchable.includes(query));
    });

    grid.setAttribute("role", "tabpanel");
    grid.setAttribute("aria-labelledby", `avatar-tab-${activeCategory}`);
    grid.replaceChildren();

    if (!visible.length) {
      const empty = document.createElement("p");
      empty.className = "avatar-empty-state";
      empty.textContent = "No characters match that search. Try a name or series title.";
      grid.append(empty);
      return;
    }

    for (const avatar of visible) {
      const card = document.createElement("button");
      card.type = "button";
      card.className = `avatar-card${avatar.id === selectedId ? " is-selected" : ""}`;
      card.dataset.avatarId = avatar.id;
      card.setAttribute("aria-pressed", String(avatar.id === selectedId));
      card.setAttribute("aria-label", `${avatar.name}, ${avatar.title}`);

      const icon = document.createElement("span");
      icon.className = "avatar-card-icon";
      icon.setAttribute("aria-hidden", "true");
      icon.innerHTML = avatar.iconSvg;

      const name = document.createElement("span");
      name.className = "avatar-card-name";
      name.textContent = avatar.name;

      const show = document.createElement("span");
      show.className = "avatar-card-show";
      show.textContent = avatar.title;

      const badge = document.createElement("span");
      badge.className = "avatar-card-badge";
      badge.setAttribute("aria-hidden", "true");
      badge.textContent = avatar.badge;

      const check = document.createElement("span");
      check.className = "avatar-card-check";
      check.setAttribute("aria-hidden", "true");
      check.textContent = "✓";

      card.append(icon, badge, name, show, check);
      card.addEventListener("click", () => {
        selectedId = avatar.id;
        status.textContent = "";
        renderGrid();
        renderPreview();
        grid.querySelector(`[data-avatar-id="${CSS.escape(avatar.id)}"]`)?.focus();
      });
      grid.append(card);
    }
  }

  function openPicker() {
    if (!getToken() || !getUser()?._id) {
      window.location.href = "/login.html";
      return;
    }

    savedId = getUser().avatar || defaultAvatarId;
    selectedId = savedId;
    activeCategory = "all";
    search.value = "";
    status.textContent = "";
    renderCategories();
    renderGrid();
    renderPreview();
    if (!dialog.open) dialog.showModal();
    search.focus({ preventScroll: true });
  }

  openers.forEach((opener) => {
    opener.addEventListener("click", openPicker);
    if (opener.getAttribute("role") === "button") {
      opener.addEventListener("keydown", (event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        openPicker();
      });
    }
  });

  search.addEventListener("input", renderGrid);
  categoryList.addEventListener("keydown", (event) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    const buttons = [...categoryList.querySelectorAll('[role="tab"]')];
    const current = buttons.findIndex((button) => button.getAttribute("aria-selected") === "true");
    const next = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1 :
      (current + (event.key === "ArrowRight" ? 1 : -1) + buttons.length) % buttons.length;
    event.preventDefault();
    buttons[next]?.click();
  });

  document.getElementById("avatar-modal-close")?.addEventListener("click", () => dialog.close());
  document.getElementById("avatar-modal-cancel")?.addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });

  confirm.addEventListener("click", async () => {
    const avatar = selectedAvatar();
    if (!avatar || saving || avatar.id === savedId) return;
    saving = true;
    status.textContent = "Saving your avatar…";
    renderPreview();
    try {
      await updateUserAvatar(avatar.id);
      savedId = avatar.id;
      status.textContent = "Profile avatar saved.";
      dialog.close();
    } catch (error) {
      status.textContent = error.message || "Could not save this avatar. Try again.";
    } finally {
      saving = false;
      renderPreview();
    }
  });

  renderCategories();
  renderGrid();
  renderPreview();
}
