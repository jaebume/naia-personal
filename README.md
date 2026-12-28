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

두 원본의 고정 커밋을 각각 `shell`, `agent`로 가져와 검증한 변경 파일을 적용합니다. 기존 폴더가 있으면 중단합니다. 이전 커밋까지 필요하면 해당 폴더에서 `git fetch --unshallow origin`으로 이력을 받습니다. 원본 저장소에 변경을 직접 푸시하지 마세요. 내부 체크아웃의 수정분은 이 저장소에 자동 반영되지 않습니다.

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

Nextain의 [셸 코드](licenses/shell/LICENSE)와 [에이전트 코드](licenses/agent/LICENSE) 및 이들의 수정본에는 Apache License 2.0을 적용합니다. 원본의 AI 문맥 파일과 관련 문서에는 [셸 문맥 라이선스](licenses/shell/CONTEXT-LICENSE)와 [에이전트 문맥 라이선스](licenses/agent/CONTEXT-LICENSE)가 별도로 적용됩니다. 저작자는 [Nextain](https://github.com/nextain)이며 해당 문맥 파일 조건은 [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)입니다. [동반 도구의 외부 의존성과 출처](companion/SOURCES.md)를 참고하세요.
