#requires -Version 7.0
[CmdletBinding()]
param([string]$LocalUpstream)
$ErrorActionPreference='Stop'
$manifest=Get-Content -LiteralPath "$PSScriptRoot/upstream.json" -Raw | ConvertFrom-Json
function Invoke-CheckedGit {
  & git @args
  if($LASTEXITCODE -ne 0){ throw 'Git operation failed' }
}
foreach($name in 'shell','agent'){
  $pin=$manifest.pins.$name
  if($pin -notmatch '^[0-9a-f]{40}$'){throw 'Unexpected upstream pin'}
  $dest=Join-Path $PSScriptRoot $name
  if(Test-Path -LiteralPath $dest){throw "$dest already exists. Run from a fresh checkout."}
  $url="https://github.com/nextain/naia-$name.git"
  Invoke-CheckedGit init $dest
  Invoke-CheckedGit -C $dest remote add origin $url
  if($LocalUpstream){
    $local=Join-Path (Resolve-Path -LiteralPath $LocalUpstream).Path $name
    Invoke-CheckedGit -C $dest fetch --depth=1 $local $pin
  } else {
    Invoke-CheckedGit -C $dest fetch --depth=1 origin $pin
  }
  Invoke-CheckedGit -C $dest -c core.autocrlf=false checkout --detach $pin
  if((Invoke-CheckedGit -C $dest rev-parse HEAD) -ne $pin){throw 'Wrong base commit'}
  foreach($entry in $manifest.files | Where-Object repo -eq $name) {
    $compose=$name -eq 'agent' -and $entry.path -ceq 'scripts/builds/compose-agent-deps.mjs'
    if(!$compose -and ($entry.path -notmatch '^(src|packages|docs)/[A-Za-z0-9_./-]+$' -or $entry.path.Contains('..'))){throw 'Unexpected file name'}
    $source=Join-Path "$PSScriptRoot/changes/$name" $entry.path
    $to=Join-Path $dest $entry.path
    if((Get-FileHash -LiteralPath $source).Hash -ne $entry.sha256){throw "Hash mismatch $source"}
    if([bool](Test-Path -LiteralPath $to) -ne $entry.modified){throw "Unexpected base file $to"}
    New-Item -ItemType Directory -Path (Split-Path -Parent $to) -Force|Out-Null
    Copy-Item -LiteralPath $source -Destination $to -Force
  }
  Write-Output "$name prepared at $pin"
}
