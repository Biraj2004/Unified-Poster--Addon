<#
.SYNOPSIS
Deploys UnifiedPoster to Cloudflare Workers Free and syncs Worker secrets from local .dev.vars
without echoing secret values to stdout or requiring a payment card.
#>

$ErrorActionPreference = "Stop"

$repoRoot = Split-Path -Parent $PSScriptRoot
Push-Location $repoRoot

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

  Write-Host "2/4 Reading secret keys from local .dev.vars (values redacted)..."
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

  Write-Host "3/4 Deploying UnifiedPoster Worker (card-free Workers Free + Images Free)..."
  & npm run deploy
  if ($LASTEXITCODE -ne 0) {
    throw "Cloudflare Worker deployment failed."
  }

  Write-Host "4/4 Syncing configured secrets to Worker 'unifiedposter'..."
  foreach ($secretName in $allowedSecrets) {
    if ($vars.ContainsKey($secretName)) {
      $secretVal = $vars[$secretName]
      & npx cf workers secrets update $secretName --worker unifiedposter --type secret_text --text $secretVal | Out-Null
      if ($LASTEXITCODE -ne 0) {
        throw "Failed to sync secret '$secretName'."
      }
      Write-Host "  - Synced $secretName"
    }
  }

  Write-Host ""
  Write-Host "Deployment and secret sync completed."
  Write-Host "Next recommended lockdown steps:"
  Write-Host "  1. Open your deployed Worker URL (https://unifiedposter.<your-subdomain>.workers.dev/)."
  Write-Host "  2. Generate your sealed /up1.<token>/poster?... Global One-URL template."
  Write-Host "  3. Set REQUIRE_SIGNED_PUBLIC_URLS='true' in Worker Variables (Cloudflare Dashboard -> Settings -> Variables and Secrets)"
  Write-Host "     so strangers and bots cannot use server keys or free-tier quota."
} finally {
  Pop-Location
}
