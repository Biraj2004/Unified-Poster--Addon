const $ = (id) => document.getElementById(id);

const VALID_LANG_RE = /^[a-z]{2}(?:-[a-z0-9]{2,4})?$/i;
const VALID_WEIGHT_SPEC_RE = /^[a-z0-9_]+:\d*\.?\d+(?:\s*,\s*[a-z0-9_]+:\d*\.?\d+)*$/i;
const VALID_LP_STEPS = new Set([
  "native_if_original",
  "native",
  "english",
  "original",
  "neutral",
  "art",
  "text",
]);

let currentShape = "poster";
let previewOverlayMode = "with-logo"; // "with-logo" (preferred) | "base-only"
let selectedTitle = null; // { id, tmdbId?, imdbId?, kitsuId?, type, title, thumbUrl? }
let previewDebounceTimer = null;
let previewRequestSeq = 0;

function resolveWorkerOrigin() {
  const custom = $("cfg-worker-url").value.trim();
  if (!custom) return window.location.origin;
  try {
    const parsed = new URL(custom);
    const isLocalHttp =
      parsed.protocol === "http:" &&
      (parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost");
    if (parsed.protocol !== "https:" && !isLocalHttp) return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

/* ── Custom Accessible Dropdown Engine (Motion / ARIA Listbox) ── */
function setCustomSelectValue(wrapper, value) {
  const hiddenInput = $(wrapper.dataset.input);
  const trigger = wrapper.querySelector(".select-trigger");
  const menu = wrapper.querySelector(".select-menu");
  const items = Array.from(menu.querySelectorAll('li[role="option"]'));
  const chosen = items.find((li) => li.dataset.value === String(value)) || items[0];
  if (!chosen || !hiddenInput) return;

  hiddenInput.value = chosen.dataset.value;
  trigger.querySelector(".select-value").textContent = chosen.dataset.label || chosen.textContent;
  trigger.querySelector(".select-meta").textContent = chosen.dataset.meta || "";
  items.forEach((li) => li.setAttribute("aria-selected", String(li === chosen)));
}

function closeAllDropdowns(except = null) {
  document.querySelectorAll(".custom-select").forEach((wrap) => {
    if (wrap === except) return;
    const trigger = wrap.querySelector(".select-trigger");
    const menu = wrap.querySelector(".select-menu");
    trigger.setAttribute("aria-expanded", "false");
    menu.classList.remove("open");
    menu.hidden = true;
  });
}

function initCustomSelects() {
  document.querySelectorAll(".custom-select").forEach((wrap) => {
    const trigger = wrap.querySelector(".select-trigger");
    const menu = wrap.querySelector(".select-menu");
    const options = Array.from(menu.querySelectorAll('li[role="option"]'));
    let highlighted = Math.max(0, options.findIndex((o) => o.getAttribute("aria-selected") === "true"));

    const highlightAt = (idx) => {
      highlighted = (idx + options.length) % options.length;
      options.forEach((o, i) => o.classList.toggle("is-highlighted", i === highlighted));
    };

    const openMenu = () => {
      closeAllDropdowns(wrap);
      trigger.setAttribute("aria-expanded", "true");
      menu.hidden = false;
      requestAnimationFrame(() => menu.classList.add("open"));
      highlightAt(Math.max(0, options.findIndex((o) => o.getAttribute("aria-selected") === "true")));
    };

    const closeMenu = () => {
      trigger.setAttribute("aria-expanded", "false");
      menu.classList.remove("open");
      menu.hidden = true;
    };

    let suppressNextClick = false;
    const commitOption = (li) => {
      setCustomSelectValue(wrap, li.dataset.value);
      closeMenu();
      suppressNextClick = true;
      setTimeout(() => {
        suppressNextClick = false;
      }, 150);
      trigger.focus();
      onProfileChanged();
    };

    trigger.addEventListener("click", () => {
      if (suppressNextClick) {
        suppressNextClick = false;
        return;
      }
      const expanded = trigger.getAttribute("aria-expanded") === "true";
      if (expanded) closeMenu();
      else openMenu();
    });

    options.forEach((li, i) => {
      li.addEventListener("mouseenter", () => highlightAt(i));
      li.addEventListener("click", () => commitOption(li));
    });

    wrap.addEventListener("keydown", (e) => {
      const isOpen = trigger.getAttribute("aria-expanded") === "true";
      if (e.key === "ArrowDown") {
        e.preventDefault();
        if (!isOpen) openMenu();
        else highlightAt(highlighted + 1);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        if (!isOpen) openMenu();
        else highlightAt(highlighted - 1);
      } else if (e.key === "Home" && isOpen) {
        e.preventDefault();
        highlightAt(0);
      } else if (e.key === "End" && isOpen) {
        e.preventDefault();
        highlightAt(options.length - 1);
      } else if ((e.key === "Enter" || e.key === " ") && isOpen) {
        e.preventDefault();
        e.stopPropagation();
        if (options[highlighted]) commitOption(options[highlighted]);
      } else if (e.key === "Escape" && isOpen) {
        e.preventDefault();
        closeMenu();
        trigger.focus();
      }
    });
  });

  document.addEventListener("pointerdown", (e) => {
    if (!e.target.closest?.(".custom-select")) closeAllDropdowns();
    if (!e.target.closest?.(".search-box-wrap")) $("search-results").hidden = true;
  });
}

/* ── Validation & Query Normalization ── */
function validateFormInputs() {
  const feedback = $("setup-feedback");
  const setInvalid = (el, bad) => el.setAttribute("aria-invalid", bad ? "true" : "false");

  const workerOrigin = resolveWorkerOrigin();
  setInvalid($("cfg-worker-url"), workerOrigin === null);
  if (workerOrigin === null) {
    feedback.className = "feedback-line is-error";
    feedback.textContent = "Worker Base URL must use https:// (or http://127.0.0.1 for local tests).";
    return null;
  }

  const ol = $("cfg-ol").value.trim() || "en";
  const olValid = VALID_LANG_RE.test(ol);
  setInvalid($("cfg-ol"), !olValid);
  if (!olValid) {
    feedback.className = "feedback-line is-error";
    feedback.textContent = "Preferred Language must be a 2-letter ISO code (e.g. en, ja, bn).";
    return null;
  }

  const mw = $("cfg-mw").value.trim();
  const mwValid = !mw || VALID_WEIGHT_SPEC_RE.test(mw);
  setInvalid($("cfg-mw"), !mwValid);

  const tw = $("cfg-tw").value.trim();
  const twValid = !tw || VALID_WEIGHT_SPEC_RE.test(tw);
  setInvalid($("cfg-tw"), !twValid);

  if (!mwValid || !twValid) {
    feedback.className = "feedback-line is-error";
    feedback.textContent = "Rating weights must follow source:weight pairs (e.g. lb:.99,tk:.01).";
    return null;
  }

  const lpTokens = $("cfg-lp")
    .value.split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const lpValid = lpTokens.length > 0 && lpTokens.every((t) => VALID_LP_STEPS.has(t));
  setInvalid($("cfg-lp"), !lpValid);
  if (!lpValid) {
    feedback.className = "feedback-line is-error";
    feedback.textContent = "Logo Priority contains an unsupported step token.";
    return null;
  }

  feedback.className = "feedback-line muted-note";
  return { workerOrigin };
}

function clampNumeric(val, fallback, min, max) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function readNonSecretQueryParams() {
  const params = new URLSearchParams();
  params.set("psa", $("cfg-psa").value);
  params.set("apa", $("cfg-apa").value);
  params.set("preset", $("cfg-preset").value);
  params.set("fmt", $("cfg-fmt").value);
  params.set("lp", $("cfg-lp").value.trim());
  params.set("ol", ($("cfg-ol").value.trim() || "en").toLowerCase());
  params.set("mw", $("cfg-mw").value.trim());
  params.set("tw", $("cfg-tw").value.trim());
  params.set("lfit", $("cfg-lfit").value);
  params.set("lsh", $("cfg-lsh").value);
  params.set("uoa", $("cfg-uoa").checked ? "1" : "0");
  params.set("rdm", $("cfg-rdm").checked ? "1" : "0");
  params.set("_sm", $("cfg-lsm").checked ? "sash" : "hidden");
  params.set("lmwr", String(clampNumeric($("cfg-lmwr").value, 0.76, 0.25, 0.95)));
  params.set("lmhr", String(clampNumeric($("cfg-lmhr").value, 0.22, 0.08, 0.45)));
  params.set("lbr", String(clampNumeric($("cfg-lbr").value, 0.07, 0.02, 0.25)));
  params.set("bp", $("cfg-bp").value);
  if ($("cfg-placeholder")?.checked) {
    params.set("placeholder", "1");
  }
  return params;
}

/* ── Live Artwork Search & Preview Loader ── */
function updateLocalOverlayPreview() {
  const canvas = $("preview-canvas");
  const badge = $("preview-badge");
  const logo = $("preview-logo");
  const meta = $("preview-meta");

  canvas.className = "canvas-frame";
  if (currentShape === "landscape") canvas.classList.add("landscape");
  else if (currentShape === "thumbnail") canvas.classList.add("thumbnail");
  else if (currentShape === "logo") canvas.classList.add("logo-mode");
  if ($("toggle-safe").checked) canvas.classList.add("show-safe");

  const realImg = $("preview-real-img");
  const realLogo = $("preview-real-logo");
  const scrimEl = $("preview-scrim");
  const isShowingLiveWorkerRender = Boolean(selectedTitle && !realImg.hidden && realImg.dataset.rendered === "true");

  const overlayBar = $("overlay-mode-bar");
  if (overlayBar) {
    overlayBar.hidden = currentShape === "logo" || currentShape === "thumbnail";
  }

  const showBadge =
    !isShowingLiveWorkerRender &&
    (currentShape === "landscape"
      ? $("cfg-lsm").checked && $("cfg-bp").value !== "hidden"
      : currentShape === "poster"
        ? $("cfg-rdm").checked
        : currentShape === "thumbnail");

  badge.hidden = !showBadge;
  badge.textContent = currentShape === "thumbnail" ? "Manga Canon" : "8.7";

  const showMockupLogo =
    !isShowingLiveWorkerRender &&
    currentShape !== "thumbnail" &&
    (previewOverlayMode === "with-logo" || currentShape === "logo");
  logo.hidden = !showMockupLogo;
  const lmwr = clampNumeric($("cfg-lmwr").value, 0.76, 0.25, 0.95);
  const lmhr = clampNumeric($("cfg-lmhr").value, 0.22, 0.08, 0.45);
  const lbr = clampNumeric($("cfg-lbr").value, 0.07, 0.02, 0.25);
  const lshMode = $("cfg-lsh").value;
  logo.style.maxWidth = `${Math.round(lmwr * 100)}%`;
  logo.style.bottom = currentShape === "logo" ? "50%" : `${Math.round(lbr * 100)}%`;
  logo.style.transform = currentShape === "logo" ? "translate(-50%, 50%)" : "translateX(-50%)";
  logo.classList.toggle("soft-shadow", lshMode !== "off");

  if (realLogo && !realLogo.hidden) {
    const isLandscape = currentShape === "landscape";
    realLogo.classList.toggle("is-landscape", isLandscape);
    realLogo.classList.toggle("no-shadow", lshMode === "off");
    realLogo.classList.toggle("strong-shadow", lshMode === "strong");
    realLogo.style.maxWidth = `${Math.round((isLandscape ? Math.min(0.45, lmwr) : lmwr) * 100)}%`;
    realLogo.style.maxHeight = `${Math.round((isLandscape ? Math.max(0.24, lmhr) : lmhr) * 100)}%`;
    realLogo.style.bottom = `${Math.round(lbr * 100)}%`;
  }

  if (scrimEl && !scrimEl.hidden) {
    scrimEl.classList.toggle("is-strong", lshMode === "strong");
    if (lshMode === "off") scrimEl.hidden = true;
  }

  if (!selectedTitle) {
    const preset = $("cfg-preset").value;
    const fmt = $("cfg-fmt").value.toUpperCase();
    $("preview-status-chip").textContent = "Local Layout";
    meta.textContent = `Local CSS approximation · ${currentShape} · ${preset} · ${fmt}`;
  }
}

function clearLiveImages() {
  const realImg = $("preview-real-img");
  if (realImg.dataset.objUrl) {
    URL.revokeObjectURL(realImg.dataset.objUrl);
    delete realImg.dataset.objUrl;
  }
  realImg.hidden = true;
  realImg.removeAttribute("src");
  realImg.alt = "";
  realImg.dataset.rendered = "false";

  const realLogo = $("preview-real-logo");
  if (realLogo) {
    if (realLogo.dataset.objUrl) {
      URL.revokeObjectURL(realLogo.dataset.objUrl);
      delete realLogo.dataset.objUrl;
    }
    realLogo.hidden = true;
    realLogo.removeAttribute("src");
    realLogo.alt = "";
  }
  const scrimEl = $("preview-scrim");
  if (scrimEl) scrimEl.hidden = true;
}

async function loadLiveTitlePreview() {
  if (!selectedTitle) {
    clearLiveImages();
    updateLocalOverlayPreview();
    return;
  }

  const reqSeq = ++previewRequestSeq;
  const workerOrigin = resolveWorkerOrigin();
  const realImg = $("preview-real-img");
  const realLogo = $("preview-real-logo");
  const scrimEl = $("preview-scrim");
  const meta = $("preview-meta");
  const chip = $("preview-status-chip");
  $("btn-clear-title").hidden = false;

  const q = readNonSecretQueryParams();
  // Always preview using compact dimensions to protect monthly Images allowance.
  q.set("preset", "compact");
  q.set("id", selectedTitle.id);
  q.set("type", selectedTitle.type);
  if (selectedTitle.tmdbId) q.set("tmdb_id", String(selectedTitle.tmdbId));
  if (selectedTitle.imdbId) q.set("imdb_id", selectedTitle.imdbId);
  if (selectedTitle.kitsuId) q.set("kitsu_id", String(selectedTitle.kitsuId));

  const wantsLogoOverlay =
    previewOverlayMode === "with-logo" &&
    currentShape !== "logo" &&
    currentShape !== "thumbnail" &&
    !q.get("lp").split(",").includes("art");

  if (previewOverlayMode === "base-only" && (currentShape === "poster" || currentShape === "landscape")) {
    q.set("lp", "art");
  }

  let endpoint = "/poster";
  if (currentShape === "logo") {
    endpoint = "/logo";
  } else if (currentShape === "thumbnail") {
    endpoint = "/thumbnail";
    q.set("season", "1");
    q.set("episode", "1");
  } else {
    q.set("shape", currentShape);
  }

  if (selectedTitle.thumbUrl && currentShape === "poster") {
    q.set("fb", selectedTitle.thumbUrl);
  }

  if (realLogo) {
    if (realLogo.dataset.objUrl) {
      URL.revokeObjectURL(realLogo.dataset.objUrl);
      delete realLogo.dataset.objUrl;
    }
    realLogo.hidden = true;
    realLogo.removeAttribute("src");
  }
  if (scrimEl) scrimEl.hidden = true;

  chip.textContent = "Loading...";
  const t0 = performance.now();

  if (workerOrigin) {
    const targetUrl = `${workerOrigin}${endpoint}?${q.toString()}`;
    const isLocalHost =
      window.location.hostname === "127.0.0.1" || window.location.hostname === "localhost";
    const lq = new URLSearchParams();
    lq.set("id", selectedTitle.id);
    lq.set("type", selectedTitle.type);
    if (selectedTitle.tmdbId) lq.set("tmdb_id", String(selectedTitle.tmdbId));
    if (selectedTitle.imdbId) lq.set("imdb_id", selectedTitle.imdbId);
    if (selectedTitle.kitsuId) lq.set("kitsu_id", String(selectedTitle.kitsuId));
    lq.set("lp", q.get("lp"));
    lq.set("ol", q.get("ol"));
    const parallelLogoUrl = wantsLogoOverlay && isLocalHost ? `${workerOrigin}/logo?${lq.toString()}` : null;

    try {
      const posterPromise = fetch(targetUrl);
      const parallelLogoPromise = parallelLogoUrl ? fetch(parallelLogoUrl).catch(() => null) : Promise.resolve(null);
      const [res, parallelLogoRes] = await Promise.all([posterPromise, parallelLogoPromise]);
      if (reqSeq !== previewRequestSeq) return;
      if (res.ok && (res.headers.get("content-type") || "").startsWith("image/")) {
        const blob = await res.blob();
        if (reqSeq !== previewRequestSeq) return;
        const objUrl = URL.createObjectURL(blob);
        if (realImg.dataset.objUrl) URL.revokeObjectURL(realImg.dataset.objUrl);
        realImg.dataset.objUrl = objUrl;
        realImg.dataset.rendered = "true";
        realImg.alt = `${selectedTitle.title} (${currentShape})`;
        realImg.src = objUrl;
        realImg.hidden = false;

        const ms = Math.round(performance.now() - t0);
        const kb = (blob.size / 1024).toFixed(1);
        const cacheTag = res.headers.get("x-unifiedposter-cache") || "LIVE";
        const artSrc = res.headers.get("x-unifiedposter-art-source") || "provider";
        const logoAction = res.headers.get("x-unifiedposter-logo-action") || "none";
        const drawMode = res.headers.get("x-unifiedposter-draw-mode") || "local-sim";

        // When running under local cf dev simulator (which skips imageIndex !== 0 overlay draws),
        // display the real Worker /logo image so "Poster + Logo" visually previews cleanly.
        let logoModeNote = logoAction;
        if (wantsLogoOverlay && drawMode === "local-sim" && logoAction === "apply_logo" && realLogo) {
          let logoRes = parallelLogoRes;
          if (!logoRes || !logoRes.ok) {
            logoRes = await fetch(`${workerOrigin}/logo?${lq.toString()}`).catch(() => null);
            if (reqSeq !== previewRequestSeq) return;
          }
          if (logoRes && logoRes.ok && (logoRes.headers.get("content-type") || "").startsWith("image/")) {
            const logoBlob = await logoRes.blob();
            if (reqSeq !== previewRequestSeq) return;
            const logoObjUrl = URL.createObjectURL(logoBlob);
            if (realLogo.dataset.objUrl) URL.revokeObjectURL(realLogo.dataset.objUrl);
            realLogo.dataset.objUrl = logoObjUrl;
            realLogo.alt = `${selectedTitle.title} logo`;
            realLogo.src = logoObjUrl;
            realLogo.hidden = false;
            if (scrimEl && $("cfg-lsh").value !== "off") scrimEl.hidden = false;
            logoModeNote = "apply_logo (poster + logo)";
          }
        } else if (previewOverlayMode === "base-only") {
          logoModeNote = "base only (no logo overlay)";
        }

        chip.textContent = `${cacheTag} · ${ms}ms`;
        meta.textContent = `${selectedTitle.title} · ${currentShape} · ${kb} KB · art: ${artSrc} · logo: ${logoModeNote}`;
        updateLocalOverlayPreview();
        return;
      }
    } catch {
      if (reqSeq !== previewRequestSeq) return;
    }
  }

  if (reqSeq !== previewRequestSeq) return;
  if (selectedTitle.thumbUrl && currentShape !== "logo") {
    realImg.dataset.rendered = "false";
    realImg.alt = `${selectedTitle.title} poster`;
    realImg.src = selectedTitle.thumbUrl;
    realImg.hidden = false;
    chip.textContent = "Source Fallback";
    meta.textContent = `${selectedTitle.title} · upstream preview (CSS overlays)`;
  } else {
    clearLiveImages();
    chip.textContent = "Unavailable";
    meta.textContent = `${selectedTitle.title} · add TMDB/TVDB key on Worker for live render`;
  }
  updateLocalOverlayPreview();
}

function selectPreviewTitle(item) {
  selectedTitle = {
    id: item.id,
    tmdbId: item.tmdbId,
    imdbId: item.imdbId,
    kitsuId: item.kitsuId,
    type: item.mediaType || item.type || "movie",
    title: item.year ? `${item.title} (${item.year})` : item.title,
    thumbUrl: item.thumbUrl,
  };
  $("search-results").hidden = true;
  $("preview-logo").textContent = item.title;
  loadLiveTitlePreview();
}

async function runTitleSearch() {
  const q = $("search-query").value.trim();
  const box = $("search-results");
  if (!q) {
    box.hidden = true;
    return;
  }

  const workerOrigin = resolveWorkerOrigin();
  if (!workerOrigin) return;

  $("btn-search").disabled = true;
  const headers = {};
  const userTmdb = $("key-tmdb").value.trim();
  const adminToken = $("key-admin") ? $("key-admin").value.trim() : "";
  if (userTmdb) headers["x-tmdb-key"] = userTmdb;
  if (adminToken) headers["x-admin-token"] = adminToken;

  try {
    const res = await fetch(`${workerOrigin}/api/search?q=${encodeURIComponent(q)}`, { headers });
    const data = await res.json();
    box.replaceChildren();
    if (!res.ok || !data.ok || !Array.isArray(data.results) || data.results.length === 0) {
      const empty = document.createElement("div");
      empty.className = "muted-note";
      empty.style.padding = "0.75rem";
      empty.textContent = "No matching titles found.";
      box.appendChild(empty);
      box.hidden = false;
      return;
    }

    for (const item of data.results) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "search-result-btn";
      btn.setAttribute("role", "option");

      if (item.thumbUrl) {
        const img = document.createElement("img");
        img.className = "search-thumb";
        img.src = item.thumbUrl;
        img.alt = "";
        img.loading = "lazy";
        btn.appendChild(img);
      }

      const info = document.createElement("div");
      info.className = "search-meta-col";
      const titleEl = document.createElement("div");
      titleEl.className = "search-title-txt";
      titleEl.textContent = item.title;
      const subEl = document.createElement("div");
      subEl.className = "search-sub-txt";
      subEl.textContent = `${item.badgeLabel}${item.year ? ` · ${item.year}` : ""} · ${item.id}`;
      info.append(titleEl, subEl);
      btn.appendChild(info);

      btn.addEventListener("click", () => selectPreviewTitle(item));
      box.appendChild(btn);
    }
    box.hidden = false;
  } catch {
    box.replaceChildren();
    const err = document.createElement("div");
    err.className = "muted-note";
    err.style.padding = "0.75rem";
    err.textContent = "Search requires an active Worker Base URL.";
    box.appendChild(err);
    box.hidden = false;
  } finally {
    $("btn-search").disabled = false;
  }
}

function onProfileChanged() {
  updateLocalOverlayPreview();
  if (selectedTitle) {
    clearTimeout(previewDebounceTimer);
    previewDebounceTimer = setTimeout(() => {
      loadLiveTitlePreview();
    }, 450);
  }
}

/* ── Health, Setup Sealing & Scroll Controls ── */
async function loadHealth() {
  const textEl = $("health-text");
  const origin = resolveWorkerOrigin();
  if (!origin) {
    textEl.textContent = "Invalid Worker URL";
    return;
  }
  try {
    const res = await fetch(`${origin}/api/health`);
    if (!res.ok) throw new Error("not_ok");
    const data = await res.json();
    if (!data.ok) {
      textEl.textContent = "Degraded";
      return;
    }
    const lockTag = data.bindings?.locked ? " · Private Locked" : "";
    const r2Tag = data.bindings?.r2 ? "" : " · Edge-Only Free";
    textEl.textContent = `Ready · v${data.version} (${data.rendererVersion})${r2Tag}${lockTag}`;
  } catch {
    textEl.textContent = window.location.hostname.endsWith("github.io")
      ? "Static Mode · Enter Worker URL"
      : "Offline";
  }
}

async function generateTemplates() {
  const validated = validateFormInputs();
  if (!validated) return;

  const feedback = $("setup-feedback");
  const { workerOrigin } = validated;
  const queryPreset = readNonSecretQueryParams().toString();
  const payload = {
    queryPreset,
    tmdbApiKey: $("key-tmdb").value.trim() || undefined,
    tvdbApiKey: $("key-tvdb").value.trim() || undefined,
    mdblistApiKey: $("key-mdblist").value.trim() || undefined,
    fanartApiKey: $("key-fanart").value.trim() || undefined,
  };

  const adminToken = $("key-admin") ? $("key-admin").value.trim() : "";
  const shouldSeal = Boolean(
    payload.tmdbApiKey ||
      payload.tvdbApiKey ||
      payload.mdblistApiKey ||
      payload.fanartApiKey ||
      adminToken,
  );

  if (!shouldSeal) {
    $("tpl-unifiedmeta").value = `${workerOrigin}/poster?id={id}&tmdb_id={tmdb_id?}&imdb_id={imdb_id?}&type={type}&shape={shape}&${queryPreset}`;
    $("tpl-aiometadata").value = `${workerOrigin}/poster?tmdb_id={tmdb_id?}&imdb_id={imdb_id?}&stremio_id={id}&type={type}&shape={shape}&${queryPreset}`;
    $("tpl-logo").value = `${workerOrigin}/logo?id={id}&tmdb_id={tmdb_id?}&imdb_id={imdb_id?}&type={type}&${queryPreset}`;
    $("tpl-thumbnail").value = `${workerOrigin}/thumbnail?id={id}&tmdb_id={tmdb_id?}&imdb_id={imdb_id?}&type={type}&season={season}&episode={episode}&${queryPreset}`;
    $("templates-box").hidden = false;
    feedback.textContent = "Generated public URL templates (no private keys attached).";
    $("templates-box").scrollIntoView({ behavior: "smooth", block: "nearest" });
    return;
  }

  feedback.textContent = "Sealing private configuration...";
  try {
    const setupHeaders = { "content-type": "application/json" };
    if (adminToken) setupHeaders["x-admin-token"] = adminToken;
    const res = await fetch(`${workerOrigin}/api/setup`, {
      method: "POST",
      headers: setupHeaders,
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      feedback.className = "feedback-line is-error";
      feedback.textContent = `Setup failed: ${data.error || res.status}`;
      return;
    }
    $("tpl-unifiedmeta").value = data.templates.unifiedMetaTemplate;
    $("tpl-aiometadata").value = data.templates.aiometadataTemplate;
    $("tpl-logo").value = data.templates.standaloneLogoTemplate;
    $("tpl-thumbnail").value = data.templates.episodeThumbnailTemplate;
    $("key-tmdb").value = "";
    $("key-tvdb").value = "";
    $("key-mdblist").value = "";
    $("key-fanart").value = "";
    if ($("key-admin")) $("key-admin").value = "";
    $("templates-box").hidden = false;
    feedback.textContent = "Sealed AES-256-GCM up1. templates generated and secret inputs cleared.";
    $("templates-box").scrollIntoView({ behavior: "smooth", block: "nearest" });
  } catch {
    feedback.className = "feedback-line is-error";
    feedback.textContent = "Could not reach Worker /api/setup (check Worker Base URL).";
  }
}

function syncScrollOffset() {
  const header = $("top");
  if (!header) return;
  const sticky = window.getComputedStyle(header).position === "sticky";
  const offsetPx = sticky ? Math.ceil(header.getBoundingClientRect().height + 16) : 16;
  document.documentElement.style.setProperty("--scroll-offset", `${offsetPx}px`);
}

function setupScrollToTop() {
  const btn = $("btn-scroll-top");
  if (!btn) return;
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const toggle = () => {
    const show = window.scrollY > 240;
    btn.hidden = !show;
    btn.classList.toggle("visible", show);
    btn.setAttribute("aria-hidden", String(!show));
  };
  window.addEventListener("scroll", toggle, { passive: true });
  btn.addEventListener("click", () => {
    window.scrollTo({ top: 0, behavior: reducedMotion ? "auto" : "smooth" });
  });
  toggle();
}

/* ── Event Bindings ── */
initCustomSelects();

document.querySelectorAll(".shape-tab").forEach((btn) => {
  btn.addEventListener("click", () => {
    currentShape = btn.dataset.shape || "poster";
    document.querySelectorAll(".shape-tab").forEach((other) => {
      other.setAttribute("aria-pressed", String(other === btn));
    });
    if (selectedTitle) loadLiveTitlePreview();
    else updateLocalOverlayPreview();
  });
});

document.querySelectorAll(".overlay-tab").forEach((btn) => {
  btn.addEventListener("click", () => {
    previewOverlayMode = btn.dataset.overlayMode === "base-only" ? "base-only" : "with-logo";
    document.querySelectorAll(".overlay-tab").forEach((other) => {
      other.setAttribute("aria-pressed", String(other === btn));
    });
    if (selectedTitle) loadLiveTitlePreview();
    else updateLocalOverlayPreview();
  });
});

const LP_LABELS = {
  native_if_original: "native_if_original",
  native: "native",
  english: "english",
  original: "original",
  neutral: "neutral",
  art: "art (no logo)",
};

function getParsedLpTokens() {
  return $("cfg-lp")
    .value.split(",")
    .map((s) => s.trim().toLowerCase())
    .filter((t) => t && VALID_LP_STEPS.has(t));
}

function renderLpOrderUI() {
  const list = $("lp-order-list");
  if (!list) return;
  const tokens = getParsedLpTokens();

  list.replaceChildren();
  tokens.forEach((tok, idx) => {
    const pill = document.createElement("span");
    pill.className = "lp-step-pill";

    const num = document.createElement("span");
    num.className = "lp-step-num";
    num.textContent = `${idx + 1}.`;

    const txt = document.createElement("span");
    txt.textContent = LP_LABELS[tok] || tok;

    pill.append(num, txt);

    if (tokens.length > 1) {
      const leftBtn = document.createElement("button");
      leftBtn.type = "button";
      leftBtn.className = "lp-move-btn";
      leftBtn.dataset.index = String(idx);
      leftBtn.dataset.dir = "-1";
      leftBtn.setAttribute("aria-label", `Move ${tok} earlier`);
      leftBtn.textContent = "<";
      leftBtn.disabled = idx === 0;

      const rightBtn = document.createElement("button");
      rightBtn.type = "button";
      rightBtn.className = "lp-move-btn";
      rightBtn.dataset.index = String(idx);
      rightBtn.dataset.dir = "1";
      rightBtn.setAttribute("aria-label", `Move ${tok} later`);
      rightBtn.textContent = ">";
      rightBtn.disabled = idx === tokens.length - 1;

      pill.append(leftBtn, rightBtn);
    }

    list.appendChild(pill);
  });
}

if ($("lp-order-list")) {
  $("lp-order-list").addEventListener("click", (e) => {
    const btn = e.target.closest(".lp-move-btn");
    if (!btn || btn.disabled) return;
    const idx = Number(btn.dataset.index);
    const dir = Number(btn.dataset.dir);
    const nextIdx = idx + dir;
    const tokens = getParsedLpTokens();
    if (!Number.isInteger(idx) || nextIdx < 0 || nextIdx >= tokens.length) return;
    [tokens[idx], tokens[nextIdx]] = [tokens[nextIdx], tokens[idx]];
    $("cfg-lp").value = tokens.join(",");
    renderLpOrderUI();
    onProfileChanged();
  });
}

document.querySelectorAll(".lp-preset-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    $("cfg-lp").value = btn.dataset.lp || "native_if_original,native,english,original";
    if (btn.dataset.uoa !== undefined) {
      $("cfg-uoa").checked = btn.dataset.uoa === "1";
    }
    renderLpOrderUI();
    onProfileChanged();
  });
});

