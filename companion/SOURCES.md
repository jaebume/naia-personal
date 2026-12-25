# 원출처와 라이선스

이 폴더는 Windows용 Naia 보조 도구의 소스 사본입니다. 자체 작성 부분의 배포 조건은 저장소 소유자가 정합니다. 아래 목록은 해당 의존성의 원출처와 로컬 패키지 메타데이터 기준입니다. 외부 코드, 생성된 번들, 실행 파일, 휠, 개인 프로필, 음성 샘플, 그림과 모델 가중치는 이 소스 사본에 포함하지 않습니다.

## 자체 구현과 공개용 변경

- `mobile`은 기존 모바일 복구·첨부판을 바탕으로 만든 비동기 작업판을 선별했습니다. 기기 인증, 공유 대화, 사용자 승인, 브라우저 문서 처리, 음성 연결, 진행 조회와 중단, 아바타 렌더링 클라이언트가 들어 있습니다. 실제 모델을 호출하는 시험과 개인 환경을 읽는 통합 시험을 제외했습니다. 에셋은 빌드 시 준비합니다.
- `naia-access`는 AIChat 어댑터, 단일 방 작업 처리와 선택적 참여, Chrome 읽기, Windows 승인 및 MCP 연결 코드입니다. 서버·방·호출 대상·자격 증명을 등록 단계로 옮겼습니다. 개인 PC의 자동 승인 상태와 추가 작업공간 권한은 복사하지 않았습니다.
- `pulip`, `whisper`와 런처는 한국어 로컬 API, 시각·사전 전처리, 음성 구간 결합, 모델 선택과 프로세스 시작용 자체 코드입니다. 외부 추론 코드는 별도로 준비합니다. `engine.sha256`과 `requirements.lock`은 무결성 검사용 목록입니다.

## 모바일 의존성

| 의존성 | 원출처와 조건 |
| --- | --- |
| Tailscale tsnet | [tailscale/tailscale](https://github.com/tailscale/tailscale) · v1.106.8 · BSD-3-Clause |
| Go QR Code | [skip2/go-qrcode](https://github.com/skip2/go-qrcode) · da1b6568686e · MIT |
| Windows IPC | [tailscale/go-winio](https://github.com/tailscale/go-winio) · c4f33415bf55 · MIT |
| Go Windows API | [golang/sys](https://github.com/golang/sys) · v0.50.0 · BSD-3-Clause |
| PDF.js | [mozilla/pdf.js](https://github.com/mozilla/pdf.js) · pdfjs-dist 5.4.296 legacy · Apache-2.0. CMaps는 별도 Adobe 라이선스를 따릅니다. |
| fflate | [101arrowz/fflate](https://github.com/101arrowz/fflate) · 0.8.3 · MIT |
| esbuild | [evanw/esbuild](https://github.com/evanw/esbuild) · 0.25.12 · MIT |
| Playwright | [microsoft/playwright](https://github.com/microsoft/playwright) · 1.60.0 · Apache-2.0 |

나머지 Go 버전·체크섬은 `mobile/go.mod`와 `mobile/go.sum`을 참조하세요. PDF.js, Adobe CMaps와 fflate의 LICENSE는 빌드 시 패키지에서 복사하여 임베드합니다. 별도 실행 파일을 배포한다면 전이 의존성까지 포함한 고지 파일을 함께 준비하세요.

아바타 빌드는 상위 `shell` 체크아웃의 `packages/shell/src/lib/avatar/portrait-face.ts`와 `nva-procedural-motion.ts`를 사용합니다. 해당 체크아웃의 라이선스와 원출처 표기를 유지하세요. 개인 NVA 그림과 영상에 대한 사용권은 별도입니다.

## 한국어 음성 의존성

- [PulipTTS 소스 트리](https://api.github.com/repos/heavyrain39/PulipTTS/git/trees/947fe318e2e0fe24c64dd33b3a66f301e7a6df78)의 로컬 무결성 목록은 `pulip/engine.sha256`입니다. 상위 NOTICE는 Python 예제와 모델에 Apache-2.0을 표기합니다. 캐릭터 일러스트는 별도 조건입니다. `examples/infer_python.py`, `examples/korean_g2p.py`, `examples/korean_g2p_dict.json`과 압축을 푼 `docs/assets/model.int8.onnx.gz`를 사용합니다.
- [whisper.cpp b5907](https://github.com/ggml-org/whisper.cpp/releases/tag/b5907) · MIT. Windows x64 `whisper-bin-x64.zip`의 기준 SHA-256은 `ecca07b277d943e9b9f4712856a144b857271a6b333104e511e1988e80db582b`입니다.
- [ggml-small-q5_1.bin 원본](https://huggingface.co/ggerganov/whisper.cpp/blob/5359861c739e955e79d9a303bcbc70fb988958b1/ggml-small-q5_1.bin)의 기준 SHA-256은 `ae85e4a935d7a567bd102fe55afc16bb595bdb618e11b2fc7591bc08120411bb`입니다. 모델 저장소와 [OpenAI Whisper](https://github.com/openai/whisper)의 모델 배포 조건을 확인하세요.
- Python 패키지는 [PyPI](https://pypi.org/) 배포본을 기준으로 합니다. `pulip/requirements.lock`에 해당 Windows 환경에서 사용한 버전과 휠 해시를 기록했습니다. 로컬 휠 메타데이터에는 flatbuffers Apache-2.0, lameenc LGPL-3.0-or-later, NumPy BSD-3-Clause·0BSD·MIT·Zlib·CC0-1.0, ONNX Runtime MIT, packaging Apache-2.0 또는 BSD-2-Clause, protobuf BSD-3-Clause로 표기되어 있습니다.

Google Chrome, Codex CLI, AIChat 서비스와 그 계정은 별도입니다. 이 폴더는 타사 서비스의 이용 권한이나 API 키를 제공하지 않습니다.

