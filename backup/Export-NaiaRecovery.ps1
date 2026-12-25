#requires -Version 7.4
# Interactive export. The passphrase is read only at the local console.
[CmdletBinding()]
param(
 [Parameter(Mandatory)][string]$ArchiveDirectory,
 [string]$StateDir="$HOME\AppData\Local\NaiaBackup"
)
$ErrorActionPreference='Stop'
$tool=Join-Path $PSScriptRoot 'NaiaBackup.ps1'
$secret=$null
$again=$null
try {
 $latest=Get-ChildItem -LiteralPath $ArchiveDirectory -File -Filter '*.naia' |
   Where-Object { $_.Name -cmatch '^Naia-[0-9]{8}-[0-9]{6}Z-[0-9a-f]{32}\.naia$' } |
   Sort-Object Name -Descending | Select-Object -First 1
 if (!$latest) { Write-Host '암호화된 이전 파일이 없습니다. ZIP 백업에는 키가 필요하지 않습니다.';return }
 $file=$latest.FullName
 $checked=& $tool -Action Verify -Archive $file -StateDir $StateDir
 if($checked.Result -ne 'Verified'){ throw 'Backup not verified' }
 Write-Host '이전 .naia 백업을 확인했습니다. 복구 키를 보관할 개인 USB 또는 외장 드라이브를 선택하세요.'
 $drives=@([IO.DriveInfo]::GetDrives() | Where-Object {
  $_.IsReady -and $_.DriveType -in @('Removable','Fixed') -and $_.Name -ne [IO.Path]::GetPathRoot($HOME)
 })
 if(!$drives.Count){Write-Host '외부 저장 장치를 연결한 뒤 다시 실행하세요.';return}
 foreach($drive in $drives){Write-Host $drive.Name $drive.VolumeLabel}
 $choice=(Read-Host '보관할 장치의 드라이브 문자 하나를 입력하세요').Trim()
 $driveRoot=$choice+':\'
 if($choice -notmatch '^[a-zA-Z]$' -or $driveRoot -notin $drives.Name) { Write-Host '저장하지 않고 종료합니다.';return }
 $out=Join-Path $driveRoot ('Naia-recovery-'+(Get-Date -Format yyyyMMdd-HHmmss)+'.key')
 Write-Host "저장할 파일  $out"
 Write-Host '14자 이상 고유한 암호를 사용하세요. 잊으면 새 PC에서 복구할 수 없습니다.'
 $secret=Read-Host '복구 키 암호' -AsSecureString
 $again=Read-Host '암호 확인' -AsSecureString
 if($secret.Length -lt 14 -or ![string]::Equals([Net.NetworkCredential]::new('', $secret).Password,[Net.NetworkCredential]::new('', $again).Password,[StringComparison]::Ordinal)){
   Write-Host '암호 길이가 부족하거나 일치하지 않습니다. 저장하지 않았습니다.'
   return
 }
 & $tool -Action ExportKey -StateDir $StateDir -RecoveryFile $out -RecoveryPassword $secret |Out-Null
 $proof=& $tool -Action Verify -Archive $file -StateDir $StateDir -RecoveryFile $out -RecoveryPassword $again
 if ($proof.Sha256 -ne $checked.Sha256){ throw 'Recovery test failed' }
 Write-Host '복구 키를 저장하고 해당 키로 NAS 백업을 검증했습니다. 장치를 분리하고 암호와 별도로 보관하세요.'
} catch {
 Write-Host '복구 키 검증을 완료하지 못했습니다. NAS 로그인, 최근 백업 상태, 저장 장치의 쓰기 권한을 확인하세요.'
 throw 'Recovery export or verification did not complete.'
} finally {
 if($secret){$secret.Dispose()}
 if($again){$again.Dispose()}
}
