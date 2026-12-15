const $ = (id) => document.getElementById(id);

let currentShape = "poster";

function readNonSecretQueryParams() {
  const params = new URLSearchParams();
  params.set("psa", $("cfg-psa").value);
  params.set("apa", $("cfg-apa").value);
  params.set("preset", $("cfg-preset").value);
  params.set("fmt", $("cfg-fmt").value);
  params.set("lp", $("cfg-lp").value.trim());
  params.set("ol", $("cfg-ol").value.trim() || "en");
  params.set("mw", $("cfg-mw").value.trim());
  params.set("tw", $("cfg-tw").value.trim());
  params.set("lfit", $("cfg-lfit").value);
  params.set("lsh", $("cfg-lsh").value);
  params.set("uoa", $("cfg-uoa").checked ? "1" : "0");
  params.set("rdm", $("cfg-rdm").checked ? "1" : "0");
  params.set("_sm", $("cfg-lsm").checked ? "sash" : "hidden");
  params.set("lmwr", $("cfg-lmwr").value);
  params.set("lmhr", $("cfg-lmhr").value);
  params.set("lbr", $("cfg-lbr").value);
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
  logo.style.maxWidth = `${Math.round(Number($("cfg-lmwr").value || 0.76) * 100)}%`;
  logo.style.bottom = currentShape === "logo" ? "50%" : `${Math.round(Number($("cfg-lbr").value || 0.07) * 100)}%`;
  logo.style.transform = currentShape === "logo" ? "translate(-50%, 50%)" : "translateX(-50%)";
  logo.classList.toggle("soft-shadow", $("cfg-lsh").value !== "off");

  const preset = $("cfg-preset").value;
  const fmt = $("cfg-fmt").value.toUpperCase();
  meta.textContent = `Local CSS approximation · ${currentShape} · ${preset} · ${fmt}`;
}

async function loadHealth() {
  const pill = $("health-status");
  try {
    const res = await fetch("/api/health");
    const data = await res.json();
    pill.textContent = data.ok
      ? `Ready · v${data.version} (${data.rendererVersion})`
      : "Degraded";
  } catch {
    pill.textContent = "Offline";
  }
}

async function generateTemplates() {
  const feedback = $("setup-feedback");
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
    const origin = window.location.origin;
    $("tpl-unifiedmeta").value = `${origin}/poster?id={id}&tmdb_id={tmdb_id?}&imdb_id={imdb_id?}&type={type}&shape={shape}&${queryPreset}`;
    $("tpl-aiometadata").value = `${origin}/poster?tmdb_id={tmdb_id?}&imdb_id={imdb_id?}&stremio_id={id}&type={type}&shape={shape}&${queryPreset}`;
    $("tpl-logo").value = `${origin}/logo?id={id}&tmdb_id={tmdb_id?}&imdb_id={imdb_id?}&type={type}&${queryPreset}`;
    $("tpl-thumbnail").value = `${origin}/thumbnail?id={id}&tmdb_id={tmdb_id?}&imdb_id={imdb_id?}&type={type}&season={season}&episode={episode}&${queryPreset}`;
    $("templates-box").hidden = false;
    feedback.textContent = "Generated public URL templates (no private keys attached).";
    return;
  }

  feedback.textContent = "Sealing private configuration...";
  try {
    const res = await fetch("/api/setup", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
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
  } catch {
    feedback.textContent = "Network error while sealing configuration.";
  }
}

document.querySelectorAll(".shape-tab").forEach((btn) => {
  btn.addEventListener("click", () => {
    currentShape = btn.dataset.shape || "poster";
    document.querySelectorAll(".shape-tab").forEach((other) => {
      other.setAttribute("aria-pressed", String(other === btn));
    });
    updateLocalPreview();
  });
});

$("config-form").addEventListener("input", updateLocalPreview);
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
    $("setup-feedback").textContent = "Clipboard access unavailable; inspect or copy from form settings.";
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
    for (const [k, elId] of Object.entries(map)) {
      if (typeof parsed[k] === "string") $(elId).value = parsed[k];
    }
    if (parsed.uoa !== undefined) $("cfg-uoa").checked = parsed.uoa === "1";
    if (parsed.rdm !== undefined) $("cfg-rdm").checked = parsed.rdm === "1";
    if (parsed._sm !== undefined) $("cfg-lsm").checked = parsed._sm !== "hidden";
    updateLocalPreview();
    $("setup-feedback").textContent = "Imported non-secret configuration.";
  } catch {
    $("setup-feedback").textContent = "Invalid JSON configuration.";
  }
});

loadHealth();
updateLocalPreview();
