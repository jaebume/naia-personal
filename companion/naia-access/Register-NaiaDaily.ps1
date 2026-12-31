#requires -Version 5.1
[CmdletBinding(SupportsShouldProcess)]
param()
$ErrorActionPreference='Stop'
$name='Naia-AIChat-Daily'
$runner=Join-Path $PSScriptRoot 'daily.py'
$python=Join-Path $HOME 'AppData\Local\Programs\Python\Python314\pythonw.exe'
if ((Get-TimeZone).Id -ne 'Korea Standard Time'){throw 'Windows must use Korea Standard Time.'}
if (-not (Test-Path -LiteralPath $runner -PathType Leaf) -or -not (Test-Path -LiteralPath $python -PathType Leaf)){throw 'Daily worker missing'}
if (Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue){throw 'An existing daily task needs review.'}
if (-not $PSCmdlet.ShouldProcess($name, 'Schedule the Naia room worker at 08:00 and 20:00 KST')){return}
$action=New-ScheduledTaskAction -Execute $python -Argument ('-I -B -X utf8 "' + $runner + '" --tick') -WorkingDirectory $PSScriptRoot
$triggers=@(8,20 | ForEach-Object {New-ScheduledTaskTrigger -Daily -At ([datetime]::Today.AddHours($_))})
$settings=New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 6) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -RestartCount 2 -RestartInterval (New-TimeSpan -Minutes 10)
$principal=New-ScheduledTaskPrincipal -UserId ([Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName $name -Description 'Naia AIChat general room. KST news briefing and reflection, text only.' -Action $action -Trigger $triggers -Settings $settings -Principal $principal
