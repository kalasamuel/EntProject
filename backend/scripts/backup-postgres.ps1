param(
  [Parameter(Mandatory=$true)]
  [string]$DatabaseUrl,
  [string]$BackupDirectory = (Join-Path $PSScriptRoot "..\backups")
)

$ErrorActionPreference = "Stop"
New-Item -ItemType Directory -Force -Path $BackupDirectory | Out-Null
$timestamp = Get-Date -Format "yyyyMMdd-HHmmss"
$dumpFile = Join-Path $BackupDirectory "edtech-$timestamp.dump"

& "C:\Program Files\PostgreSQL\15\bin\pg_dump.exe" "--dbname=$DatabaseUrl" "--format=custom" "--file=$dumpFile"
if ($LASTEXITCODE -ne 0) {
  throw "PostgreSQL backup failed."
}

$sha256 = (Get-FileHash -Algorithm SHA256 -Path $dumpFile).Hash.ToLower()
Set-Content -Path "$dumpFile.sha256" -Value "$sha256  $([System.IO.Path]::GetFileName($dumpFile))"
Write-Output "Backup created: $dumpFile"
Write-Output "SHA-256: $sha256"
