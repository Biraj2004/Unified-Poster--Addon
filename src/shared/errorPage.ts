export interface PosterErrorPageOptions {
  readonly statusCode: number;
  readonly title: string;
  readonly message: string;
  readonly path?: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function acceptsHtmlErrorPage(request: Request, url: URL): boolean {
  const accept = request.headers.get("accept") ?? "";
  if (
    url.pathname.startsWith("/api/") ||
    url.pathname.endsWith(".json") ||
    accept.includes("application/json")
  ) {
    return false;
  }
  return accept.includes("text/html");
}

function resolveBadge(statusCode: number): {
  readonly label: string;
  readonly color: string;
  readonly bg: string;
  readonly border: string;
} {
  if (statusCode === 501) {
    return {
      label: "Not Implemented",
      color: "#b45309",
      bg: "rgba(245, 158, 11, 0.12)",
      border: "rgba(245, 158, 11, 0.3)",
    };
  }
  if (statusCode >= 500) {
    return {
      label: "Server Error",
      color: "#b91c1c",
      bg: "rgba(239, 68, 68, 0.12)",
      border: "rgba(239, 68, 68, 0.3)",
    };
  }
  return {
    label: statusCode === 404 ? "Not Found" : statusCode === 403 ? "Forbidden" : "Bad Request",
    color: "#0f766e",
    bg: "rgba(13, 148, 136, 0.12)",
    border: "rgba(13, 148, 136, 0.3)",
  };
}

export function renderPosterErrorPage(options: PosterErrorPageOptions): string {
  const { statusCode, title, message, path } = options;
  const badge = resolveBadge(statusCode);

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
  <title>${statusCode} — ${escapeHtml(title)} | UnifiedPoster</title>
  <meta name="robots" content="noindex, nofollow" />
  <meta name="referrer" content="no-referrer" />
  <meta name="theme-color" content="#0d9488" />
  <style>
    :root {
      --bg: #f3f7f6;
      --card: #ffffff;
      --surface: #f8fbfa;
      --ink: #111c1e;
      --muted: #4b5d60;
      --border: #d5e2df;
      --accent: #0d9488;
      --accent-hover: #0f766e;
    }
    *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
    html, body {
      min-height: 100dvh;
      background: radial-gradient(880px 420px at 50% -10%, rgba(13, 148, 136, 0.12), transparent 65%), var(--bg);
      color: var(--ink);
      font-family: "Segoe UI", system-ui, -apple-system, BlinkMacSystemFont, sans-serif;
      -webkit-font-smoothing: antialiased;
    }
    body {
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 20px 14px;
    }
    .card {
      width: 100%;
      max-width: 520px;
      background: var(--card);
      border: 1px solid var(--border);
      border-top: 3px solid var(--accent);
      border-radius: 16px;
      padding: 28px 26px 24px;
      box-shadow: 0 2px 4px rgba(17, 28, 30, 0.05), 0 18px 36px -14px rgba(17, 28, 30, 0.14);
    }
    .topbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding-bottom: 16px;
      border-bottom: 1px solid var(--border);
      margin-bottom: 20px;
    }
    .brand {
      display: inline-flex;
      align-items: center;
      gap: 10px;
      text-decoration: none;
      color: var(--ink);
      font-size: 14px;
      font-weight: 700;
    }
    .repo-link {
      font-size: 12px;
      font-weight: 600;
      color: var(--muted);
      text-decoration: none;
      padding: 6px 10px;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: var(--surface);
      transition: all 0.15s ease;
    }
    .repo-link:hover {
      color: var(--ink);
      background: #e6f2ef;
    }
    .badge {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 4px 10px;
      border-radius: 999px;
      font-family: ui-monospace, Menlo, Consolas, monospace;
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      color: ${badge.color};
      background: ${badge.bg};
      border: 1px solid ${badge.border};
      margin-bottom: 14px;
    }
    h1 {
      font-size: 24px;
      line-height: 1.25;
      font-weight: 700;
      margin-bottom: 8px;
    }
    .desc {
      font-size: 14px;
      line-height: 1.6;
      color: var(--muted);
      margin-bottom: 16px;
    }
    .path-box {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 8px 12px;
      font-family: ui-monospace, Menlo, Consolas, monospace;
      font-size: 11.5px;
      color: var(--muted);
      word-break: break-all;
      margin-bottom: 20px;
    }
    .path-box code { color: var(--ink); font-weight: 600; }
    .actions {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 10px;
      margin-bottom: 20px;
    }
    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-height: 42px;
      padding: 10px 14px;
      border-radius: 10px;
      font-size: 13px;
      font-weight: 600;
      text-decoration: none;
      cursor: pointer;
      transition: transform 0.14s ease, box-shadow 0.16s ease, background-color 0.15s ease;
    }
    .btn:focus-visible, .repo-link:focus-visible, .footer-stack a:focus-visible {
      outline: 2px solid var(--accent);
      outline-offset: 2px;
    }
    .btn-primary {
      grid-column: 1 / -1;
      background: var(--accent);
      color: #ffffff;
      border: 1px solid #0f766e;
      box-shadow: 0 6px 16px rgba(13, 148, 136, 0.24), inset 0 1px 0 rgba(255, 255, 255, 0.18);
    }
    .btn-primary:hover {
      background: var(--accent-hover);
      transform: translateY(-1px);
      box-shadow: 0 10px 22px rgba(13, 148, 136, 0.3);
    }
    .btn-secondary {
      background: var(--surface);
      color: var(--ink);
      border: 1px solid var(--border);
      box-shadow: 0 2px 6px rgba(17, 28, 30, 0.06);
    }
    .btn-secondary:hover {
      background: #e6f2ef;
      transform: translateY(-1px);
    }
    .footer-stack {
      border-top: 1px solid var(--border);
      padding-top: 16px;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 7px;
      font-size: 11.5px;
      line-height: 1.5;
      color: var(--muted);
      text-align: center;
    }
    .footer-row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: center;
      gap: 5px 10px;
    }
    .footer-stack a {
      color: var(--ink);
      font-weight: 600;
      text-decoration: none;
    }
    .footer-stack a:hover {
      color: var(--accent);
      text-decoration: underline;
    }
    .sep { color: var(--border); user-select: none; }
    @media (max-width: 440px) {
      .card { padding: 22px 16px 20px; }
      .actions { grid-template-columns: 1fr; }
    }
  </style>
