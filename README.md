# Naia Personal for Windows

한국어 음성 대화, 모바일 접속, 채팅 작업 상태를 위한 개인용 Naia 변경본입니다. Nextain의 공식 릴리스와 별도로 관리하는 소스 저장소입니다.

현재 기준은 2026년 12월 28일에 통합한 **Naia Shell 0.2.6 개발판**입니다. 정식 릴리스 태그가 나오기 전의 소스이므로 아래 커밋을 사용하세요. PC와 모바일의 집 구성, 초대된 아바타, 작업 표시를 유지하며 설정 파일 저장에 실패하면 배포 종료 요청을 보류합니다.

## 원본과 변경 이력

| 프로젝트 | 원본 커밋 | 수정 내역 |
| --- | --- | --- |
| [Nextain / naia-shell](https://github.com/nextain/naia-shell) | [1c9edff](https://github.com/nextain/naia-shell/commit/1c9edffe9189a4558b33459079dbc34f536e3061) | 나이아의 집, 플로팅 대화창, 발화 동작과 표정, 첨부, 긴 응답 상태 및 재조회, Windows 빌드 |
| [Nextain / naia-agent](https://github.com/nextain/naia-agent) | [bfa2aa9](https://github.com/nextain/naia-agent/commit/bfa2aa956fc356b50f853c03316faf1b773d0f9e) | 사진·문서 처리, Codex 작업과 하위 작업 이벤트, 중복 요청 방지 및 결과 복구 |

이 저장소에는 `changes` 아래 수정·추가된 파일과 `upstream.json`에 고정한 커밋 및 파일별 SHA-256을 보관합니다. 원본 커밋과 이전 변경 이력은 각 프로젝트에서 추적합니다. 원본을 수정한 파일에는 변경일과 Nextain 출처를 표시했습니다. 개인 작업 기록과 원본에 포함된 변경 없는 파일은 다시 게시하지 않습니다.

## 소스 복원

개인용 안정성 수정본은 설정 캐시·음성 종료·대화 전환·기억 삭제·도구 기한과 모바일 재접속을 함께 다룹니다. 메모리 삭제는 PC와 에이전트를 함께 업데이트해야 사용할 수 있습니다. 현재 로컬 저장 어댑터 0.1.4로 검증했습니다. 기존 백업의 기억과 과거 대화 원문에는 삭제를 소급 적용하지 않습니다.

Windows PowerShell 7.4 이상, Git, Node.js 22.24 이상 환경에서 새로 복제한 이 저장소의 루트에서 실행합니다.

```powershell
.\Prepare.ps1
node --test progress.test.cjs attachment.test.cjs
python -I -B companion/check_reliability.py
```

두 원본의 고정 커밋을 각각 `shell`, `agent`로 가져와 검증한 변경 파일을 적용합니다. 기존 폴더가 있으면 중단합니다. 에이전트는 회귀 검사의 비교 기준까지 포함하도록 이력을 16단계까지 가져오고 기준 커밋이 실제 조상인지 확인합니다. 전체 이력이 필요하면 해당 폴더에서 `git fetch --unshallow origin`을 실행합니다. 원본 저장소에 변경을 직접 푸시하지 마세요. 내부 체크아웃의 수정분은 이 저장소에 자동 반영되지 않습니다. 주석을 허용하지 않는 JSON의 수정 표기는 `upstream.json`의 해당 파일 항목에 남깁니다.

### 대시보드와 발화 데이터 준비

AX 대시보드 통합 검사에는 별도 ADK의 대시보드 모듈이 필요합니다. 실제 사용 중인 작업공간과 분리해 [고정한 ADK 소스](https://github.com/nextain/naia-adk/commit/c65260eb996eb6ff603690d9a0336d1af5e28336)를 사용하세요. 아래는 셸과 같은 PowerShell 세션에서 새 시험 폴더를 만드는 예입니다. Node 22.24와 pnpm 10.33.0 기준이며, 기존 폴더에 덮어쓰지 않습니다.

```powershell
$ad = Join-Path ([IO.Path]::GetTempPath()) ("naia-ax-" + [guid]::NewGuid().ToString("N"))
$pin = 'c65260eb996eb6ff603690d9a0336d1af5e28336'
git init -q $ad
if ($LASTEXITCODE) { throw 'ADK init failed' }
git -C $ad fetch --no-tags --depth=1 https://github.com/nextain/naia-adk.git $pin
if ($LASTEXITCODE -or (git -C $ad rev-parse FETCH_HEAD) -ne $pin) { throw 'Wrong ADK source' }
git -C $ad sparse-checkout set --no-cone '/packages/dashboard/' '/packages/core/package.json' '/packages/ax-messenger/package.json' '/pnpm-lock.yaml' '/pnpm-workspace.yaml' '/package.json' '/LICENSE'
if ($LASTEXITCODE) { throw 'ADK selection failed' }
git -C $ad -c core.autocrlf=false checkout --detach $pin
if ($LASTEXITCODE -or (git -C $ad rev-parse HEAD) -ne $pin) { throw 'Wrong ADK checkout' }
$previousManager = $env:npm_config_manage_package_manager_versions
try {
    $env:npm_config_manage_package_manager_versions = 'false'
    pnpm --dir $ad --ignore-pnpmfile --filter @naia-adk/dashboard install --frozen-lockfile --ignore-scripts
    if ($LASTEXITCODE) { throw 'ADK dependency install failed' }
} finally {
    $env:npm_config_manage_package_manager_versions = $previousManager
}
$env:NAIA_WEB_ADK_REPO = $ad
```

웹·키오스크의 정밀 발화 검사에는 원본 스튜디오 묶음에 들어 있는 `speech/atlas.bin` 3개가 필요합니다. 이 파일들은 Git에 포함되지 않습니다. `shell/docs/requirements.md`의 `FR-WEB-KIOSK-NVA.1`과 일치하는 원본을 준비하고, `jina`, `jina-anime`, `naia` 폴더의 상위 경로를 `NAIA_WEB_NVA_ATLAS_SOURCE`에 지정합니다. `shell/packages/shell`에서 `node scripts/web-nva-atlas.mjs`를 실행하면 원본 크기와 SHA-256을 대조합니다. 다른 버전의 얼굴 좌표와 섞지 마세요.

### PC 배경과 아바타

- 대화창을 닫은 채로 시작해도 선택한 아바타가 표시됩니다. 직접 켠 아바타 숨김 설정은 유지합니다.
- 동영상 아바타를 사용하면 상단 **＋ 초대**에서 동료를 초대하거나 **내보내기**로 제외할 수 있습니다. **함께 작업**을 누르면 현재 배경에서 각자에게 지시할 수 있습니다. 초대 명단은 작업공간별로 저장합니다.
- PC의 **설정 → 일반 → 배경**에서 **나이아의 집 · 한옥** 또는 **현대식 사무실**을 선택합니다. **집 꾸미기**에서 공간마다 가구와 조명을 따로 저장합니다. 기존 한옥 배치와 초대 명단은 유지됩니다.
- 사무실에는 작업 책상, 회전의자, 시계 수납장, 가죽 안락의자 등 9개 소품이 기본으로 배치됩니다. 두 공간 모두에서 아이디어 보드, 열대어 수조, 레코드장 등을 추가할 수 있습니다. 편집을 끝낸 뒤 소품을 누르면 모니터 전원이나 수납장 문 같은 동작을 볼 수 있습니다.
- 모바일에서는 **크게 보기 → 집 보기 → 공간·초대**를 엽니다. 기본값인 **PC 따라가기**를 유지하거나 휴대폰에서만 한옥이나 사무실을 선택할 수 있습니다. 소품 동작을 미리 봐도 PC의 배치는 바뀌지 않습니다.
- 상단 **나이아의 집**으로 잠시 방문했다면 **대화로**를 눌러 선택해 둔 배경으로 돌아갑니다.

### 아바타에게 소스 작업 맡기기

PC에서 **나이아의 집 → 개별 지시 → 모델·폴더**를 엽니다. 각 아바타에 메인 모델 또는 로그인한 Codex와 Claude 구독 모델을 지정할 수 있습니다. 구독과 설치 버전에 따라 실행 가능한 모델이 다릅니다. 메인 대화 모델은 그대로 유지됩니다.

등록된 휴대폰에서는 **팀 작업** 또는 크게 보기에서 초대한 아바타를 누릅니다. 질문·기본 작업공간·나이아 소스 중 하나를 고릅니다. PC와 휴대폰이 같은 대기열을 사용하며, 아바타 한 명은 3건, PC 전체는 4건까지 동시에 실행합니다. 대기 요청은 자리가 나면 시작합니다. 파일명 또는 빌드 작업의 충돌이 감지되면 실행을 보류합니다. 모든 파일 충돌을 예측할 수 없으므로 같은 파일을 여러 담당자에게 맡기지 마세요.

모바일 서버를 다시 시작하면 모바일 작업 카드가 사라질 수 있습니다. 접수가 불확실한 경우 PC 내역에서 먼저 확인하세요.

- 기본 작업공간은 현재 연결된 작업공간입니다. **나이아 소스**는 PC에 별도로 등록한 셸 소스에서 개별 지시를 실행합니다. 같은 파일에 동시에 쓰지 않도록 작업을 나누세요. 편집 결과가 실행 중인 앱에 반영되려면 검증과 빌드, 배포가 필요합니다.
- 파일을 수정하려면 작업공간 쓰기 허용이 필요합니다. Claude의 로컬 파일 도구는 해당 작업공간의 조회와 편집으로 제한됩니다. 공통 질문에는 쓰기 권한이 없습니다.
- 도구를 허용한 **개별 지시**에서 Codex와 Claude는 공개 자료를 읽을 때 `read_public_web`을 사용합니다. AIChat 연결은 `aichat_status`로 인증 성공 여부만 확인합니다. 일반방 내역 조회와 게시는 아바타 도구에 포함되지 않습니다. 터미널의 네트워크 설정은 그대로 유지됩니다.
- PC 전용 연결을 복원할 때는 `companion/naia-access/avatar_read.py`도 기존 `native.py` 옆에 설치하세요. Windows 사용자 홈의 `.naia-runtime/naia-access`와 사용자별 Python 3.14 설치 경로를 사용합니다. 공개 주소 승인 정책은 기존 나이아 전용 Chrome과 공유합니다.
- 소스 폴더 등록 파일은 사용자 홈 아래 `.naia-runtime/naia-access/house-project.json`입니다. `workspace`에 연결된 작업공간, `allowedBase`에 소스를 보관하는 상위 폴더, `project`에 그 안의 `packages/shell` 폴더를 절대 경로로 지정합니다. 개인 경로는 저장소에 포함하지 마세요.
- 캐릭터를 눌러 요청한 모델과 실행 모델, 답변 및 오류를 확인합니다. **파일 수정**은 편집 도구가 성공을 보고했다는 뜻입니다. **파일 수정 · 일부 오류**에는 재시도로 복구된 경우도 포함됩니다.

### 편집한 PC 앱 적용

등록된 Windows PC에서 **나이아의 집 → 개별 지시 → 모델·폴더 → 나이아 소스 → 검증 후 적용하고 재시작**을 선택합니다. 소스 작업을 마친 아바타의 내역에서도 시작할 수 있습니다. 빌드 중에는 수정한 코드가 사용자 권한으로 실행되므로 변경을 검토한 후 Windows 확인창에서 승인하세요.

- 타입 검사, 관련 테스트, 화면과 PC 실행 파일 빌드를 거치고 배포 전에 소스와 설치본이 바뀌지 않았는지 확인합니다. 작업 중이거나 저장이 끝나지 않은 경우 교체를 보류합니다. 진행 단계와 마지막 결과는 같은 메뉴에서 확인합니다.
- PC 실행 파일과 기억을 백업한 뒤 PC 앱만 다시 엽니다. 모바일 서버 및 에이전트 패키지의 교체는 별도 배포가 필요합니다.
- 이 기능은 개인 PC에 미리 구성한 빌드 환경을 사용합니다. 등록 파일 옆의 `house-pwsh.txt`에는 허용된 PowerShell 7.4 이상 실행 경로가 필요합니다. 등록한 체크아웃의 상위 빌드 폴더에 검증된 `Deploy-House.ps1`과 짝이 맞는 에이전트 소스, 그 상위에 `Deploy-Naia.ps1`과 빌드 도구가 있어야 합니다. 이 저장소의 `Prepare.ps1`은 소스만 준비합니다. 로컬 배포 도구와 개인 설정은 포함하지 않습니다.
- 실패한 단계의 로그는 사용자 홈 아래 `.naia-runtime/naia-access/house-update.log`에 저장됩니다. 로그에는 로컬 경로가 포함될 수 있습니다.

### 데스크톱 빌드 시 주의 사항

- 각 원본 README의 의존성과 빌드 절차를 따릅니다. 현재 실행 중인 프로그램은 별도 로컬 Windows x64 빌드입니다. 새 PC에서 실행하려면 원본 런타임과 의존성이 필요합니다.
- 셸 빌드에는 변경 없는 원본 `naia-agent` bfa2aa9를 별도 체크아웃해 그 안의 `src/main/adapters/grpc`를 `NAIA_AGENT_PROTO_DIR`로, `scripts/builds/agent-stdio-entry.mjs`를 `NAIA_AGENT_SCRIPT`로 사용합니다. 번들에 들어가는 시작 스크립트는 해당 체크아웃과 줄바꿈까지 같아야 합니다.
- 0.2.3에서 올릴 때는 셸과 수정한 에이전트 전체를 함께 빌드합니다. 위의 두 고정 커밋에 맞춰 gRPC 정의, 브리지, BGM 서비스, 실행 의존성도 함께 준비하세요. 로컬 검증에 사용한 `naia-memory` 0.1.4의 커밋은 `ab1f8002d31bffacf4779760eda727cc57a658a8`입니다. `progress-stage.cjs`는 일부 모듈만 변환하므로 버전 업그레이드에는 사용할 수 없습니다.
- 설치 전 대화와 기억을 별도로 백업하고 앱에서 설정 저장을 확인한 뒤 정상 종료합니다. 복구할 때도 셸과 에이전트를 같은 버전 조합으로 되돌리세요. `progress-rpc.cjs`는 Windows의 기존 로컬 런타임을 이용한 격리 통신 시험입니다.
- PC에서는 작업을 30초마다 확인합니다. 같은 에이전트 프로세스 안에서 최근 완료 32건을 최대 1시간 보관하며 결과 복구는 텍스트 128,000자까지 지원합니다. 백그라운드 버튼은 화면을 접습니다. 중단을 요청해도 이미 처리된 외부 작업이 취소되지는 않습니다.
- 모바일은 등록 기기의 최근 작업 한 건을 유지합니다. PC 서버를 종료하면 상태가 사라집니다. 새 활동 없이 5분이 지나거나 총 1시간이 되면 중단합니다. 모바일 자체의 셸 실행과 하위 에이전트 실행은 비활성 상태로 유지합니다.

## 별도 도구

- [로컬 배포 및 음악 폴더 사용법](나이아-배포.md)에는 기존 Windows 개인 설치본의 파일 배치가 필요합니다. 배포 스크립트는 저장소 루트에 놓고 빌드 완료된 파일만 지정합니다.
- 모바일 선곡은 PC의 `naia-settings/bgm-musics` 한 폴더만 읽고, 긴 곡은 등록된 기기와 로그인 세션 및 선택 곡에 묶인 쿠키로 구간 재생합니다. 화면과 로그인 유지는 사용자가 선택할 수 있으며 로그인 후 4시간을 넘지 않습니다. 화면을 떠나면 음악과 녹음을 중지합니다.
- 모바일에서 실패한 작업의 입력과 첨부는 같은 대화와 탭에서 복원할 수 있습니다. 완료·잠금·작업창 닫기·페이지 새로고침 시 사라집니다. 원문이나 음악 파일은 Git에 저장하지 않습니다.
- [GNM 데이터 출처 및 변경 사항](licenses/gnm/NOTICE.txt)과 [라이선스](licenses/gnm/LICENSE)를 포함합니다. 아바타 모델과 원화는 별도로 준비합니다.
- [모바일, AIChat, 전용 Chrome, 로컬 음성](companion/README.md)
- [NAS 백업과 복원](backup/README.md)

실행 중인 환경의 키·계정·접속 주소·개인 설정·아바타 그림·기억·대화는 이 저장소에 포함하지 않습니다. 모듈을 연결할 때는 각 도구의 등록 절차를 이용하세요. 개인 데이터를 소스 폴더에서 관리하지 마세요.

## 출처와 라이선스

작업실의 3D 소품 원작은 [NVIDIA SimReady](https://huggingface.co/datasets/nvidia/simready-assets)이며 [CodePawl의 GLB 변환본](https://huggingface.co/datasets/codepawl/simready-glb)을 사용했습니다. 이 모델을 조합하고 재질과 조명을 조정해 렌더링한 WebP 그림 7장에는 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)이 적용됩니다. [그림별 원본과 변경 내역](changes/shell/packages/shell/src/components/house/studio/ATTRIBUTION.md)을 함께 제공합니다.

Nextain의 [셸 코드](licenses/shell/LICENSE)와 [에이전트 코드](licenses/agent/LICENSE) 및 이들의 수정본에는 Apache License 2.0을 적용합니다. 원본의 AI 문맥 파일과 관련 문서에는 [셸 문맥 라이선스](licenses/shell/CONTEXT-LICENSE)와 [에이전트 문맥 라이선스](licenses/agent/CONTEXT-LICENSE)가 별도로 적용됩니다. 저작자는 [Nextain](https://github.com/nextain)이며 해당 문맥 파일 조건은 [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)입니다. [동반 도구의 외부 의존성과 출처](companion/SOURCES.md)를 참고하세요.
