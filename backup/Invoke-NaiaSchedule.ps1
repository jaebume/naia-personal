# Windows PowerShell bootstrap for the current user's scheduled backup.
# Resolve PowerShell 7 again after a packaged runtime update.
[CmdletBinding()]
param(
  [Parameter(Mandatory)][string]$Destination,
  [Parameter(Mandatory)][string]$StateDir,
  [Parameter(Mandatory)][string]$PowerShellPath
)
$ErrorActionPreference='Stop'
$tool=Join-Path $PSScriptRoot 'NaiaBackup.ps1'
$choices=@($PowerShellPath, "$env:ProgramFiles\PowerShell\7\pwsh.exe")
function Get-TrustedEngine([string[]]$Paths) {
  foreach ($candidate in $Paths) {
    if (!(Test-Path -LiteralPath $candidate -PathType Leaf)) { continue }
    if ([IO.Path]::GetFileName($candidate) -ne 'pwsh.exe') { continue }
    $sign=Get-AuthenticodeSignature -FilePath $candidate
    if ($sign.Status -ne 'Valid' -or $sign.SignerCertificate.Subject -notmatch '^CN=Microsoft Corporation,') { continue }
    $ver=(Get-Item -LiteralPath $candidate).VersionInfo
    if ($ver.FileMajorPart -lt 7 -or ($ver.FileMajorPart -eq 7 -and $ver.FileMinorPart -lt 4)) { continue }
    return $candidate
  }
}
$engine=Get-TrustedEngine $choices
if (!$engine) {
  $candidates=Get-AppxPackage -Name 'OpenAI.CodexPrimaryRuntime*' |
    Where-Object { $_.PublisherId -eq '3k8sg7r9htsxt' -and $_.InstallLocation } |
    Sort-Object Version -Descending |
    ForEach-Object { Join-Path $_.InstallLocation 'dependencies\native\powershell\pwsh.exe' }
  $engine=Get-TrustedEngine $candidates
}
if (!$engine) { throw 'Signed Microsoft PowerShell 7.4 or later required.' }
& $engine -NoProfile -NonInteractive -WindowStyle Hidden -File $tool -Action Backup -Format Zip -KeepMemoryOnFailure -StateDir $StateDir -Destination $Destination
exit $LASTEXITCODE