$("cfg-lp").addEventListener("input", renderLpOrderUI);

document.querySelectorAll(".quick-pill:not(.lp-preset-btn)").forEach((btn) => {
  btn.addEventListener("click", () => {
    selectPreviewTitle({
      id: btn.dataset.id,
      mediaType: btn.dataset.type,
      title: btn.dataset.title,
    });
  });
});

$("btn-clear-title").addEventListener("click", () => {
  previewRequestSeq += 1;
  selectedTitle = null;
  clearLiveImages();
  $("preview-logo").textContent = "UNIFIED TITLE";
  $("search-results").hidden = true;
  $("btn-clear-title").hidden = true;
  updateLocalOverlayPreview();
});

$("btn-search").addEventListener("click", runTitleSearch);
$("search-query").addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    runTitleSearch();
  } else if (e.key === "Escape") {
    $("search-results").hidden = true;
  }
});

document.querySelectorAll(".copy-btn").forEach((btn) => {
  btn.addEventListener("click", async () => {
    const targetId = btn.dataset.copyTarget;
    const input = targetId ? $(targetId) : null;
    if (!input || !input.value) return;
    try {
      if (!navigator.clipboard?.writeText) throw new Error("clipboard_unavailable");
      await navigator.clipboard.writeText(input.value);
      const prev = btn.textContent;
      btn.textContent = "Copied";
      setTimeout(() => {
        btn.textContent = prev;
      }, 1500);
    } catch {
      input.select();
      $("setup-feedback").textContent = "Clipboard restricted; selected template for manual copy.";
    }
  });
});

