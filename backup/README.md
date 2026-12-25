# 나이아 기억 백업 및 복구

Windows PowerShell 7.4 이상에서 이 폴더를 열고 실행하세요. 아래 경로는 예시입니다. NAS에 본인 전용 폴더를 먼저 만들고 Windows 탐색기로 연결을 확인하세요. 스크립트에는 NAS 암호를 넣지 않습니다.

## 1. 첫 백업

~~~powershell
$nas = '\\NAS\share\Naia'
$result = .\NaiaBackup.ps1 -Action Backup -Destination $nas
$result
$file = Join-Path $nas $result.File
.\NaiaBackup.ps1 -Action Verify -Archive $file
~~~

매번 고유한 이름의 파일을 새로 저장합니다. 임시 파일을 다시 읽고 복호화, 항목별 SHA-256, 기본 형식 및 저장한 암호문의 SHA-256을 확인한 뒤에만 확장자를 .naia로 바꿉니다. 중단된 .partial 파일은 완료된 백업으로 취급하지 마세요. 이전 백업은 자동 삭제되지 않습니다.

~~~powershell
.\NaiaBackup.ps1 -Action Status
~~~

Status는 이 PC에서 마지막으로 기록한 백업 결과입니다. NAS 파일이 현재도 정상인지 확인하려면 Verify를 다시 실행하세요. Failed라면 해당 시각과 단계를 확인하세요. snapshot 단계 실패 시 대화가 끝난 다음 재시도하고, 반복되면 파일 잠금이나 형식 변경, 기밀 정보 포함 여부를 확인하세요.

## 2. 첫 성공 직후 별도 복구 키 보관

개인 USB를 연결하고 `.\Export-NaiaRecovery.ps1 -ArchiveDirectory $nas`를 실행하면 복구 키 암호를 두 번 묻습니다. 최근 백업이 검증된 경우에만 키를 내보내고 그 키로 복호화를 시험합니다. Windows가 설치된 드라이브와 네트워크 드라이브는 선택 대상에서 제외됩니다.

백업은 무작위 AES-256 키와 매번 새로 만든 12바이트 난수, 16바이트 인증 태그를 사용하는 AES-GCM으로 암호화됩니다. 기본 키는 현재 Windows 사용자의 DPAPI로 보호해 %LOCALAPPDATA%\NaiaBackup\key.dpapi에 둡니다. **PC를 잃거나 Windows를 재설치하면 이 파일만으로 복구하기 어려울 수 있습니다.**

개인 USB 등 백업과 분리된 로컬 저장 장치에 복구 키를 한 번 내보내고 아래 명령으로 검증하세요. 키 파일과 암호를 따로 보관하고 USB는 분리해 두세요. 암호는 14자 이상이며 길고 고유한 문구를 권합니다. 채팅이나 명령행에 암호를 직접 적지 마세요. 키 파일은 PBKDF2-HMAC-SHA256 600,000회, 무작위 솔트 16바이트와 AES-256-GCM으로 보호합니다.

~~~powershell
$keyfile = 'E:\Naia-recovery.key'
$pw = Read-Host '복구 키 암호' -AsSecureString
.\NaiaBackup.ps1 -Action ExportKey -RecoveryFile $keyfile -RecoveryPassword $pw
.\NaiaBackup.ps1 -Action Verify -Archive $file -RecoveryFile $keyfile -RecoveryPassword $pw
$pw.Dispose()
~~~

ExportKey는 기존 파일을 덮어쓰지 않습니다. 같은 로컬 키로 만든 여러 시점의 백업은 해당 키 파일 하나로 열 수 있습니다. 새 PC에서 새 로컬 키로 백업을 시작했다면 새 복구 키도 별도 이름으로 내보내세요. 이전 키와 암호도 계속 보관하세요.

## 3. 새 폴더로 복원

다른 PC에서는 이 도구, 백업 파일, 복구 키 파일과 암호가 필요합니다. 먼저 백업 파일의 전체 경로를 확인하세요. 아래 새 폴더의 상위 폴더는 존재해야 하며 본인만 접근할 수 있어야 합니다. 복원한 파일은 평문입니다.

