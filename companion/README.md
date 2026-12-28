# Naia Windows 동반 도구

Windows x64용 모바일 웹, 로컬 음성 서버, 전용 Chrome과 AIChat 연결 소스입니다. 데스크톱 앱은 상위 프로젝트의 `shell`과 `agent`에서 별도로 빌드합니다. 외부 의존성과 자료의 출처는 [원출처와 라이선스](SOURCES.md)에 정리했습니다.

## 빌드와 격리 시험

Windows 11, Go 1.27.5, Node.js 22.24.0, 64비트 CPython 3.14와 Tk 환경을 기준으로 합니다. 새 체크아웃의 이 폴더에서 PowerShell을 실행합니다. npm 설치와 첫 Go 빌드는 패키지 레지스트리 또는 준비된 의존성 캐시가 필요합니다.

```powershell
python -I -B -X utf8 check.py
python -I -B -X utf8 pulip/test_pronunciation.py
Set-Location mobile
npm install --ignore-scripts --no-audit --no-fund
node build.cjs
Set-Location .build
$env:CGO_ENABLED='0'
$env:GOTOOLCHAIN='local'
go test -mod=readonly -count=1 .
go build -mod=readonly -trimpath -ldflags '-s -w' -o mobile-private.exe .
node ..\progress-check.cjs
node ..\reading-check.cjs
node ..\resume-check.cjs
```

`check.py`는 임시 폴더에 복사한 모듈만 불러와 기본 승인 상태, 등록 전 차단, URL 검사, 시각 읽기와 PCM 인코딩을 확인합니다. 마지막 브라우저 시험에는 Program Files에 설치된 Chrome이 필요합니다. 임시 컨텍스트와 가짜 응답을 사용합니다. 실제 계정이나 모델은 필요 없습니다.

`build.cjs`는 새 출력 폴더에 모바일 소스와 Go 임베드 자료를 준비합니다. 기존 폴더는 덮어쓰지 않습니다. 다시 빌드하려면 `node build.cjs .build-next`처럼 새 이름을 지정하고 그 폴더에서 Go 명령을 실행합니다. 기본값은 모바일 아바타 목록이 비어 있습니다. 아바타를 쓰려면 빌드 전에 다음 변수를 지정합니다.

- `NAIA_SHELL_SOURCE`는 Naia Shell 소스 루트입니다. 기본 위치는 `mobile`을 기준으로 `../../shell`입니다.
- `NAIA_HOUSE_STILLS=1`을 함께 지정하면 설치된 Chrome과 Playwright로 등록된 모델의 손님용 WebP를 오프라인에서 렌더링합니다. Playwright 위치는 필요할 때 `NAIA_PLAYWRIGHT`로 지정합니다. 출력 폴더의 `house_stills_generated.go`와 모바일 실행 파일에 그림이 들어가므로 개인용으로 보관합니다. 모델이나 의상을 바꾸면 손님 이미지도 다시 빌드합니다.
- 모바일의 **크게 보기 → 집 보기 → 초대**에서 대화 상대를 포함해 최대 네 명이 보입니다. 가구와 조명은 PC에서 저장하고, 휴대폰 손님 명단은 **PC 구성 불러오기 → 적용하기**로 다시 동기화할 수 있습니다. PC의 작업과 명령 대상은 바뀌지 않습니다.
- `NAIA_PORTRAIT_DIR`는 사용자가 검토한 NVA 폴더만 담은 별도 디렉터리입니다. `build.cjs`에 나열한 이름과 클립 규격만 지원합니다. 빌드 시 클립 해시와 렌더링 메타데이터가 생성됩니다. 실행 시에는 데스크톱에서 선택한 같은 클립의 해시를 확인합니다. 개인 자료로 만든 실행 파일과 빌드 결과를 공개하지 마세요.

## 모바일에서 대화 이어 읽기

