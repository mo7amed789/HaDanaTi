# HadanaTi one-command live deploy (Cloudflare Workers + D1).
# Run from the project root:  powershell -ExecutionPolicy Bypass -File scripts\deploy.ps1
# You must be signed in first:  npx wrangler login
# Secrets are entered by you at the prompt. They are never written to a file.
$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')

Write-Host '1) Check Cloudflare sign-in...'
& npx wrangler whoami | Out-Host
if ($LASTEXITCODE -ne 0) { throw 'Not signed in. Run: npx wrangler login' }

Write-Host '2) Create or find the D1 database...'
$listRaw = & npx wrangler d1 list --json 2>$null | Out-String
$dbId = $null
try {
  $dbs = $listRaw | ConvertFrom-Json
  $found = $dbs | Where-Object { $_.name -eq 'hadanaty' } | Select-Object -First 1
  if ($found) { $dbId = $found.uuid }
} catch { }
if (-not $dbId) {
  $createRaw = & npx wrangler d1 create hadanaty 2>&1 | Out-String
  if ($createRaw -match '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}') { $dbId = $Matches[0] }
}
if (-not $dbId) { throw 'Could not get the D1 database id. Create it manually: npx wrangler d1 create hadanaty' }
Write-Host "   D1 id: $dbId"

Write-Host '3) Put the database id in wrangler.toml...'
$toml = Get-Content -Raw wrangler.toml
$toml = $toml -replace 'database_id\s*=.*', ('database_id = "' + $dbId + '"')
Set-Content wrangler.toml $toml -NoNewline

Write-Host '4) Apply the database tables (remote)...'
& npx wrangler d1 migrations apply hadanaty --remote
if ($LASTEXITCODE -ne 0) { throw 'Migration failed.' }

Write-Host '5) Set secrets (type them when asked; they stay only in Cloudflare)...'
Write-Host '   JWT_SECRET: a long random text, at least 32 characters.'
& npx wrangler secret put JWT_SECRET
Write-Host '   PLATFORM_OWNER_EMAIL: your email.'
& npx wrangler secret put PLATFORM_OWNER_EMAIL
Write-Host '   PLATFORM_OWNER_PASSWORD: at least 12 characters.'
& npx wrangler secret put PLATFORM_OWNER_PASSWORD

Write-Host '6) Build the site and deploy...'
& npm run build
if ($LASTEXITCODE -ne 0) { throw 'Build failed.' }
& npx wrangler deploy
if ($LASTEXITCODE -ne 0) { throw 'Deploy failed.' }

Write-Host '7) Check the live site...'
$info = & npx wrangler deployments list 2>$null | Out-String
Write-Host $info
Write-Host 'Done. Open the workers.dev URL above, then open /api/health to confirm.'
Write-Host 'Sign in with the owner email and password you set in step 5.'
