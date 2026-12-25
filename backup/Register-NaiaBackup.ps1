#requires -Version 7.4
[CmdletBinding(SupportsShouldProcess)]
param(
 [Parameter(Mandatory)][string]$Destination,
 [ValidatePattern('^(?:[01]\d|2[0-3]):[0-5]\d$')][string]$At='21:00'
)
$ErrorActionPreference='Stop'
if($Destination -notmatch '^\\\\[a-zA-Z0-9][a-zA-Z0-9.-]*\\[^\\/:*?"<>|\r\n]+(?:\\[^\\/:*?"<>|\r\n]+)*$' -or $Destination -match '(^|\\)\.{1,2}(\\|$)'){ throw 'Use an existing UNC directory without a trailing separator' }
$tool=Join-Path $PSScriptRoot 'NaiaBackup.ps1'
$state=Join-Path $HOME 'AppData\Local\NaiaBackup'
$task='Naia-Memory-Backup'
$exe=Join-Path $PSHOME 'pwsh.exe'
$bootstrap=Join-Path $PSScriptRoot 'Invoke-NaiaSchedule.ps1'
$windowsPowerShell=Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
if(!(Test-Path -LiteralPath $bootstrap -PathType Leaf) -or !(Test-Path -LiteralPath $windowsPowerShell -PathType Leaf)){throw 'Schedule launcher missing'}
if(!(Test-Path -LiteralPath $tool -PathType Leaf) -or !(Test-Path -LiteralPath $exe -PathType Leaf)){throw 'Backup tool or PowerShell missing'}
if(!$PSCmdlet.ShouldProcess($task,"Verify a backup and schedule daily at $At")){return}
if(Get-ScheduledTask -TaskName $task -ErrorAction SilentlyContinue){throw 'Task already exists. Check its current settings first.'}
$result=& $tool -Action Backup -Format Zip -Destination $Destination -StateDir $state
$verified=& $tool -Action Verify -Archive (Join-Path $Destination $result.File) -StateDir $state
if($verified.Result -ne 'Verified' -or $verified.Sha256 -ne $result.Sha256){throw 'Backup verify failed'}
$argsText='-NoProfile -NonInteractive -WindowStyle Hidden -File "'+$bootstrap+'" -StateDir "'+$state+'" -Destination "'+$Destination+'" -PowerShellPath "'+$exe+'"'
$action=New-ScheduledTaskAction -Execute $windowsPowerShell -Argument $argsText
$settings=New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 15) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 15)
$trigger=New-ScheduledTaskTrigger -Daily -At ([datetime]::Today.Add([timespan]::ParseExact($At,'hh\:mm',$null)))
$principal=New-ScheduledTaskPrincipal -UserId ([Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName $task -Description 'Naia memory and conversations. Standard ZIP with read-back verification.' -Action $action -Principal $principal -Trigger $trigger -Settings $settings |Out-Null
Get-ScheduledTaskInfo -TaskName $task |Select-Object TaskName,NextRunTime
$result