답변을 읽어 줄 준비가 길어질 때는 **음성 취소**를 누르면 바로 다른 작업을 할 수 있습니다. 재생이 시작되면 같은 자리에 **재생 중지**가 표시됩니다. 두 버튼 모두 이번 음성에만 적용되며 PC 작업이나 작성 중인 메시지에는 영향을 주지 않습니다. 이후 답변도 자동으로 읽지 않게 하려면 **답변 읽기**를 끄세요.

나이아가 먼저 건넨 안부를 음성으로 준비하는 동안 이전 대화를 읽거나 답장을 쓰거나 첨부를 고르면 자동 낭독을 취소합니다. PC에서 다른 대화를 열거나 더 최근 메시지가 와도 마찬가지입니다. 안부는 글로 남으므로 편할 때 **다시 듣기**를 누르세요.

대화 목록에서 다른 대화를 확인하고 돌아오면 이전 메시지를 펼쳐 둔 범위와 읽던 줄을 복원합니다. 같은 탭에서 최근에 떠난 대화 8개까지 위치를 기억합니다. 잠그거나 새로고침하면 이 위치는 사라집니다. **최근 대화 열기**, 작업 결과 열기와 PC 대화 자동 전환은 마지막 메시지를 보여 줍니다. 읽던 메시지가 삭제되었거나 구분하기 어려울 때도 마지막 메시지로 이동합니다.

예전 메시지를 읽는 동안에는 PC에서 새 답변이 와도 현재 대화와 읽던 위치를 유지합니다. 긴 답변을 읽을 때 화면을 돌리거나 키보드와 아바타 크기가 바뀌면 브라우저가 지원하는 범위에서 읽던 줄을 따라갑니다. 입력창 오른쪽의 **↓ 새 메시지** 또는 **↓ 최신으로**를 누르면 작성 중인 내용을 유지한 채 지금 읽는 대화의 끝으로 이동합니다. PC에서 더 최근에 연 다른 대화로 바꾸려면 **최근 대화 열기**를 누르세요. 읽던 위치와 새 메시지 수는 기기에 저장하지 않습니다.

같은 탭에서 연결이 잠시 끊겼다면 화면을 열어 두세요. 연결이 돌아오면 대화 기록과 전송 결과를 확인합니다. 전송 도중 응답을 받지 못했을 때는 기존 요청 번호로 접수 여부를 확인하며 메시지나 첨부를 자동으로 다시 보내지 않습니다. 같은 내용을 다시 보내려는데 접수 결과가 불분명하면 확인창이 뜹니다. 이때 PC의 작업 내역을 먼저 확인하세요.

작업실에서 편집하는 동안에는 파일 이름과 본문을 제외하고 사용 중 상태만 알립니다. 대화 탭으로 돌아가도 저장 전 편집 내용이 있으면 이 상태가 유지됩니다. 탭이 백그라운드로 가거나 연결이 끊기면 상태 전달이 멈출 수 있습니다. 잠금·세션 만료·새로고침 때는 작성 중인 내용이 지워지므로 먼저 저장하세요.

## 개인 실행 폴더

저장소 밖에 현재 Windows 사용자만 관리하는 새 경로를 만드세요. 기존 설치 폴더에 덮어쓰지 마세요. 실행 시 기기 등록 파일, TLS 상태, 전용 브라우저 프로필, 승인 기록과 대화가 생성될 수 있습니다. 개인 실행 폴더와 백업은 버전 관리와 동기화에서 제외하세요.

