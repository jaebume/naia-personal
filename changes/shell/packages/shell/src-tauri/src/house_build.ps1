#requires -Version 7.4
# Local desktop only. All inputs are fixed by this build and the local registration.
[CmdletBinding()]
param([switch]$VerifyOnly)
$ErrorActionPreference='Stop'
$dir=Join-Path $HOME '.naia-runtime\naia-access'
$status=Join-Path $dir 'house-update.json'
$log=Join-Path $dir 'house-update.log'
$lock=Join-Path $dir 'house-update.lock'
try{$guard=[IO.File]::Open($lock,'OpenOrCreate','ReadWrite','None')}catch{exit 73}
$started=[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
function Publish-HousePhase([string]$phase,[string]$state='running'){
    $data=[ordered]@{phase=$phase;state=$state;started=$started;at=[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds();pid=$PID}
    [IO.File]::WriteAllText("$status.$PID",($data|ConvertTo-Json -Compress))
    [IO.File]::Move("$status.$PID",$status,$true)
}
function Invoke-HouseTool($program,[string[]]$params){
    & $program @params *>> $log
    if($LASTEXITCODE){throw "exit $LASTEXITCODE"}
}
function Restore-HouseEnvironment([hashtable]$saved) {
    # PowerShell can turn $null into an empty string when calling a .NET
    # string overload. An empty override still shadows the bundled agent.
    foreach($key in $saved.Keys){
        if($null -eq $saved[$key] -or $key -in @('NAIA_AGENT_SCRIPT','NAIA_AGENT_PROTO_DIR','NAIA_SHELL_ROOT')){
            if(Test-Path -LiteralPath "Env:$key"){Remove-Item -LiteralPath "Env:$key" -ErrorAction Stop}
        }else{
            [Environment]::SetEnvironmentVariable($key,$saved[$key])
        }
    }
    if([Environment]::GetEnvironmentVariables().Contains('NAIA_AGENT_SCRIPT')){
        throw 'unexpected runtime agent override'
    }
}
function Get-HouseSource {
    # Hash the actual sources including new, not yet committed avatar edits.
    $sha=[Security.Cryptography.IncrementalHash]::CreateHash('SHA256')
    try{
        $names=& $git -C $app -c core.quotepath=false ls-files --cached --others --exclude-standard -- src src-tauri/src src-tauri/capabilities e2e public package.json index.html 'vite.config.*' 'tsconfig*' 'src-tauri/*.toml' src-tauri/Cargo.lock src-tauri/build.rs src-tauri/tauri.conf.json
        if($LASTEXITCODE -or !$names){throw 'source inventory'}
        foreach($name in $names){
            $path=[IO.Path]::GetFullPath((Join-Path $app $name))
            if(!$path.StartsWith("$app\",[StringComparison]::OrdinalIgnoreCase)){throw 'invalid source path'}
            if(![IO.File]::Exists($path)){continue}
            $sha.AppendData([Text.Encoding]::UTF8.GetBytes($name))
            $stream=[IO.File]::OpenRead($path)
            try{$sha.AppendData([Security.Cryptography.SHA256]::HashData($stream))}finally{$stream.Dispose()}
        }
        [Convert]::ToHexString($sha.GetHashAndReset())
    }finally{$sha.Dispose()}
}
$phase='prepare'
try{
    Publish-HousePhase $phase
    [IO.File]::WriteAllText($log,"Naia desktop build $(Get-Date -Format s)" + [Environment]::NewLine)
    $mapping=Get-Content "$dir/house-project.json" -Raw|ConvertFrom-Json
    $app=[IO.Path]::GetFullPath($mapping.project)
    $root=[IO.Path]::GetFullPath($mapping.allowedBase)
    $u=[IO.Path]::GetFullPath("$app\..\..\..")
    if((Split-Path $u -Parent) -ne $root -or $app -ne "$u\shell\packages\shell" -or
       $mapping.workspace -ne "$HOME\naia-adk"){throw 'not the registered workspace'}
    $settings=Get-Content "$HOME/naia-adk/naia-settings/config.json" -Raw|ConvertFrom-Json
    if($settings.environmentTerminalInput -ne $true){throw 'workspace write disabled'}
    $publish=Join-Path $u 'Deploy-House.ps1'
    $helperHash='17F2F0891BC0BE8FF16219DEDC4784A8988D5F0D36504D6CF7041A37E72006B3'
    if((Get-FileHash $publish).Hash -ne $helperHash){throw 'deployment helper changed'}
    $base=Join-Path $root 'floating-chat'
    $node=Join-Path $env:ProgramFiles 'nodejs\node.exe'
    $git=Join-Path $env:ProgramFiles 'Git\cmd\git.exe'
    $saved=@{}
    foreach($key in 'Path','CARGO_HOME','RUSTUP_HOME','CARGO_TARGET_DIR','LIBRARY_PATH','NAIA_AGENT_PROTO_DIR','NAIA_AGENT_SCRIPT','TMP','TEMP','CARGO_BUILD_JOBS','NAIA_SHELL_ROOT','NO_COLOR'){
        $saved[$key]=[Environment]::GetEnvironmentVariable($key)
    }
    $env:Path="$(Split-Path $node);$(Split-Path $git);$base\cargo\bin;$base\mingw64\bin;$env:Path"
    $env:CARGO_HOME="$base\cargo"
    $env:RUSTUP_HOME="$base\rustup"
    $env:CARGO_TARGET_DIR="$root\merge-20261228\target"
    $env:LIBRARY_PATH="$base\libs"
    $env:NAIA_AGENT_PROTO_DIR="$u\pair\src\main\adapters\grpc"
    $env:NAIA_AGENT_SCRIPT="$u\pair\scripts\builds\agent-stdio-entry.mjs"
    $env:TMP="$base\tmp"
    $env:TEMP=$env:TMP
    $env:CARGO_BUILD_JOBS='6'
    $env:NAIA_SHELL_ROOT="$u\shell"
    $env:NO_COLOR='1'
    $installed="$HOME\.naia-runtime\naia-floating-023\naia-shell.exe"
    $before=(Get-FileHash $installed).Hash
    Set-Location -LiteralPath $app
    $snapshot=Get-HouseSource
    $phase='types'
    Publish-HousePhase $phase
    Invoke-HouseTool $node @('node_modules/typescript/bin/tsc','--noEmit','--pretty','false')
    $phase='tests'
    Publish-HousePhase $phase
    # Keep the release gate independent of live accounts, cloud calls and local secrets.
    $checks = @(
        'src/components/house/__tests__'
        'src/components/__tests__/TitleBar.test.tsx'
        'src/components/__tests__/ChatArea.stream-settle.test.tsx'
        'src/components/__tests__/ChatArea.user-message-order.test.tsx'
        'src/components/__tests__/ChatArea.tool-calls-group.test.tsx'
        'src/lib/__tests__/chat-service.test.ts'
        'src/lib/llm/__tests__/registry.test.ts'
        'src/lib/__tests__/logger.test.ts'
        'src/__tests__/lab-auth.test.ts'
        'src/lib/__tests__/config-secrets.test.ts'
        'src/lib/avatar/__tests__/portrait-face.test.ts'
        'src/lib/avatar/__tests__/prebaked-renderer.test.ts'
        'src/lib/avatar/__tests__/nva-alpha-bake.test.ts'
    )
    Invoke-HouseTool $node (@('node_modules/vitest/vitest.mjs','run','--maxWorkers=2','--testTimeout','30000') + $checks)
    $phase='web'
    Publish-HousePhase $phase
    Invoke-HouseTool $node @('node_modules/vite/bin/vite.js','build')
    $phase='desktop'
    Publish-HousePhase $phase
    Set-Location -LiteralPath "$app\src-tauri"
    $ff='binaries\ffmpeg-x86_64-pc-windows-gnu.exe'
    if((Get-FileHash $ff).Hash -ne 'ED8F66CB877087A96F5BBB40A2944F0E764F2AD8870D5CB647360D912E62BC07'){throw 'ffmpeg mismatch'}
    Invoke-HouseTool "$base\cargo\bin\cargo.exe" @('build','--locked','--offline','--release','--features','tauri/custom-protocol','--bin','naia-shell')
    $exe="$env:CARGO_TARGET_DIR\release\naia-shell.exe"
    $after=(Get-FileHash $exe).Hash
    $phase='changed'
    Publish-HousePhase $phase
    if($snapshot -ne (Get-HouseSource) -or $before -ne (Get-FileHash $installed).Hash){throw 'source or install changed'}
    if($before -eq $after){Publish-HousePhase 'unchanged' 'done';return}
    if((Get-FileHash $publish).Hash -ne $helperHash){throw 'deployment helper changed'}
    Restore-HouseEnvironment $saved
    $phase='preflight'
    Publish-HousePhase $phase
    Set-Location -LiteralPath $root
    $spec=Join-Path $u 'release-files.json'
    $stage=Join-Path $u 'stage\naia-shell.exe'
    if((Get-Item "$u\stage").Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'unexpected stage'}
    [IO.File]::Copy($exe,"$stage.$PID", $false)
    [IO.File]::Move("$stage.$PID",$stage,$true)
    $item=@{'naia-shell.exe'=@{old=$before.ToLowerInvariant();new=$after.ToLowerInvariant()}}
    [IO.File]::WriteAllText("$spec.$PID",($item|ConvertTo-Json -Compress))
    [IO.File]::Move("$spec.$PID",$spec,$true)
    $expected=(Get-FileHash $spec).Hash
    & $publish -Expected $expected *>> $log
    if($VerifyOnly){Publish-HousePhase 'verified' 'done';return}
    if($snapshot -ne (Get-HouseSource)){throw 'changed after verification'}
    $phase='restart'
    Publish-HousePhase $phase
    & $publish -Expected $expected -Publish *>> $log
    if((Get-FileHash $installed).Hash -ne $after){throw 'installation mismatch'}
    Publish-HousePhase 'installed' 'done'
}catch{
    Publish-HousePhase $phase 'failed'
    Add-Content -LiteralPath $log -Value ($_ | Out-String)
    throw
}finally{$guard.Dispose()}
