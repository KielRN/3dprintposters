# Build only the dev Stripe receiver. No local provider credentials or .env files are uploaded.
$ErrorActionPreference = "Stop"
$dev = "app-3dprintyou-dev"
$sa = "dev-stripe-webhook@app-3dprintyou-dev.iam.gserviceaccount.com"
Push-Location (Join-Path $PSScriptRoot "../..")
try {
    npm --workspace apps/functions run build
    if ($LASTEXITCODE) { throw "Functions build failed" }
    $stage = Join-Path ".tmp" ("stripe-dev-" + [guid]::NewGuid())
    New-Item -ItemType Directory -Path "$stage/lib" -Force | Out-Null
    Copy-Item -Path "apps/functions/lib/*.js" -Destination "$stage/lib"
    $pkg = Get-Content "apps/functions/package.json" -Raw | ConvertFrom-Json
    $pkg | Select-Object name,version,main,engines,dependencies | ConvertTo-Json -Depth 5 |
        Set-Content -Encoding ascii "$stage/package.json"
    gcloud functions deploy stripeWebhook --gen2 --project=$dev --region=us-central1 --runtime=nodejs22 `
        --source=$stage --entry-point=stripeWebhook --trigger-http --allow-unauthenticated `
        --service-account=$sa --set-env-vars="GCLOUD_PROJECT=$dev" `
        --set-secrets="STRIPE_WEBHOOK_SECRET=STRIPE_WEBHOOK_SECRET:latest" --max-instances=2 `
        --quiet --format="value(state,url)"
    if ($LASTEXITCODE) { throw "Dev Stripe deployment failed" }
} finally {
    Pop-Location
}