| 위치 | 준비할 파일 |
| --- | --- |
| `mobile` | 빌드한 `mobile-private.exe`와 소스의 `Naia-Mobile.pyw`. 빈 폴더 `empty`와 `작업실`도 만듭니다. |
| `naia-access` | Python과 CJS 파일, `codex-only/codex.cmd`. 이 폴더는 모바일 승인 파이프에도 사용합니다. |
| `pulip` | 이 폴더의 소스, 잠금 파일과 아래의 `engine`. 개인 발음 사전은 `dictionary.example.txt`를 `발음사전.txt`로 복사해 만듭니다. |
| `whisper` | Python 파일과 아래의 실행기·모델. `temp`에 일시적 음성 파일이 생깁니다. |
| 루트 | 선택 도구 `Naia-Models.pyw`. 데스크톱을 종료한 뒤 모델을 변경하며, 설정 백업도 비공개로 유지하세요. |

데스크톱은 `%LOCALAPPDATA%\Naia\naia-shell.exe`, Codex CLI는 `%LOCALAPPDATA%\Programs\OpenAI\Codex\bin\codex.exe`, 기본 Python은 `%LOCALAPPDATA%\Programs\Python\Python314\python.exe` 기준입니다. ADK와 `.naia\adk-path`는 사용자 홈의 `naia-adk`를 가리켜야 합니다. 모바일 대화는 해당 ADK의 Codex 설정과 공유 대화 폴더를 사용합니다. 외부 모델 사용에는 가입 계정과 비용이 필요할 수 있습니다.

## 한국어 음성

풀잎·서리·바람은 합성 전에 같은 한국어 읽기 규칙을 사용합니다. 개인 실행 폴더에 `pronunciation.py`, `korean_reading.py`, `pronunciation.db`, `pulip_server.py`를 함께 배치하세요. 기존 `engine`과 개인 `발음사전.txt`는 유지합니다. 실행 중인 음성 서버는 다시 시작해야 새 기본 사전을 읽습니다.

| 입력 | 음성으로 읽는 예 |
| --- | --- |
| `https://www.naver.com/search?q=sample` | 네이버 |
| `news.naver.com에서` | 네이버 뉴스에서 |
| `3개월, 100개, 21명` | 삼 개월, 백 개, 스물한 명 |
| `12,500원, 3~5일` | 만 이천오백 원, 삼 일에서 오 일 |
| `2026-06-15 14:30` | 이천이십육 년 유월 십오 일 오후 두 시 삼십 분 |

PC는 로컬 vLLM TTS 주소가 `http://127.0.0.1:18243` 또는 `http://localhost:18243`일 때 원래 숫자 표기를 보냅니다. 마크다운 링크는 제목을 읽고 웹 주소는 호스트만 남깁니다. 알려진 호스트는 서비스명으로, 그 밖의 주소는 도메인과 닷컴 같은 접미사로 읽습니다. 모르는 영단어는 풀잎 엔진의 원래 발음 규칙을 따릅니다. 전화번호와 인증번호는 각 숫자를 보존합니다. 메시지 원문은 바꾸지 않습니다.

개인 발음은 기존처럼 런처의 **발음 사전 열기**에서 한 줄에 `MyApp=마이앱` 또는 `18:00=저녁 여섯 시` 형태로 지정합니다. UTF-8로 저장하면 다음 요청에서 반영됩니다. 개인 사전은 최대 64KiB와 첫 1,000줄을 사용합니다. 누락되거나 읽을 수 없으면 기본 사전으로 계속 동작합니다.

기본 사전은 읽기 전용 SQLite 파일이며 기본 키로 단어를 조회합니다. 페이지 캐시는 16KiB로 설정했습니다. 발화, 조회 내역, 개인 사전은 DB에 기록하지 않습니다. 기본 사전을 바꾸려면 소스의 `pulip/readings.txt`에서 같은 발음의 표제어를 공백으로 구분해 한 줄에 작성하고 `python -I -B pulip/build_dictionary.py`로 DB를 다시 만드세요. 별도 패키지는 필요 없습니다. DB가 없거나 열리지 않으면 시각·숫자 규칙과 개인 사전은 계속 동작합니다.

### 엔진 준비

