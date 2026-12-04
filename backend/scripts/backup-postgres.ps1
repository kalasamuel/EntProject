param(
  [string]$DatabaseUrl = $env:EDTECH_BACKUP_DATABASE_URL,
  [string]$BackupDirectory = (Join-Path $PSScriptRoot "..\backups"),
  [string]$MediaDirectory = (Join-Path $PSScriptRoot "..\data\uploads"),
  [ValidateRange(1, 3650)]
  [int]$RetentionDays = 30,
  [switch]$EncryptionAtRestConfirmed
)

$ErrorActionPreference = "Stop"

if (-not $EncryptionAtRestConfirmed) {
  throw "Confirm that BackupDirectory is encrypted at rest before creating backups."
}
if (-not $DatabaseUrl) {
  throw "Set EDTECH_BACKUP_DATABASE_URL in the process environment."
}
if (-not (Test-Path -LiteralPath $MediaDirectory -PathType Container)) {
  throw "Media directory not found: $MediaDirectory"
}

$BackupDirectory = [System.IO.Path]::GetFullPath($BackupDirectory)
$mediaRoot = [System.IO.Path]::GetFullPath($MediaDirectory).TrimEnd([char[]]@("\", "/"))
$backupRoot = $BackupDirectory.TrimEnd([char[]]@("\", "/"))
if (
  $backupRoot.Equals($mediaRoot, [System.StringComparison]::OrdinalIgnoreCase) -or
  $backupRoot.StartsWith("$mediaRoot\", [System.StringComparison]::OrdinalIgnoreCase)
) {
  throw "Backup directory must not be the media directory or a child of it."
}

$pgDump = (Get-Command pg_dump.exe -ErrorAction Stop).Source
$timestamp = (Get-Date).ToUniversalTime().ToString("yyyyMMdd-HHmmss")
$backupName = "edtech-$timestamp-$([Guid]::NewGuid().ToString('N').Substring(0, 8))"
$workingDirectory = Join-Path $BackupDirectory ".$backupName.staging"
$databaseDump = Join-Path $workingDirectory "$backupName.dump"
$mediaArchive = Join-Path $workingDirectory "$backupName-media.zip"
$backupPath = Join-Path $BackupDirectory "$backupName.dump"
$mediaPath = Join-Path $BackupDirectory "$backupName-media.zip"
$previousPassword = $env:PGPASSWORD
$backupCompleted = $false

try {
  $connectionUri = [Uri]$DatabaseUrl
  if ($connectionUri.Scheme -notin @("postgres", "postgresql")) {
    throw "EDTECH_BACKUP_DATABASE_URL must be a PostgreSQL connection URI."
  }
  $userInfo = $connectionUri.UserInfo.Split(":", 2)
  $builder = [System.UriBuilder]::new($connectionUri)
  if ($userInfo.Count -eq 2) {
    $builder.UserName = [Uri]::UnescapeDataString($userInfo[0])
    $env:PGPASSWORD = [Uri]::UnescapeDataString($userInfo[1])
  }
  $builder.Password = ""
  $safeDatabaseUrl = $builder.Uri.AbsoluteUri

  New-Item -ItemType Directory -Force -Path $BackupDirectory | Out-Null
  New-Item -ItemType Directory -Path $workingDirectory | Out-Null

  & $pgDump "--dbname=$safeDatabaseUrl" "--format=custom" "--file=$databaseDump"
  if ($LASTEXITCODE -ne 0) {
    throw "PostgreSQL backup failed."
  }

  Add-Type -AssemblyName System.IO.Compression.FileSystem
  [System.IO.Compression.ZipFile]::CreateFromDirectory(
    $MediaDirectory,
    $mediaArchive,
    [System.IO.Compression.CompressionLevel]::Optimal,
    $false
  )
  Move-Item -LiteralPath $databaseDump -Destination $backupPath
  Move-Item -LiteralPath $mediaArchive -Destination $mediaPath

  foreach ($file in @($backupPath, $mediaPath)) {
    $hash = (Get-FileHash -Algorithm SHA256 -LiteralPath $file).Hash.ToLower()
    Set-Content -LiteralPath "$file.sha256" -Value "$hash  $([System.IO.Path]::GetFileName($file))" -Encoding ascii
  }

  $backupCompleted = $true
  $cutoff = (Get-Date).ToUniversalTime().AddDays(-$RetentionDays)
  foreach ($oldDump in Get-ChildItem -LiteralPath $BackupDirectory -Filter "edtech-*.dump" -File) {
    if ($oldDump.LastWriteTimeUtc -lt $cutoff) {
      $oldMedia = Join-Path $BackupDirectory "$($oldDump.BaseName)-media.zip"
      foreach ($oldFile in @(
        $oldDump.FullName,
        "$($oldDump.FullName).sha256",
        $oldMedia,
        "$oldMedia.sha256"
      )) {
        if (Test-Path -LiteralPath $oldFile -PathType Leaf) {
          Remove-Item -LiteralPath $oldFile
        }
      }
    }
  }

  Write-Output "Database backup created: $backupPath"
  Write-Output "Media backup created: $mediaPath"
}
finally {
  if ($null -eq $previousPassword) {
    Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue
  } else {
    $env:PGPASSWORD = $previousPassword
  }
  if (-not $backupCompleted) {
    foreach ($partialFile in @($backupPath, "$backupPath.sha256", $mediaPath, "$mediaPath.sha256")) {
      if (Test-Path -LiteralPath $partialFile -PathType Leaf) {
        Remove-Item -LiteralPath $partialFile
      }
    }
  }
  if (Test-Path -LiteralPath $workingDirectory -PathType Container) {
    Remove-Item -LiteralPath $workingDirectory -Recurse -Force
  }
}
