<#
.SYNOPSIS
Atomically deploys UnifiedPoster to Cloudflare Workers Free and uploads only the allowed
runtime secrets from local .dev.vars via an ephemeral gitignored --secrets-file JSON,
never passing secrets in CLI flags, never uploading local test manifest URLs, and never
echoing secret values to stdout.
#>

param(
  [switch]$Lock
)

$ErrorActionPreference = "Stop"

$repoRoot = Split-Path -Parent $PSScriptRoot
Push-Location $repoRoot

$tempSecretsPath = Join-Path $repoRoot ".cloudflare\.deploy-secrets.json"
$prevLockEnv = $env:REQUIRE_SIGNED_PUBLIC_URLS

try {
  Write-Host "1/4 Checking Cloudflare CLI authentication..."
  $whoamiJson = & npx cf auth whoami 2>&1
  if ($LASTEXITCODE -ne 0 -or ($whoamiJson -match '"authenticated":\s*false')) {
    Write-Host ""
    Write-Host "Cloudflare CLI is not authenticated yet."
    Write-Host "Run: npx cf auth login"
    Write-Host "Then re-run: npm run deploy:setup"
    exit 1
  }

  $devVarsPath = Join-Path $repoRoot ".dev.vars"
  if (-not (Test-Path $devVarsPath)) {
    Write-Host "Missing .dev.vars in repo root. Copy .dev.vars.example to .dev.vars and populate your keys first."
    exit 1
  }

  Write-Host "2/4 Filtering allowed runtime secrets from local .dev.vars (values redacted)..."
  $vars = @{}
  foreach ($line in Get-Content -Path $devVarsPath -Encoding UTF8) {
    $trimmed = $line.Trim()
    if (-not $trimmed -or $trimmed.StartsWith("#")) { continue }
    $idx = $trimmed.IndexOf("=")
    if ($idx -lt 1) { continue }
    $key = $trimmed.Substring(0, $idx).Trim()
    $val = $trimmed.Substring($idx + 1).Trim()
    if (
      ($val.StartsWith('"') -and $val.EndsWith('"') -and $val.Length -ge 2) -or
      ($val.StartsWith("'") -and $val.EndsWith("'") -and $val.Length -ge 2)
    ) {
      $val = $val.Substring(1, $val.Length - 2)
    }
    if ($val) {
      $vars[$key] = $val
    }
  }

  $allowedSecrets = @(
    "ADMIN_TOKEN",
    "POSTER_SIGNING_SECRET",
    "TMDB_API_KEY",
    "TVDB_API_KEY",
    "FANART_API_KEY",
    "MDBLIST_API_KEY",
    "MAL_CLIENT_ID"
  )

  $secretPayload = @{}
  $syncedNames = @()
  foreach ($secretName in $allowedSecrets) {
    if ($vars.ContainsKey($secretName)) {
      $secretPayload[$secretName] = $vars[$secretName]
      $syncedNames += $secretName
    }
  }

  if (-not $secretPayload.ContainsKey("ADMIN_TOKEN") -or -not $secretPayload.ContainsKey("POSTER_SIGNING_SECRET")) {
    throw "ADMIN_TOKEN and POSTER_SIGNING_SECRET must both be non-empty in .dev.vars before deploying."
  }

  $cfDir = Split-Path -Parent $tempSecretsPath
  if (-not (Test-Path $cfDir)) {
    New-Item -ItemType Directory -Path $cfDir -Force | Out-Null
  }
  $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
  [System.IO.File]::WriteAllText($tempSecretsPath, ($secretPayload | ConvertTo-Json -Compress), $utf8NoBom)

  $shouldLock = $Lock.IsPresent -or ($vars["REQUIRE_SIGNED_PUBLIC_URLS"] -eq "true")
  $env:REQUIRE_SIGNED_PUBLIC_URLS = if ($shouldLock) { "true" } else { "false" }

  Write-Host ("3/4 Atomically deploying UnifiedPoster Worker (Free mode, locked=" + $env:REQUIRE_SIGNED_PUBLIC_URLS + ")...")
  Write-Host ("    Secret bindings included: " + ($syncedNames -join ", "))
  & npx cf deploy --secrets-file $tempSecretsPath
  if ($LASTEXITCODE -ne 0) {
    throw "Cloudflare Worker deployment failed."
  }

  Write-Host ""
  Write-Host "4/4 Deployment and atomic secret upload succeeded."
  if ($shouldLock) {
    Write-Host "Worker is LOCKED (REQUIRE_SIGNED_PUBLIC_URLS='true'):"
    Write-Host "  - Unsigned /poster, /logo, /thumbnail requests -> 403 signature_required"
    Write-Host "  - Public /api/setup without ADMIN_TOKEN -> 403 setup_locked"
    Write-Host "  - Server-key /api/search without ADMIN_TOKEN or user key -> 403 search_locked"
    Write-Host "  - Only your sealed /up1.<token>/... URLs work."
  } else {
    Write-Host "Next steps to lock your Worker permanently against strangers/bots:"
    Write-Host "  1. Open https://unifiedposter.<your-subdomain>.workers.dev/ in your browser."
    Write-Host "  2. Enter your ADMIN_TOKEN (optional: leave provider boxes blank to use Worker Secrets) and click Generate."
    Write-Host "  3. Copy your sealed /up1.<token>/poster?... Global One-URL into UnifiedMeta."
    Write-Host "  4. Run: npm run deploy:lock"
  }
} finally {
  if ($null -eq $prevLockEnv) {
    Remove-Item Env:REQUIRE_SIGNED_PUBLIC_URLS -ErrorAction SilentlyContinue
  } else {
    $env:REQUIRE_SIGNED_PUBLIC_URLS = $prevLockEnv
  }
  if (Test-Path $tempSecretsPath) {
    Remove-Item -Path $tempSecretsPath -Force -ErrorAction SilentlyContinue
  }
  Pop-Location
}
