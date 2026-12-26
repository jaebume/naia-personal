# No real processes or installed files used. Test both a failed and successful startup.
. "$PSScriptRoot\Deploy-Naia.ps1"
$testRoot=Join-Path $env:TEMP ('naia-deploy-test-'+[guid]::NewGuid().ToString('N'))
$store=Join-Path $testRoot 'backups'
$settings=Join-Path $testRoot 'settings'
$config=Join-Path $settings 'ui-config.json'
$files=[ordered]@{desktop="$testRoot\old.exe"; mobile="$testRoot\mock.exe";panel="$testRoot\mock.pyw"}
$testSrc=Join-Path $testRoot 'new.exe'
$old=Join-Path $settings 'nva-files\RoseArc'
$new=Join-Path $settings 'nva-files\Moonwhite'
[void][IO.Directory]::CreateDirectory("$new\clips")
[void][IO.Directory]::CreateDirectory($old)
foreach($file in @("$new\clips\face.glb","$new\manifest.json","$old\manifest.json",$testSrc)){[IO.File]::WriteAllText($file,'build-v2')}
[IO.File]::WriteAllText($files.desktop,'build-v1')
[IO.File]::SetLastWriteTimeUtc($files.desktop,[DateTime]::UtcNow.AddMinutes(-1))
[IO.File]::WriteAllText($files.panel,'panel-v1')
[IO.File]::WriteAllText("$testRoot\panel.pyw",'panel-v2')
[IO.File]::WriteAllText($config,(@{nvaModel=$old;avatarProvider='naia-video-avatar';title='기억 그대로'} | ConvertTo-Json),$utf8)
$before=Get-Digest $config
$python=$testSrc
$intent.desktop=$testSrc
$intent.panel="$testRoot\panel.pyw"
$Avatar='Moonwhite'
$Apply=$true
$script:mockRunning=$true
$script:failNext=$true
function Get-ManagedProcess($key){return $script:mockRunning}
function Stop-NaiaComponent($key){$script:mockRunning=$false}
function Start-NaiaComponent($key){$script:mockRunning=$true}
function Wait-NaiaReady($key){if($script:failNext){$script:failNext=$false;throw 'test startup failure'}}
function Confirm-Build($key,$path){Assert-Plain $path}
try {
    foreach($name in 'checkin-pc.json','checkin-phone.json','checkin-job.json'){
        $state=Join-Path $settings $name
        [IO.File]::WriteAllText($state,$(if($name -eq 'checkin-job.json'){'{"working":14}'}else{'{"busy":true}'}))
        try {Invoke-NaiaDeployment;throw 'busy app was stopped'} catch {if($_.Exception.Message -notlike 'Active Naia session*'){throw}}
        if(!$script:mockRunning -or (Test-Path $store)){throw 'active session affected'}
        [IO.File]::SetLastWriteTimeUtc($state,[DateTime]::UtcNow.AddMinutes(-2))
    }
    Write-Host 'PASS busy desktop, phone and background jobs blocked before shutdown. Stale markers ignored.'
    try {Invoke-NaiaDeployment;throw 'failure was not detected'} catch {if($_.Exception.Message -notlike 'Deployment aborted. test startup failure*'){throw}}
    if([IO.File]::ReadAllText($files.desktop) -ne 'build-v1' -or [IO.File]::ReadAllText($files.panel) -ne 'panel-v1' -or !$script:mockRunning -or (Get-Digest $config) -ne $before){throw 'rollback failed'}
    [IO.File]::SetLastWriteTimeUtc($testSrc,[DateTime]::UtcNow)
    Invoke-NaiaDeployment
    if([IO.File]::ReadAllText($files.desktop) -ne 'build-v2' -or [IO.File]::ReadAllText($files.panel) -ne 'panel-v2' -or (Get-AvatarPath) -ne $new){throw 'publish failed'}
    Invoke-NaiaDeployment
    $Restore=(Get-ChildItem -LiteralPath $store -Directory | Sort-Object Name -Descending|Select-Object -First 1).Name
    $intent=@{}
    Invoke-NaiaDeployment
    if([IO.File]::ReadAllText($files.desktop) -ne 'build-v1' -or [IO.File]::ReadAllText($files.panel) -ne 'panel-v1' -or (Get-Digest $config) -ne $before){throw 'restore failed'}
    Write-Host 'PASS failed-start rollback, publish, no-op, manual restore and unrelated settings'
} finally {
    $resolved=(Resolve-Path -LiteralPath $testRoot).Path
    if((Split-Path $resolved) -eq (Resolve-Path -LiteralPath $env:TEMP).Path.TrimEnd('\') -and (Split-Path $resolved -Leaf) -match '^naia-deploy-test-[a-f0-9]{32}$'){
        Remove-Item -LiteralPath $resolved -Recurse -Force
    }
}
