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

function Expand-SafeZipArchive($ArchivePath, $DestinationDirectory) {
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  $baseDirectory = [System.IO.Path]::GetFullPath($DestinationDirectory)
  $basePrefix = $baseDirectory.TrimEnd([char[]]@("\", "/")) + [System.IO.Path]::DirectorySeparatorChar
  [System.IO.Directory]::CreateDirectory($baseDirectory) | Out-Null
  $archive = [System.IO.Compression.ZipFile]::OpenRead($ArchivePath)
  try {
    foreach ($entry in $archive.Entries) {
      $entryPath = $entry.FullName.Replace("/", [System.IO.Path]::DirectorySeparatorChar)
      if ([System.IO.Path]::IsPathRooted($entryPath)) {
        throw "Media archive contains an absolute path."
      }
      $destinationPath = [System.IO.Path]::GetFullPath((Join-Path $baseDirectory $entryPath))
      if (-not $destinationPath.StartsWith($basePrefix, [System.StringComparison]::OrdinalIgnoreCase)) {
        throw "Media archive contains a path outside the restore staging directory."
      }

      if ($entry.FullName.EndsWith("/")) {
        [System.IO.Directory]::CreateDirectory($destinationPath) | Out-Null
        continue
      }

      $parentDirectory = [System.IO.Path]::GetDirectoryName($destinationPath)
      [System.IO.Directory]::CreateDirectory($parentDirectory) | Out-Null
      $sourceStream = $entry.Open()
      try {
        $destinationStream = [System.IO.File]::Open(
          $destinationPath,
          [System.IO.FileMode]::CreateNew,
          [System.IO.FileAccess]::Write,
          [System.IO.FileShare]::None
        )
        try {
          $sourceStream.CopyTo($destinationStream)
        } finally {
          $destinationStream.Dispose()
        }
      } finally {
        $sourceStream.Dispose()
      }
    }
  } finally {
    $archive.Dispose()
  }
}

Assert-Checksum $DumpFile
Assert-Checksum $MediaArchive

$pgRestore = (Get-Command pg_restore.exe -ErrorAction Stop).Source
$psql = (Get-Command psql.exe -ErrorAction Stop).Source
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

  $emptyCheckSql = @"
SELECT
  (SELECT COUNT(*) FROM pg_namespace WHERE nspname !~ '^pg_' AND nspname NOT IN ('information_schema', 'public')) +
  (SELECT COUNT(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname !~ '^pg_' AND n.nspname <> 'information_schema') +
  (SELECT COUNT(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname !~ '^pg_' AND n.nspname <> 'information_schema') +
  (SELECT COUNT(*) FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace WHERE n.nspname !~ '^pg_' AND n.nspname <> 'information_schema');
"@ -replace "\s+", " "
  $existingObjects = & $psql -X -A -t "--set=ON_ERROR_STOP=1" "--dbname=$safeDatabaseUrl" "--command=$emptyCheckSql"
  if ($LASTEXITCODE -ne 0) {
    throw "Unable to verify that the restore database is empty."
  }
  if ([int]($existingObjects -join "").Trim() -ne 0) {
    throw "Restore database must not contain user schemas or objects."
  }

  if (Test-Path -LiteralPath $MediaRestoreDirectory -PathType Container) {
    if (Get-ChildItem -LiteralPath $MediaRestoreDirectory -Force | Select-Object -First 1) {
      throw "Media restore directory must be empty: $MediaRestoreDirectory"
    }
  } else {
    New-Item -ItemType Directory -Force -Path $MediaRestoreDirectory | Out-Null
  }

  New-Item -ItemType Directory -Path $workingDirectory | Out-Null
  Expand-SafeZipArchive $MediaArchive $expandedMedia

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
