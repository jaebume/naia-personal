#requires -Version 5.1
# Naia local deployment. Run as the desktop user, after saving current work.
[CmdletBinding(DefaultParameterSetName='Publish')]
param(
    [Parameter(ParameterSetName='Publish')][switch]$Desktop,
    [Parameter(ParameterSetName='Publish')][switch]$Agent,
    [Parameter(ParameterSetName='Publish')][switch]$EnableCheckins,
    [Parameter(ParameterSetName='Publish')][switch]$Support,
    [Parameter(ParameterSetName='Publish')][ValidatePattern('^mobile-[a-zA-Z0-9_-]+\.exe$')][string]$MobileBuild,
    [Parameter(ParameterSetName='Publish')][ValidateSet('Moonwhite','PlumBlossom','Starfall')][string]$Avatar,
    [Parameter(ParameterSetName='Restore',Mandatory)][ValidatePattern('^\d{8}-\d{6}-\d{3}$')][string]$Restore,
    [Parameter(ParameterSetName='Publish')][switch]$Restart,
    [switch]$Apply
)
Set-StrictMode -Version Latest
$ErrorActionPreference='Stop'
$rt=Join-Path $HOME '.naia-runtime'
$pc=Join-Path $rt 'naia-floating-023'
$mob=Join-Path $rt 'mobile'
$settings=Join-Path $HOME 'naia-adk\naia-settings'
$config=Join-Path $settings 'ui-config.json'
$store=Join-Path $rt 'backups\deploy'
$python=Join-Path $HOME 'AppData\Local\Programs\Python\Python314\pythonw.exe'
$utf8=[Text.UTF8Encoding]::new($false)
$files=[ordered]@{desktop="$pc\naia-shell.exe"; mobile="$mob\mobile-private.exe"; panel="$mob\Naia-Mobile.pyw"}
$agentModules=[ordered]@{
    turnProgress='adapters\turn-progress.js'
    grpc='adapters\grpc\grpc-server.js'
    chatHandler='app\chat-turn-handler.js'
    appTool='adapters\app-tool-executor.js'
    budget='adapters\budgeted-conversation.js'
    codexApp='adapters\codex-app-server-provider.js'
    claudeRoom='adapters\claude-code-provider.js'
    openAiRoom='adapters\openai-compat-provider.js'
    composition='composition\index.js'
    transcript='adapters\conversation-log-store.js'
    grpcCodec='adapters\grpc\grpc-codec.js'
    memory='adapters\naia-memory.js'
    reloadable='adapters\reloadable-memory.js'
    protocol='adapters\protocol.js'
    chat='domain\chat.js'
    compose='..\..\scripts\builds\compose-agent-deps.mjs'
}
$supportModules=[ordered]@{
    browserSocket='naia-floating-023\ego-host\src\supervisor\socket-path.mjs'
    broker='naia-access\broker.py'
    roomPost='naia-access\room_post.py'
    watcher='naia-access\room_watch.py'
    backupTool='backup-kit\NaiaBackup.ps1'
    schedule='backup-kit\Invoke-NaiaSchedule.ps1'
}
foreach($k in $supportModules.Keys){$files[$k]=Join-Path $rt $supportModules[$k]}
foreach($k in $agentModules.Keys){$files[$k]=Join-Path "$pc\agent\dist\main" $agentModules[$k]}
$intent=@{}
$oldAvatar=$null
$desired=$null
function Get-Digest($file) { (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash }
function Assert-Plain($path) {
    $item=Get-Item -LiteralPath $path -Force
    if($item.PSIsContainer -or $item.Length -lt 1 -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)){throw "Invalid file: $path"}
}
function Confirm-Build($key,$path) {
    Assert-Plain $path
    if($agentModules.Contains($key) -or $key -eq 'browserSocket'){
        $node=(Get-Command node.exe -CommandType Application -ErrorAction Stop|Select-Object -First 1).Source
        & $node --check $path
        if($LASTEXITCODE -ne 0){throw "Invalid JavaScript module: $key"}
        return
    }
    if($key -in @('backupTool','schedule')){
        $parseErrors=$null
        [void][Management.Automation.Language.Parser]::ParseFile($path,[ref]$null,[ref]$parseErrors)
        if($parseErrors.Count -gt 0){throw 'Backup script syntax error'}
        return
    }
    if($key -eq 'panel' -or $supportModules.Contains($key)){
        & (Join-Path (Split-Path $python) 'python.exe') -I -B -c 'import ast,pathlib,sys; p=pathlib.Path(sys.argv[1]); ast.parse(p.read_bytes(),p.name)' $path
        if($LASTEXITCODE -ne 0){throw 'Mobile launcher syntax error'}
        return
    }
    $r=[IO.BinaryReader]::new([IO.File]::OpenRead($path))
    try {
        if($r.BaseStream.Length -lt 5MB -or $r.ReadUInt16() -ne 0x5a4d){throw 'Invalid executable'}
        $r.BaseStream.Position=60
        $r.BaseStream.Position=$r.ReadInt32()
        if($r.ReadUInt32() -ne 17744 -or $r.ReadUInt16() -ne 34404){throw 'Not an x64 PE build'}
    } finally { $r.Dispose() }
    if($key -eq 'desktop'){
        if([Diagnostics.FileVersionInfo]::GetVersionInfo($path).ProductName -ne 'Naia'){throw 'Not the Naia desktop build'}
    } elseif(![Text.Encoding]::ASCII.GetString([IO.File]::ReadAllBytes($path)).Contains("path"+[char]9+"naia.mobile"+[char]10)){
        throw 'Not a naia.mobile Go build'
    }
}
function Get-AvatarPath {
    $data=[IO.File]::ReadAllText($config)|ConvertFrom-Json
    if($data.avatarProvider -ne 'naia-video-avatar'){throw 'The active avatar provider is not NVA'}
    return $data.nvaModel
}
function Set-AvatarPath($from,$to) {
    $raw=[IO.File]::ReadAllText($config)
    $matchesFound=[regex]::Matches($raw,'("nvaModel"\s*:\s*)"(?:\\.|[^"\\])*"')
    if($matchesFound.Count -ne 1 -or ($raw|ConvertFrom-Json).nvaModel -ne $from){throw 'Avatar changed during deployment'}
    $m=$matchesFound[0]
    $text=$raw.Remove($m.Index,$m.Length).Insert($m.Index,$m.Groups[1].Value+($to|ConvertTo-Json -Compress))
    if(($text|ConvertFrom-Json).nvaModel -ne $to){throw 'Avatar validation failed'}
    $tmp="$config.deploy-$id"
    [IO.File]::WriteAllText($tmp,$text,$utf8)
    [IO.File]::Replace($tmp,$config,[System.Management.Automation.Language.NullString]::Value)
}
function Set-NaiaCheckinPermission([bool]$allow) {
    Assert-Plain $config
    $raw=[IO.File]::ReadAllText($config)
    $cfg=$raw|ConvertFrom-Json
    if($cfg.proactiveSpeechProfile -ne 'personal_checkin'){throw 'Only personal_checkin can be enabled during deployment'}
    $match=[regex]::Matches($raw,'("proactiveSpeechPermitted"\s*:\s*)(true|false)')
    if($match.Count -ne 1 -or $cfg.proactiveSpeechPermitted -isnot [bool]){throw 'Unexpected check-in config'}
    if($cfg.proactiveSpeechPermitted -eq $allow){return $false}
    $value=$match[0].Groups[2]
    $text=$raw.Remove($value.Index,$value.Length).Insert($value.Index,$allow.ToString().ToLowerInvariant())
    if(($text|ConvertFrom-Json).proactiveSpeechPermitted -ne $allow){throw 'Invalid check-in config'}
    $tmp="$config.checkin-$([guid]::NewGuid().ToString('N'))"
    [IO.File]::WriteAllText($tmp,$text,$utf8)
    if([IO.File]::ReadAllText($config) -cne $raw){throw 'Settings changed during deployment'}
    [IO.File]::Replace($tmp,$config,[System.Management.Automation.Language.NullString]::Value)
    return $true
}
function Get-ManagedProcess($key) {
    $items=@(Get-Process -Name ([IO.Path]::GetFileNameWithoutExtension($files[$key])) -ErrorAction SilentlyContinue)
    if($items.Count -gt 1 -or ($items.Count -eq 1 -and $items[0].Path -ne $files[$key])){throw "Ambiguous or unexpected process: $key"}
    if($items.Count){return $items[0]}
}
function Assert-NaiaIdle($targets) {
    $names=@()
    if($targets -contains 'desktop'){$names+='checkin-pc.json'}
    if($targets -contains 'mobile'){$names+=@('checkin-phone.json','checkin-job.json')}
    foreach($name in $names){
        $file=Join-Path $settings $name
        if(![IO.File]::Exists($file)){continue}
        if(([DateTime]::UtcNow-[IO.File]::GetLastWriteTimeUtc($file)).TotalSeconds -ge 45){continue}
        $state=[IO.File]::ReadAllText($file,$utf8)|ConvertFrom-Json
        foreach($field in @('busy','working')){
            if($state.PSObject.Properties[$field] -and $state.$field){
                throw "Active Naia session ($name). Save drafts and finish active jobs before deploying."
            }
        }
    }
}
function Stop-NaiaComponent($key) {
    $p=Get-ManagedProcess $key
    if(!$p){return}
    Write-Host "[$key] 정상 종료 요청"
    if($key -eq 'desktop'){
        # The second instance forwards a single-use token to the main window.
        # A stale PID, different install, unpaired CLI flag or older build cannot consume it.
        $request=Join-Path $pc ".deploy-stop-$($p.Id)"
        $token=[Guid]::NewGuid().ToString('N')
        try {
            [IO.File]::WriteAllText($request,$token,[Text.Encoding]::ASCII)
            if(!$p.HasExited){
                $signal=Start-Process -FilePath $files.desktop -WorkingDirectory $pc -ArgumentList "--naia-deploy-stop=$token" -WindowStyle Hidden -PassThru
                if(!$signal.WaitForExit(12000)){throw 'Desktop did not respond to the local signal'}
                if([IO.File]::Exists($request) -and !$p.HasExited){
                    throw 'Legacy desktop did not recognize the deployment signal. Close it once before upgrading.'
                }
                if(!$p.WaitForExit(42000)){throw 'Desktop did not finish saving and shutting down. No replacement made.'}
            }
        } finally {if([IO.File]::Exists($request)){[IO.File]::Delete($request)}}
    } else {
        $child=Get-CimInstance Win32_Process -Filter "ProcessId=$($p.Id)"
        $parent=Get-CimInstance Win32_Process -Filter "ProcessId=$($child.ParentProcessId)"
        if($parent.ExecutablePath -ne $python -or $parent.CommandLine -notmatch '(?i)Naia-Mobile\.pyw' -or
           ![IO.File]::ReadAllText($files.panel).Contains('def deployment_check(')){
            throw 'Close the legacy mobile panel once before upgrading.'
        }
        $panelProc=Get-Process -Id $parent.ProcessId
        $request=Join-Path $mob ".deploy-stop-$($p.Id)"
        try {
            [IO.File]::WriteAllText($request,[string]$panelProc.Id,[Text.Encoding]::ASCII)
            if(!$p.WaitForExit(22000) -or !$panelProc.WaitForExit(5000)){throw 'Mobile panel did not stop cleanly'}
        } finally { if([IO.File]::Exists($request)){[IO.File]::Delete($request)} }
    }
    if(Get-ManagedProcess $key){throw "$key restarted while stopping"}
}
function Test-VoiceService($port,$service) {
    try {
        $result=Invoke-RestMethod -Uri "http://127.0.0.1:$port/health" -TimeoutSec 2 -MaximumRedirection 0
        return ($result.service -eq $service -and $result.port -eq $port)
    } catch { return $false }
}
function Start-NaiaComponent($key) {
    if(Get-ManagedProcess $key){return}
    Write-Host "[$key] 다시 시작"
    if($key -eq 'mobile'){
        $ready=Join-Path $mob '.deploy-ready'
        if([IO.File]::Exists($ready)){[IO.File]::Delete($ready)}
        Start-Process -FilePath $python -WorkingDirectory $mob -WindowStyle Hidden -ArgumentList @('-I','-B','Naia-Mobile.pyw')
    } elseif((Test-VoiceService 18243 'naia-pulip-ko') -and (Test-VoiceService 18242 'naia-local-whisper-ko')){
        # Reuse the two running local servers without opening a second TTS panel.
        $start=[Diagnostics.ProcessStartInfo]::new($files.desktop)
        $start.UseShellExecute=$false
        $start.WorkingDirectory=$pc
        $bin=Join-Path (Split-Path $python) 'python.exe'
        $access=Join-Path $rt 'naia-access'
        $start.EnvironmentVariables['NAIA_MCP_CMD']="$bin -I -B -X utf8 $access\aichat.py --desktop"
        $start.EnvironmentVariables['NAIA_MCP_NAME']='aichat'
        $start.EnvironmentVariables['EGO_HOST_BROWSER']="$env:ProgramFiles\Google\Chrome\Application\chrome.exe"
        if(Test-Path -LiteralPath "$access\codex-only\codex.cmd"){$start.EnvironmentVariables['PATH']="$access\codex-only;$env:PATH"}
        [void][Diagnostics.Process]::Start($start)
    } else {
        Start-Process -FilePath $python -WorkingDirectory $pc -WindowStyle Hidden -ArgumentList @('-I','-B','Naia-Floating.pyw','--start')
    }
}
function Wait-NaiaReady($key) {
    $end=[DateTime]::UtcNow.AddSeconds(60)
    do {
        Start-Sleep -Milliseconds 400
        $p=Get-ManagedProcess $key
        if(!$p){continue}
        if($key -eq 'desktop') {
            if($p.MainWindowHandle -eq 0 -or !$p.Responding){continue}
        } elseif([IO.File]::ReadAllText($files.panel).Contains('def deployment_check(')) {
            $flag=Join-Path $mob '.deploy-ready'
            if(![IO.File]::Exists($flag) -or [IO.File]::ReadAllText($flag) -ne [string]$p.Id){continue}
        }
        Start-Sleep -Seconds 3
        $p.Refresh()
        if(!$p.HasExited -and ($key -ne 'desktop' -or $p.Responding)){
            Write-Host "[$key] 실행 확인 PID $($p.Id)"
            return
        }
    } while([DateTime]::UtcNow -lt $end)
    throw "$key did not become ready"
}

