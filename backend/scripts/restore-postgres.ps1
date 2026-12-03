param(
  [Parameter(Mandatory=$true)]
  [string]$DatabaseUrl,
  [Parameter(Mandatory=$true)]
  [string]$DumpFile
)

$ErrorActionPreference = "Stop"
if (-not (Test-Path $DumpFile)) {
  throw "Backup dump not found: $DumpFile"
}

& "C:\Program Files\PostgreSQL\15\bin\pg_restore.exe" "--dbname=$DatabaseUrl" "--clean" "--if-exists" "--no-owner" "$DumpFile"
if ($LASTEXITCODE -ne 0) {
  throw "PostgreSQL restore failed."
}

Write-Output "Restore completed into the configured database."
