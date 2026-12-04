param(
  [string]$DatabaseUrl = $env:EDTECH_RESTORE_DATABASE_URL,
  [Parameter(Mandatory=$true)]
  [string]$DumpFile,
  [Parameter(Mandatory=$true)]
  [string]$MediaArchive,
  [Parameter(Mandatory=$true)]
  [string]$MediaRestoreDirectory,
  [switch]$ConfirmTargetIsDisposable
)

$ErrorActionPreference = "Stop"

if (-not $ConfirmTargetIsDisposable) {
  throw "Use -ConfirmTargetIsDisposable only for an isolated, empty restore target."
}
if (-not $DatabaseUrl) {
  throw "Set EDTECH_RESTORE_DATABASE_URL in the process environment."
}
if (-not (Test-Path -LiteralPath $DumpFile -PathType Leaf)) {
  throw "Backup dump not found: $DumpFile"
}
if (-not (Test-Path -LiteralPath $MediaArchive -PathType Leaf)) {
  throw "Media archive not found: $MediaArchive"
}

function Assert-Checksum($FilePath) {
  $checksumPath = "$FilePath.sha256"
  if (-not (Test-Path -LiteralPath $checksumPath -PathType Leaf)) {
    throw "Backup checksum not found: $checksumPath"
  }
  $expected = ((Get-Content -LiteralPath $checksumPath -Raw) -split "\s+")[0].ToLower()
  $actual = (Get-FileHash -Algorithm SHA256 -LiteralPath $FilePath).Hash.ToLower()
  if ($expected -notmatch "^[a-f0-9]{64}$" -or $actual -ne $expected) {
    throw "Backup checksum verification failed: $FilePath"
  }
}

Assert-Checksum $DumpFile
Assert-Checksum $MediaArchive

$pgRestore = (Get-Command pg_restore.exe -ErrorAction Stop).Source
$workingDirectory = Join-Path ([System.IO.Path]::GetTempPath()) ([Guid]::NewGuid().ToString("N"))
$expandedMedia = Join-Path $workingDirectory "media"
$previousPassword = $env:PGPASSWORD

try {
  $connectionUri = [Uri]$DatabaseUrl
  if ($connectionUri.Scheme -notin @("postgres", "postgresql")) {
    throw "EDTECH_RESTORE_DATABASE_URL must be a PostgreSQL connection URI."
  }
  $userInfo = $connectionUri.UserInfo.Split(":", 2)
  $builder = [System.UriBuilder]::new($connectionUri)
  if ($userInfo.Count -eq 2) {
    $builder.UserName = [Uri]::UnescapeDataString($userInfo[0])
    $env:PGPASSWORD = [Uri]::UnescapeDataString($userInfo[1])
  }
  $builder.Password = ""
  $safeDatabaseUrl = $builder.Uri.AbsoluteUri

  if (Test-Path -LiteralPath $MediaRestoreDirectory -PathType Container) {
    if (Get-ChildItem -LiteralPath $MediaRestoreDirectory -Force | Select-Object -First 1) {
      throw "Media restore directory must be empty: $MediaRestoreDirectory"
    }
  } else {
    New-Item -ItemType Directory -Force -Path $MediaRestoreDirectory | Out-Null
  }

  New-Item -ItemType Directory -Path $workingDirectory | Out-Null
  Expand-Archive -LiteralPath $MediaArchive -DestinationPath $expandedMedia

  & $pgRestore "--dbname=$safeDatabaseUrl" "--single-transaction" "--exit-on-error" "--no-owner" "--no-acl" "$DumpFile"
  if ($LASTEXITCODE -ne 0) {
    throw "PostgreSQL restore failed; the target transaction was rolled back."
  }

  Get-ChildItem -LiteralPath $expandedMedia -Force | ForEach-Object {
    Move-Item -LiteralPath $_.FullName -Destination $MediaRestoreDirectory
  }
  Write-Output "Database and media restore completed into the configured disposable targets."
}
finally {
  if ($null -eq $previousPassword) {
    Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue
  } else {
    $env:PGPASSWORD = $previousPassword
  }
  if (Test-Path -LiteralPath $workingDirectory -PathType Container) {
    Remove-Item -LiteralPath $workingDirectory -Recurse -Force
  }
}