~~~powershell
$file = Read-Host '복원할 .naia 파일 전체 경로'
$keyfile = 'E:\Naia-recovery.key'
$pw = Read-Host '복구 키 암호' -AsSecureString
.\NaiaBackup.ps1 -Action Restore -Archive $file -RestoreTo "$HOME\Naia-Restored" -RecoveryFile $keyfile -RecoveryPassword $pw
$pw.Dispose()
~~~

원래 PC의 같은 Windows 계정에서 로컬 키가 유효하면 -RecoveryFile과 -RecoveryPassword를 생략합니다. Restore는 검증을 통과한 자료만 새 폴더에 풉니다. 실패로 중간에 남은 .naia-recovery-* 폴더에도 평문이 있을 수 있습니다.

실제 앱에 반영할 때는 먼저 현재 데이터를 별도 백업하고, PC와 모바일 쪽에서 쓰기가 발생하지 않도록 나이아를 완전히 종료하세요. 복원된 naia-settings\memory\store.json과 workspace-id는 반드시 같은 시점의 쌍으로 유지하세요. conversations의 기존 대화와 파일명이 겹치면 어느 버전을 사용할지 먼저 비교하세요. persona-only.json의 필요한 필드만 기존 config.json에 병합하세요. 이 도구는 실행 중인 앱이나 현재 설정을 바꾸지 않습니다.

## 백업 예약

사용자에게만 쓰기 권한이 있는 로컬 폴더에 이 폴더의 스크립트를 보관하세요. 백업 전용 공유 폴더가 존재하고 로그인한 Windows 사용자에게 쓰기 권한이 있어야 합니다. 실제 백업과 복호화 검증에 성공한 뒤에만 Windows 작업 스케줄러에 매일 1회 실행을 등록합니다.

```powershell
.\Register-NaiaBackup.ps1 -Destination '\\NAS\home\Naia' -At 21:00
Get-ScheduledTaskInfo -TaskName Naia-Memory-Backup
```

현재 Windows 사용자가 로그인한 동안에만 동작합니다. 네트워크 인증 정보는 작업에 저장하지 않습니다. 예약 시각을 놓치면 실행 가능한 때 시도하고, 실패 시 15분 간격으로 최대 세 번 재시도합니다. 기존 백업은 자동 삭제하지 않습니다. 예약 실행기는 등록한 경로, 표준 설치 위치, 설치된 Codex 런타임 순으로 Microsoft 서명이 유효한 PowerShell 7.4 이상을 찾습니다.

## 포함 범위와 제한

- 기본 원본은 %USERPROFILE%\naia-adk입니다. .naia\adk-path가 다른 곳을 가리키면 중단합니다.
- 기억 원본과 작업공간 ID, conversations의 표준 chat-*.jsonl 대화 파일을 바이트 그대로 보존합니다. 설정에서는 문자열 agentName, persona, speechStyle, honorific, NAIA_LOCALE만 선별합니다. systemPromptPrefix가 있는 객체형 페르소나는 그 필드만 저장합니다.
- .env, 계정 키와 인증 파일, 원본 config.json, 감사 로그, 메신저, 작업실 문서, 첨부 파일, 모델 등은 수집하지 않습니다. 흔한 키와 토큰 형식이 기억이나 대화에 보이면 백업을 중단합니다. 모든 평문 기밀을 알아낼 수는 없으므로 복원 파일 취급에도 주의하세요.
- 설치된 나이아의 JSON v1 저장 형식을 대상으로 합니다. 읽는 동안 파일을 함께 열어 쓰기를 차단합니다. 빈 파일, 깨진 JSON, 일부 링크, 메모리·대화 경로에서 발견한 SQLite 또는 DB 파일, 입력 합계 128MiB 초과 시 중단합니다. 앱 전체를 한 시점으로 동결하거나 다른 DB를 백업하지 않습니다.
- 백업과 복구 키 파일만으로도 복구할 수 있도록 이 스크립트와 설명서도 별도 보관하세요. 백업 저장소에 대한 삭제·변경을 막으려면 NAS 자체의 접근 제어와 스냅샷도 활용하세요.
- 합성 데이터 시험은 .\Test-NaiaBackup.ps1로 실행합니다. 이 폴더 아래의 임시 원본·로컬 대상·별도 키 폴더만 쓰며 NAS나 현재 나이아를 열지 않습니다. 로컬 대상으로 백업하려면 명시적으로 -AllowLocal이 필요합니다.
