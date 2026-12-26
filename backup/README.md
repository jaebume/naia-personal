# 나이아 기억과 대화 복원

예약 백업은 전체 스냅샷이 실패하면 같은 검사를 통과한 기억과 프로필만 `MemoryOnly-Naia-*.zip`으로 따로 저장합니다. 이 파일에는 대화가 없습니다. 기억 자체의 검사 실패 시에는 부분 파일도 만들지 않습니다. 기존의 정상 ZIP은 그대로 보존합니다.

PC 설정의 기억 화면에서 마지막 전체 백업 시각과 최근 결과를 확인할 수 있습니다. `Partial`은 부분 백업, `Failed`는 백업 실패입니다. `MobileReviewCount`가 0보다 크면 해당 대화는 원본 그대로 저장됐지만 모바일의 대화 쌍·시각·크기 기준을 확인해야 합니다. 복원 전 `-Action Verify`의 동일한 항목을 확인하세요. 원본을 먼저 보존한 뒤 미완성 대화는 새 복사본에서만 점검하세요.

매일 만드는 백업은 일반 ZIP입니다. 다른 PC에서도 비밀번호나 복구 키 없이 열 수 있습니다. 파일 이름에는 백업을 만든 PC의 현지 시각이 표시됩니다. NAS에서 이 폴더를 읽을 수 있는 사람은 대화와 기억도 읽을 수 있습니다.

## Windows 탐색기로 복원하기

1. 개인 홈의 Naia\Memory에서 원하는 날짜의 ZIP을 선택합니다. 우클릭하고 **모두 압축 풀기**를 눌러 새 폴더에 풉니다. ZIP 안의 RESTORE.txt에도 복원 순서가 있습니다.
2. 새 PC라면 나이아를 설치하고 초기 설정을 끝냅니다. PC 나이아와 나이아 모바일을 완전히 종료합니다.
3. 현재 작업 폴더를 따로 복사해 둡니다. 기본 경로는 %USERPROFILE%\naia-adk이며 실제 경로는 %USERPROFILE%\.naia\adk-path 파일에서 확인할 수 있습니다.
4. **기억**은 압축을 푼 폴더의 naia-settings\memory 안에 있는 store.json과 workspace-id 두 파일입니다. 같은 시점의 두 파일을 함께 실제 작업 폴더의 naia-settings\memory에 복사합니다.
5. **대화**는 conversations 폴더의 chat-*.jsonl 파일입니다. 작업 폴더의 conversations로 옮길 때 이름이 같은 최신 파일을 덮어쓰지 않도록 비교하세요.
6. **말투와 이름**은 naia-settings\persona-only.json을 참고해 설정에서 복원합니다. 기존 config.json을 이 파일로 교체하지 마세요.
7. 나이아를 다시 열고 기억과 대화 목록을 확인합니다. 계정, 외부 서비스와 기기 연결은 필요할 때 다시 등록합니다.

## 선택 사항 · 파일 검증과 복원 도구

PowerShell 7.4 이상에서 이 폴더를 연 뒤 아래 명령으로 복원할 수 있습니다. Verify는 파일별 크기와 SHA-256을 대조합니다. Restore는 검증된 데이터만 **새 폴더**에 풀고 기존 폴더가 있으면 중단합니다. 현재 앱에 적용할 때는 위 복원 절차를 따르세요.

~~~powershell
$file = Read-Host '복원할 ZIP의 전체 경로'
.\NaiaBackup.ps1 -Action Verify -Archive $file
.\NaiaBackup.ps1 -Action Restore -Archive $file -RestoreTo "$HOME\Naia-Restored"
~~~

## 수동 백업과 예약

NAS에 개인 폴더를 만들고 Windows 탐색기로 접근 가능한지 확인합니다. 아래 NAS 경로는 예시입니다. 예약 등록은 최초 1회만 실행합니다. 등록 전에 실제 백업을 만들고 다시 읽어 검증합니다.

~~~powershell
$nas = '\\NAS\home\Naia\Memory'
.\Register-NaiaBackup.ps1 -Destination $nas -At 21:00
Get-ScheduledTaskInfo -TaskName Naia-Memory-Backup
.\NaiaBackup.ps1 -Action Status
~~~

- 즉시 한 번 백업하려면 같은 폴더에서 다음 명령을 실행합니다.

~~~powershell
.\NaiaBackup.ps1 -Action Backup -Destination $nas
~~~

- 현재 사용자가 Windows에 로그인하고 NAS에 연결할 수 있어야 합니다. 백업 도구에는 NAS 암호를 저장하지 않습니다. 예약 시각을 놓치면 실행 가능한 때 시도하고 실패하면 15분 간격으로 최대 세 번 재시도합니다.
- 새 파일은 .partial 상태에서 다시 읽고 검증한 뒤 .zip으로 확정합니다. 기존 백업은 자동 삭제하지 않습니다. ZIP 내부 manifest.json은 전송 오류 검사에 사용합니다. 신뢰할 수 있는 백업만 복원하세요.
- 기억, 작업공간 ID와 대화 파일은 원본 바이트를 보존합니다. 설정에서 이름·말투·호칭·언어와 페르소나만 선별합니다. 계정 키, 원본 설정 파일, 앱 본체, 모델, 작업 문서와 원본 첨부 파일은 포함하지 않습니다. 대화에 포함된 일반 개인정보는 그대로 저장됩니다.
- JSON v1 형식과 합계 128MiB까지 지원합니다. 깨진 파일, 쓰기 잠금, 예상하지 않은 DB 또는 알려진 키·토큰 패턴이 보이면 백업을 중단합니다. 합성 데이터로 시험할 때는 Test-NaiaBackup.ps1을 사용합니다.

## 이전 .naia 파일

기존 .naia 파일은 암호화된 상태입니다. 원래 PC의 같은 Windows 계정에서는 위 Verify나 Restore에 .naia 경로를 지정할 수 있습니다. 새 ZIP에는 아래 키가 필요하지 않습니다.

이전 자료를 다른 PC에서 복호화해야 할 때만 원래 PC에 개인 USB를 연결하고 Export-NaiaRecovery.ps1을 실행합니다. 최소 14자 암호를 사용하세요. 새 PC에서는 아래 예시처럼 불러옵니다.

~~~powershell
# 원래 PC
.\Export-NaiaRecovery.ps1 -ArchiveDirectory $nas
# 새 PC
$file = Read-Host '이전 .naia 파일 경로'
$keyfile = Read-Host 'USB에 보관한 .key 파일 경로'
$pw = Read-Host '복구 키 암호' -AsSecureString
try {
    .\NaiaBackup.ps1 -Action Restore -Archive $file -RecoveryFile $keyfile -RecoveryPassword $pw -RestoreTo "$HOME\Naia-Restored"
} finally { $pw.Dispose() }
~~~
