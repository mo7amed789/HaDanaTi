$ErrorActionPreference = 'Stop'

Write-Host 'This prepares the separate Cloudflare D1 database for the staging environment.'
Write-Host 'It does not deploy the Worker and does not modify the production database.'

$databaseName = 'hadanaty-staging'
$existing = npx wrangler d1 list --json | ConvertFrom-Json | Where-Object { $_.name -eq $databaseName } | Select-Object -First 1
if (-not $existing) {
  $created = npx wrangler d1 create $databaseName | Out-String
  Write-Host $created
  throw 'Cloudflare returned the new database details above. Add its database_id to wrangler.toml, then rerun this script to apply migrations.'
}

$databaseId = $existing.uuid
if (-not $databaseId) { throw "Could not resolve the id for $databaseName." }

$configPath = Join-Path $PSScriptRoot '..\wrangler.toml'
$config = Get-Content $configPath -Raw
$config = $config.Replace('REPLACE_WITH_STAGING_D1_DATABASE_ID', $databaseId)
Set-Content -Path $configPath -Value $config -NoNewline

npx wrangler d1 migrations apply $databaseName --remote --env staging
Write-Host 'Staging D1 is ready. Set staging-only JWT_SECRET and owner secrets before a staging deploy.'
