# Privacy Policy

1. **No Accounts or Browser Tracking:** UnifiedPoster uses no cookies, no `localStorage`/`sessionStorage`, no analytics scripts, and sets `Referrer-Policy: no-referrer`.
2. **Ephemeral Credential Handling:** Sealed `up1.` tokens carry user keys encrypted in the URL path; keys are decrypted solely in isolate memory for the active request and are never written to R2 keys, cache keys, or logs.
3. **Tenant-Isolated Caching:** Requests carrying a sealed `up1.` token partition R2 and edge cache keys by a 16-char SHA-256 digest of the token (`tenantScope`), preventing cross-tenant artwork leakage.
4. **Third-Party Providers:** Uncached artwork/metadata lookups contact configured providers (TMDB, TVDB, Fanart.tv, Kitsu, AniList, MDBList) subject to those providers' own policies.