</head>
<body>
  <main class="card">
    <header class="topbar">
      <a href="/" class="brand">UnifiedPoster</a>
      <a href="https://github.com/Biraj2004/Unified-Poster--Addon" target="_blank" rel="noopener noreferrer" class="repo-link">GitHub &#8599;</a>
    </header>
    <div class="badge">${statusCode} • ${badge.label}</div>
    <h1>${escapeHtml(title)}</h1>
    <p class="desc">${escapeHtml(message)}</p>
    ${path ? `<div class="path-box">Target: <code>${escapeHtml(path)}</code></div>` : ""}
    <div class="actions">
      <a href="https://biraj2004.github.io/Unified-Poster--Addon/" class="btn btn-primary">Open Static Configurator</a>
      <a href="/api/health" class="btn btn-secondary">Worker Health JSON</a>
      <a href="https://github.com/Biraj2004/Unified-Poster--Addon#readme" target="_blank" rel="noopener noreferrer" class="btn btn-secondary">Documentation &#8599;</a>
    </div>
    <footer class="footer-stack">
      <div class="footer-row">
        <span>Built by <a href="https://iambiraj.vercel.app" target="_blank" rel="noopener noreferrer">Biraj Sarkar</a></span>
        <span class="sep">•</span>
        <a href="https://github.com/Biraj2004/Unified-Poster--Addon/blob/main/LICENSE" target="_blank" rel="noopener noreferrer">AGPL-3.0-or-later</a>
      </div>
      <div class="footer-row">
        <span>Hosted Suite:</span>
        <a href="https://uni-metadata-sync.newkid.workers.dev/" target="_blank" rel="noopener noreferrer">UnifiedMeta</a>
        <span class="sep">•</span>
        <a href="https://dupur-matinee.newkid.workers.dev/" target="_blank" rel="noopener noreferrer">Dupur Matinee</a>
        <span class="sep">•</span>
        <a href="https://torbox-library-sync-addon.vercel.app/" target="_blank" rel="noopener noreferrer">Torbox Library Sync</a>
        <span class="sep">•</span>
        <a href="https://nuvio-web-enhanced-rho.vercel.app/" target="_blank" rel="noopener noreferrer">Nuvio Web</a>
      </div>
      <div class="footer-row">
        <span>Stateless Edge Artwork • Public Data Only</span>
        <span class="sep">•</span>
        <a href="https://github.com/Biraj2004/Unified-Poster--Addon/blob/main/PRIVACY.md" target="_blank" rel="noopener noreferrer">Privacy</a>
        <span class="sep">•</span>
        <a href="https://github.com/Biraj2004/Unified-Poster--Addon/blob/main/SECURITY.md" target="_blank" rel="noopener noreferrer">Security</a>
      </div>
    </footer>
  </main>
</body>
</html>`;
}

export function htmlErrorPageResponse(options: PosterErrorPageOptions): Response {
  return new Response(renderPosterErrorPage(options), {
    status: options.statusCode,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
      "x-frame-options": "DENY",
      "referrer-policy": "no-referrer",
      "content-security-policy":
        "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
    },
  });
}