$("config-form").addEventListener("submit", (e) => e.preventDefault());
$("config-form").addEventListener("input", onProfileChanged);
$("cfg-worker-url").addEventListener("change", loadHealth);
$("toggle-safe").addEventListener("change", updateLocalOverlayPreview);
$("btn-generate").addEventListener("click", generateTemplates);

$("btn-export").addEventListener("click", async () => {
  const exported = Object.fromEntries(readNonSecretQueryParams().entries());
  const text = JSON.stringify(exported, null, 2);
  try {
    if (!navigator.clipboard?.writeText) throw new Error("clipboard_unavailable");
    await navigator.clipboard.writeText(text);
    $("setup-feedback").textContent = "Non-secret configuration JSON copied to clipboard.";
  } catch {
    $("setup-feedback").textContent = "Clipboard access unavailable; copy settings manually.";
  }
});

$("btn-import").addEventListener("click", () => {
  const raw = window.prompt("Paste exported UnifiedPoster non-secret JSON:");
  if (!raw) return;
  try {
    const parsed = JSON.parse(raw);
    const inputMap = {
      lp: "cfg-lp",
      ol: "cfg-ol",
      mw: "cfg-mw",
      tw: "cfg-tw",
      lmwr: "cfg-lmwr",
      lmhr: "cfg-lmhr",
      lbr: "cfg-lbr",
    };
    for (const [k, id] of Object.entries(inputMap)) {
      if (typeof parsed[k] === "string" || typeof parsed[k] === "number") {
        $(id).value = String(parsed[k]);
      }
    }
    document.querySelectorAll(".custom-select").forEach((wrap) => {
      const key = wrap.dataset.input.replace("cfg-", "");
      if (typeof parsed[key] === "string") setCustomSelectValue(wrap, parsed[key]);
    });
    if (parsed.uoa !== undefined) $("cfg-uoa").checked = parsed.uoa === "1" || parsed.uoa === true;
    if (parsed.rdm !== undefined) $("cfg-rdm").checked = parsed.rdm === "1" || parsed.rdm === true;
    if (parsed._sm !== undefined) $("cfg-lsm").checked = parsed._sm !== "hidden";
    renderLpOrderUI();
    onProfileChanged();
    validateFormInputs();
    $("setup-feedback").textContent = "Imported non-secret profile settings.";
  } catch {
    $("setup-feedback").className = "feedback-line is-error";
    $("setup-feedback").textContent = "Invalid JSON configuration import.";
  }
});

const headerEl = $("top");
if (headerEl && typeof ResizeObserver !== "undefined") {
  new ResizeObserver(syncScrollOffset).observe(headerEl);
}
window.addEventListener("resize", syncScrollOffset, { passive: true });
syncScrollOffset();
renderLpOrderUI();
updateLocalOverlayPreview();
loadHealth();
setupScrollToTop();