1. [원출처와 라이선스](SOURCES.md)의 PulipTTS 버전에서 `examples`의 Python 파일 두 개와 사전 JSON, 루트의 `LICENSE`, `NOTICE`, `README.md`를 `pulip/engine` 바로 아래에 놓습니다. `docs/assets/model.int8.onnx.gz`를 풀어 같은 폴더에 `model.int8.onnx`로 저장합니다. 파일 해시는 `engine.sha256`과 일치해야 합니다.
2. Whisper 실행 파일과 필수 DLL을 `whisper/bin/b5907/Release`에 두고 `whisper/models/ggml-small-q5_1.bin`을 준비합니다. [무결성 정보](SOURCES.md)를 확인하세요.
3. 개인 실행 폴더에서 다음 명령을 실행합니다.

```powershell
python -m venv pulip\env
.\pulip\env\Scripts\python.exe -m pip install --only-binary=:all: --require-hashes -r pulip\requirements.lock
.\pulip\env\Scripts\pythonw.exe -I -B -X utf8 pulip\Naia-Pulip.pyw
```

런처에서 시작하면 로컬 TTS, STT와 데스크톱을 엽니다. 합성은 `http://127.0.0.1:18243/v1/audio/speech`, 인식은 `http://127.0.0.1:18242/v1/audio/transcriptions`입니다. 데스크톱 음성 설정에서 해당 로컬 서버를 선택합니다. STT만 필요하면 `whisper/Naia-Voice.pyw`를 사용할 수 있습니다. 로컬 음성 포트는 외부에 공개하지 마세요.

## 선택 기능과 첫 연결

- **AIChat·Chrome**에 연결하려면 API `/api/v1/agent`와 `naia` 에이전트를 지원하는 서버가 필요합니다. 기본 경로에 설치된 Node.js, Chrome과 데스크톱의 `agent/node_modules/playwright`를 사용합니다. 에이전트가 MCP 명령을 공백으로 나누므로 이 기능은 Python과 개인 실행 폴더 경로에 공백이 없어야 합니다.
- 개인 실행 폴더의 로컬 콘솔에서 `python -I -B -X utf8 naia-access\vault.py`를 실행합니다. 서버 호스트, 방 ID, 허용할 비서 ID를 입력하고 마지막 프롬프트에서만 토큰을 입력합니다. 워크스페이스나 명령 인수에 토큰을 기록하지 마세요. 새 등록은 현재 Windows 사용자의 DPAPI로 저장되며 기존 등록을 덮어쓰지 않습니다. 이 사본의 등록 형식은 기존 설치와 다릅니다.
- 등록 후 풀잎 런처로 데스크톱을 시작하면 해당 세션에서만 전용 MCP를 사용합니다. AIChat 자동 참여, 게시, 호출과 첨부는 기본으로 꺼져 있습니다. 자동 참여를 켜면 선택한 방의 대화 일부가 Codex로 전달되고 실제 게시 또는 다른 비서 호출이 발생할 수 있습니다.
- **모바일**은 `pythonw -I -B -X utf8 mobile\Naia-Mobile.pyw`로 시작합니다. PC와 휴대폰에서 같은 Tailscale 계정을 사용하세요. MagicDNS와 HTTPS 인증서가 필요합니다. 같은 계정의 휴대폰 한 대만 온라인에 두고 등록 화면에서 일회용 코드를 직접 입력합니다. 브라우저 키를 잃어버린 경우 PC에서 브라우저 재등록을 사용합니다.
- 모바일 `/chat`은 PC 서비스가 켜져 있는 동안 계속됩니다. 상태는 전면에서 약 2.2초마다 확인하고 30초마다 알립니다. 5분간 감지된 활동이 없거나 총 1시간이 지나면 중단합니다. 최근 결과 한 건은 최대 한 시간 보관합니다. 이미 실행된 외부 동작은 중단해도 되돌아가지 않습니다. 일반 대화와 첨부를 보내면 요청 내용이 설정된 Codex로 전달됩니다.

