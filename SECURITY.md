# Security Policy

## Security Controls

- **Encrypted Tenant Tokens (`up1.`):** Optional user provider keys and preset settings are sealed via HKDF-SHA-256 + AES-256-GCM (`src/security/signing.ts`) using `POSTER_SIGNING_SECRET`, opened ephemerally in isolate memory.
- **HMAC-SHA-256 Signed Requests:** Supports signed artwork query verification (`verifyArtworkSignature`) with constant-time comparison and bounded expiry (`exp`).
- **SSRF & Open-Proxy Prevention:** External URLs must be HTTPS without credentials, custom ports, fragments, IP literals, or private/reserved domains (`src/shared/http.ts`). Upstream fetches use `redirect: "manual"` and bounded byte/time limits.
- **Rate Limiting & Abuse Mitigation:** `PUBLIC_ARTWORK_LIMIT` bounds uncached bursts; URLs `> 4096` bytes and query strings with `> 48` params are rejected (`src/security/validation.ts`).
- **Strict CSP & Telemetry Suppression:** `public/_headers` sets `default-src 'self'`, `frame-ancestors 'none'`, `Referrer-Policy: no-referrer`, and `cloudflare.config.ts` disables Worker telemetry (`observability: { enabled: false }`).

## Reporting Vulnerabilities

Do not publish live API keys, `up1.` tokens, or private addon URLs in public issues. Contact **Biraj Sarkar** (`birajsarkar67@gmail.com`).
