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

function resolveWorkerOrigin() {
  const custom = $("cfg-worker-url").value.trim();
  if (!custom) {
    return window.location.origin;
  }
  try {
    const parsed = new URL(custom);
    const isLocalHttp =
      parsed.protocol === "http:" &&
      (parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost");
    if (parsed.protocol !== "https:" && !isLocalHttp) {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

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
  return params;
}

function updateLocalPreview() {
  const canvas = $("preview-canvas");
  const badge = $("preview-badge");
  const logo = $("preview-logo");
  const meta = $("preview-meta");

  canvas.className = "canvas-frame";
  if (currentShape === "landscape") canvas.classList.add("landscape");
  else if (currentShape === "thumbnail") canvas.classList.add("thumbnail");
  else if (currentShape === "logo") canvas.classList.add("logo-mode");

  if ($("toggle-safe").checked) canvas.classList.add("show-safe");

  const showBadge =
    currentShape === "landscape"
      ? $("cfg-lsm").checked && $("cfg-bp").value !== "hidden"
      : currentShape === "poster"
        ? $("cfg-rdm").checked
        : currentShape === "thumbnail";

  badge.hidden = !showBadge;
  badge.textContent = currentShape === "thumbnail" ? "Manga Canon" : "8.7";

  logo.hidden = currentShape === "thumbnail";
  const lmwr = clampNumeric($("cfg-lmwr").value, 0.76, 0.25, 0.95);
  const lbr = clampNumeric($("cfg-lbr").value, 0.07, 0.02, 0.25);
  logo.style.maxWidth = `${Math.round(lmwr * 100)}%`;
  logo.style.bottom = currentShape === "logo" ? "50%" : `${Math.round(lbr * 100)}%`;
  logo.style.transform = currentShape === "logo" ? "translate(-50%, 50%)" : "translateX(-50%)";
  logo.classList.toggle("soft-shadow", $("cfg-lsh").value !== "off");

  const preset = $("cfg-preset").value;
  const fmt = $("cfg-fmt").value.toUpperCase();
  meta.textContent = `Local CSS approximation · ${currentShape} · ${preset} · ${fmt}`;
}

async function loadHealth() {
  const pill = $("health-status");
  const origin = resolveWorkerOrigin();
  if (!origin) {
    pill.textContent = "Invalid Worker URL";
    return;
  }
  try {
    const res = await fetch(`${origin}/api/health`);
    if (!res.ok) throw new Error("not_ok");
    const data = await res.json();
    pill.textContent = data.ok
      ? `Ready · v${data.version} (${data.rendererVersion})`
      : "Degraded";
  } catch {
    pill.textContent = window.location.hostname.endsWith("github.io")
      ? "Static Mode · Enter Worker URL for up1."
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

  const hasAnyKey = Boolean(
    payload.tmdbApiKey || payload.tvdbApiKey || payload.mdblistApiKey || payload.fanartApiKey,
  );

  if (!hasAnyKey) {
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
    const res = await fetch(`${workerOrigin}/api/setup`, {
      method: "POST",
      headers: { "content-type": "application/json" },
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
    btn.hidden = false;
    btn.classList.toggle("visible", show);
  };
  window.addEventListener("scroll", toggle, { passive: true });
  btn.addEventListener("click", () => {
    window.scrollTo({ top: 0, behavior: reducedMotion ? "auto" : "smooth" });
  });
  toggle();
}

const headerEl = $("top");
if (headerEl && typeof ResizeObserver !== "undefined") {
  new ResizeObserver(syncScrollOffset).observe(headerEl);
}
window.addEventListener("resize", syncScrollOffset, { passive: true });
syncScrollOffset();

document.querySelectorAll(".shape-tab").forEach((btn) => {
  btn.addEventListener("click", () => {
    currentShape = btn.dataset.shape || "poster";
    document.querySelectorAll(".shape-tab").forEach((other) => {
      other.setAttribute("aria-pressed", String(other === btn));
    });
    updateLocalPreview();
  });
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

$("config-form").addEventListener("input", updateLocalPreview);
$("cfg-worker-url").addEventListener("change", loadHealth);
$("toggle-safe").addEventListener("change", updateLocalPreview);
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
    const map = {
      psa: "cfg-psa",
      apa: "cfg-apa",
      preset: "cfg-preset",
      fmt: "cfg-fmt",
      lp: "cfg-lp",
      ol: "cfg-ol",
      mw: "cfg-mw",
      tw: "cfg-tw",
      lfit: "cfg-lfit",
      lsh: "cfg-lsh",
      lmwr: "cfg-lmwr",
      lmhr: "cfg-lmhr",
      lbr: "cfg-lbr",
      bp: "cfg-bp",
    };
    for (const [k, id] of Object.entries(map)) {
      if (typeof parsed[k] === "string" || typeof parsed[k] === "number") {
        $(id).value = String(parsed[k]);
      }
    }
    if (parsed.uoa !== undefined) $("cfg-uoa").checked = parsed.uoa === "1" || parsed.uoa === true;
    if (parsed.rdm !== undefined) $("cfg-rdm").checked = parsed.rdm === "1" || parsed.rdm === true;
    if (parsed._sm !== undefined) $("cfg-lsm").checked = parsed._sm !== "hidden";
    updateLocalPreview();
    validateFormInputs();
    $("setup-feedback").textContent = "Imported non-secret profile settings.";
  } catch {
    $("setup-feedback").className = "feedback-line is-error";
    $("setup-feedback").textContent = "Invalid JSON configuration import.";
  }
});

updateLocalPreview();
loadHealth();
setupScrollToTop();