function Invoke-NaiaDeployment {
    $plan=@()
    $id=Get-Date -Format 'yyyyMMdd-HHmmss-fff'
    $backup=Join-Path $store $id
    $manifest=[ordered]@{files=@();avatar=$null}
    if($Restore){
        $previous=Join-Path $store $Restore
        $meta=[IO.File]::ReadAllText("$previous\backup.json")|ConvertFrom-Json
        foreach($entry in $meta.files){
            if($files.Keys -notcontains $entry.key){throw 'Unknown backup file'}
            $src=Join-Path $previous (Split-Path $files[$entry.key] -Leaf)
            if((Get-Digest $src) -ne $entry.hash){throw 'Backup checksum mismatch'}
            $intent[$entry.key]=$src
        }
        $desired=$meta.avatar
    } else {
        if($Desktop){$intent.desktop=Join-Path $PSScriptRoot 'floating-chat\target\release\naia-shell.exe'}
        if($Support){
            $source=if(Test-Path "$PSScriptRoot\naia-personal\companion"){"$PSScriptRoot\naia-personal"}else{$PSScriptRoot}
            foreach($k in $supportModules.Keys){
                $relative=$supportModules[$k]
                if($k -eq 'browserSocket'){
                    $tree=if(Test-Path "$PSScriptRoot\floating-chat\shell"){"$PSScriptRoot\floating-chat"}else{$source}
                    $intent[$k]=Join-Path $tree 'shell\packages\ego-host\src\supervisor\socket-path.mjs'
                    continue
                }
                $intent[$k]=if($relative.StartsWith('backup-kit')){Join-Path "$source\backup" (Split-Path $relative -Leaf)}else{Join-Path "$source\companion" $relative}
            }
        }
        if($Agent){
            foreach($k in $agentModules.Keys){
                $intent[$k]=Join-Path "$PSScriptRoot\progress-release\pc\agent\dist\main" $agentModules[$k]
            }
        }
        if($MobileBuild){
            $intent.mobile=Join-Path $PSScriptRoot "progress-mobile\$MobileBuild"
            $intent.panel=Join-Path $PSScriptRoot 'progress-mobile\Naia-Mobile.pyw'
        }
        if($Avatar){$desired=Join-Path $settings "nva-files\$Avatar"}
    }
    if(!$intent.Count -and !$desired){throw 'Specify -Desktop, -MobileBuild mobile-NAME.exe, -Avatar NAME or -Restore ID'}
    if($Desktop){
        $ui=Join-Path $PSScriptRoot 'floating-chat\shell\packages\shell\dist\index.html'
        if([IO.File]::Exists($ui) -and [IO.File]::GetLastWriteTimeUtc($ui) -gt [IO.File]::GetLastWriteTimeUtc($intent.desktop)){
            throw 'Desktop build is older than the UI. Finish the release build first.'
        }
    }
    Assert-Plain $python
    foreach($key in $intent.Keys){
        $src=$intent[$key]
        $dst=$files[$key]
        Assert-Plain $dst
        Confirm-Build $key $src
        $new=Get-Digest $src
        $old=Get-Digest $dst
        if($old -eq $new){Write-Host "[$key] 동일한 파일, 교체 생략";continue}
        if(!$Restore -and $key -ne 'panel' -and (Get-Item -LiteralPath $src).LastWriteTimeUtc -lt (Get-Item -LiteralPath $dst).LastWriteTimeUtc){
            throw "Older build blocked: $key. Use -Restore for a rollback."
        }
        $save=Join-Path $backup (Split-Path $dst -Leaf)
        $plan+=@{key=$key;src=$src;dst=$dst;hash=$new;old=$old;save=$save;stage="$dst.deploy-$id"}
        $manifest.files+=@{key=$key;hash=$old}
        Write-Host "[$key] $($old.Substring(0,12)) -> $($new.Substring(0,12))"
    }
    if($desired){
        $oldAvatar=Get-AvatarPath
        if([IO.Path]::GetFullPath((Split-Path $desired)) -ne (Join-Path $settings 'nva-files')){throw 'Invalid NVA folder'}
        Assert-Plain "$desired\manifest.json"
        if(!$Restore -and $Avatar){Assert-Plain "$desired\clips\face.glb"}
        if($desired -eq $oldAvatar){$desired=$null}
        else { $manifest.avatar=$oldAvatar;Write-Host "[avatar] $(Split-Path $oldAvatar -Leaf) -> $(Split-Path $desired -Leaf)" }
    }
    $keys=@($plan | ForEach-Object {$_.key})
    $targets=@()
    if($keys -contains 'mobile' -or $keys -contains 'panel' -or ($Restart -and $MobileBuild)){$targets+='mobile'}
    $changesAgent=@($keys|Where-Object {$agentModules.Contains($_) -or $supportModules.Contains($_)}).Count -gt 0
    if($keys -contains 'desktop' -or $changesAgent -or $desired -or ($Restart -and ($Desktop -or $Agent))){$targets+='desktop'}
    if($EnableCheckins -and $targets -notcontains 'desktop'){$targets+='desktop'}
    if(!$targets.Count){Write-Host '변경 없음. 재시작하지 않습니다.';return}
    $running=@{}
    foreach($key in $targets){$running[$key]=[bool](Get-ManagedProcess $key)}
    if(!$Apply){Write-Host "사전 점검 완료. 적용할 때만 -Apply 추가. 대상 $($targets -join ', ')";return}
    Assert-NaiaIdle $targets
    $needsBackup=($plan.Count -gt 0 -or $desired)
    if($needsBackup){[void][IO.Directory]::CreateDirectory($backup)}
    $written=@()
    $changedAvatar=$false
    $changedCheckins=$false
    $stopped=@()
    try {
        foreach($file in $plan){
            [IO.File]::Copy($file.src,$file.stage)
            [IO.File]::Copy($file.dst,$file.save)
            if((Get-Digest $file.stage) -ne $file.hash -or (Get-Digest $file.save) -ne $file.old){throw 'Staging verification failed'}
        }
        if($needsBackup){
            [IO.File]::WriteAllText("$backup\backup.json",($manifest|ConvertTo-Json -Depth 5),$utf8)
            Write-Host "백업 $id"
        }
        foreach($key in $targets){Assert-NaiaIdle @($key); Stop-NaiaComponent $key; $stopped+=$key}
        foreach($file in $plan){
            if((Get-Digest $file.dst) -ne $file.old -or (Get-Digest $file.stage) -ne $file.hash){throw 'Deployment files changed while waiting'}
            [IO.File]::Replace($file.stage,$file.dst,[System.Management.Automation.Language.NullString]::Value)
            $written+=$file
            if((Get-Digest $file.dst) -ne $file.hash){throw 'Installed file verification failed'}
        }
        if($desired){Set-AvatarPath $oldAvatar $desired; $changedAvatar=$true}
        if($EnableCheckins){$changedCheckins=Set-NaiaCheckinPermission $true}
        foreach($key in $targets){Start-NaiaComponent $key}
        foreach($key in $targets){Wait-NaiaReady $key}
        if($desired -and (Get-AvatarPath) -ne $desired){throw 'Desktop reverted the avatar setting'}
        if($needsBackup){Write-Host "적용 완료. 되돌리기 번호 $id"}else{Write-Host "재시작 완료"}
    } catch {
        $reason=$_.Exception.Message
        Write-Warning "배포 실패. 복구를 시도합니다. $reason"
        if($written.Count -or $changedAvatar -or $changedCheckins){
            foreach($key in $stopped){Stop-NaiaComponent $key}
            if($changedCheckins){[void](Set-NaiaCheckinPermission $false)}
            foreach($file in $written){
                if((Get-Digest $file.save) -ne $file.old -or (Get-Digest $file.dst) -ne $file.hash){throw "Unsafe to restore. Check $backup"}
                [IO.File]::Copy($file.save,$file.stage)
                [IO.File]::Replace($file.stage,$file.dst,[System.Management.Automation.Language.NullString]::Value)
                if((Get-Digest $file.dst) -ne $file.old){throw "Rollback failed. Check $backup"}
            }
            if($changedAvatar -and (Get-AvatarPath) -eq $desired){Set-AvatarPath $desired $oldAvatar}
        }
        foreach($key in $stopped){if($running[$key]){Start-NaiaComponent $key;Wait-NaiaReady $key}}
        throw "Deployment aborted. $reason"
    } finally {
        foreach($file in $plan){if([IO.File]::Exists($file.stage)){[IO.File]::Delete($file.stage)}}
    }
}
if($MyInvocation.InvocationName -eq '.'){return}
$lock=$null
try {
    if($Apply){$lock=[IO.File]::Open("$rt\.deploy.lock",'OpenOrCreate','ReadWrite','None')}
    Invoke-NaiaDeployment
} finally { if($lock){$lock.Dispose()} }
