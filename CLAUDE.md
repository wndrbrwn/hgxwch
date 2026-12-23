# CLAUDE.md

이 저장소는 1999년 PC통신 호러 미스터리 게임 **HGXWCH**다. 작업 전에 아래 문서를 읽는다.

- `docs/game-design.md`: 세계관, 인물, 진상, 막 구조 (스토리 기준)
- `content/rules/rules.yaml`: 편지 규칙의 단일 기준 (판정·반응 포함)
- `docs/style-guide.md`: **게임에 들어가는 모든 텍스트, 그래픽, UI, 소리, 홍보물은 이 가이드를 따른다.** 개성(Y2K 힙함)과 AI 티 없애기 기준
- `docs/architecture.md`: 구조, AI 시스템, API 명세
- `docs/eval.md`: 평가 지표와 세트
- `docs/tasks.md`: 작업 목록, 역할 분담, 완료 기준

## 핵심 원칙

1. **진실은 코드가, 연기는 LLM이.** 단서 획득, 비밀 공개, 규칙 위반 판정, 엔딩 판정은 코드 조건으로만 결정한다. LLM 출력으로 게임 상태를 직접 바꾸지 않는다. 규칙 판정에는 LLM을 쓰지 않는다.
   - NPC는 다른 사람이 쓴 규칙의 작성자를 대신 밝히지 않는다 (`never_say`, 검증기에서 검사).
2. **LLM 출력은 검증 후 전송.** NPC 응답은 반드시 응답 검증기를 거친다. 검증기를 우회하는 경로를 만들지 않는다.
3. **NPC에게는 공개 가능한 사실만.** 프롬프트에 진상 전체를 넣지 않는다.
4. **비용 0원.** 새 유료 서비스나 의존성을 추가하기 전에 사람에게 묻는다.
   - 배포 구조: 화면과 앞단은 Cloudflare Worker(`deploy/edge`), 게임 서버는 Render 무료, 모델은 Workers AI 무료(선택). 결제 수단을 등록하지 않는다.
   - **모델 없이도 엔딩까지 가야 한다.** 대답 순서는 써 둔 대사 → 모델 → 대체 대사. 모델은 써 둔 대사가 없을 때만 부른다 (`tests/test_completable.py`가 지킨다).
   - 호출 상한(재시도 포함): 막 8, 한 판 30, IP별 하루 90. 모델이 안 되는 것을 이유로 진행을 막지 않는다.
   - 자동 테스트는 실제 모델을 부르지 않는다. 재지 않은 수치는 "미측정"으로 적는다.
5. **깜짝 놀래키기 금지.** 큰 소리, 튀어나오는 이미지, 갑작스러운 전환을 만들지 않는다. 무서운 순간엔 소리를 빼고 효과를 서서히 올린다 (`content/acts/common.yaml` horror_direction).
6. **설명하지 않는다.** 02:22의 정체, 상우의 생사, 아무도 쓰지 않은 규칙을 설명하는 대사·화면·주석을 게임 텍스트에 넣지 않는다. 해당 존재는 스크립트 전용이다.
7. **플레이어 흔적은 PII 필터를 거친다.** 지운 문장과 답장은 세션 안에서만 쓰고, 필터를 통과한 것만 화면에 되돌린다.
8. **AI 게임 티 줄이기.** 게임 화면·텍스트 어디에도 AI, LLM, 챗봇이라는 말을 쓰지 않는다. NPC 대사는 사람다움 레이어를 거치고, 현대 웹 UI 관례(둥근 카드, 그림자, 부드러운 애니메이션)를 게임 UI에 쓰지 않는다. AI가 만든 이미지·음성·음악도 에셋으로 쓸 수 있지만 AI 티가 날 수 있으면 `ai_tell`로 표시한다. 블라인드 플레이 테스트 목표("AI 같다" 응답 20% 미만)는 그대로다.

## 작업 범위 (중요)

| 역할 | 수정 가능 | 읽기만 |
|---|---|---|
| 에이전트 A (클라이언트) | `client/` | 나머지 전부 |
| 에이전트 B (서버·AI) | `server/`, `evals/` | 나머지 전부 |

- `docs/`, `content/`는 에이전트도 직접 수정한다. 단 **진상·결말 같은 핵심 설정(`content/facts/`, 엔딩, 02:22·상우 관련)을 바꾸는 결정은 제안만** 하고(`content/_drafts/`), 멈추고 이유를 남긴다.
- **AI가 만든 것은 AI가 만든 것으로 둔다.** 텍스트, 이미지, 손글씨, 음성, 음악도 에이전트가 만든다. AI 티가 날 수 있는 것은 콘텐츠 항목의 `ai_tell` 필드나 `~/projects/AI_TELLS.md`에 표시하고, 사람이 나중에 골라 바꾼다 (기준은 `docs/style-guide.md` 2.5).
- `ai_tell` 필드는 서버 스키마(`extra="forbid"`)가 아직 받지 않을 수 있다. 받기 전까지는 `AI_TELLS.md`에 적는다.
- **에이전트가 만들 수 없는 것은 사람이 나중에 한다.** 사람 녹음, 직접 찍은 사진, 유료 도구가 필요한 것 등은 멈추거나 묻지 말고, 가능한 만큼 대체물을 만든 뒤 `~/projects/AI_TELLS.md`에 "사람이 나중에"로 적고 다음 작업으로 넘어간다. 보고의 남은 문제에도 한 줄 적는다.
- `shared/`는 **추가만** 직접 수정할 수 있다 (새 스키마, 새 필드, 새 step).
  - 근거는 `content/`와 `docs/`에 있는 내용으로 한다. 없는 내용을 지어내지 않는다.
  - 기존 필드 이름·타입 변경이나 삭제는 여전히 NEED_HUMAN이다. 멈추고 제안을 남긴다.
  - `shared/` 변경은 기능 코드와 분리해 `spec:` 접두사로 커밋하고, 바로 master에 머지한다 (예: `spec: add StoryEvent schema`).
  - 바꾼 내용을 `docs/architecture.md`에 한 줄 적는다 (이 경우에 한해 `docs/` 수정 허용).
- 핵심 설정(진상·결말) 변경 제안만 `content/_drafts/`에 쓴다. 나머지 콘텐츠는 `content/`에 직접 쓴다.
- API 명세(`shared/openapi.json`)와 다르게 구현하지 않는다. 명세가 부족하면 멈추지 말고 위 규칙대로 `shared/`에 직접 추가한다.

## 글로벌 버전 대비

나중에 영어, 중국어, 일본어 같은 글로벌 버전을 패치로 낼 계획이다. 지금은 한국어판을 만들고, 번역을 미리 만들지 않는다. 대신 나중에 막히지 않게 짠다.

- **화면 글로 동작을 정하지 않는다.** 표시되는 한국어 문장을 정규식이나 `includes`로 읽어 분기하지 않고, id·step·필드 같은 값으로 가른다. 서버가 문장만 줘서 어쩔 수 없으면 그 문장과 판별 함수를 `client/src/text/`에 함께 둔다.
- **새 문구는 로직과 떼어 둔다.** 파일 위쪽의 이름 있는 상수나 `client/src/text/`, 서버·이야기 문구는 `content/`에 둔다. 여러 곳에서 쓰는 문장은 한 번만 적는다.
- **문장을 조각으로 잇지 않는다.** 이름·숫자가 들어가는 문장은 통째로 만드는 함수로 둔다 (어순과 조사가 언어마다 다르다).
- **글자 폭과 길이를 한국어로 못 박지 않는다.** 칸 맞춤은 공용 폭 계산을 쓰고, 번역문이 길어질 수 있다고 본다.
- **저장 값과 API 값에는 표시 문구를 넣지 않는다.** 언어가 바뀌어도 이어하기가 되어야 한다.
- 그림·소리에 한글이 들어가면 그 글이 무엇인지 코드나 콘텐츠에서 찾을 수 있게 둔다.
- 기존 코드는 그 부분을 고칠 때 조금씩 옮긴다. 번역 라이브러리 추가, 출시 언어, 번역 방식, 현지화 범위(이름·배경)는 사람이 정한다.

## 작업 방식

- 한 번에 `docs/tasks.md`의 작업 한 줄만 수행한다. 사람이 이어서 하라고 했으면 멈추지 않고 범위 안의 다음 일로 넘어간다.
- 시작 전: 해당 작업의 완료 기준을 확인하고 계획을 짧게 적는다.
- 끝날 때: 변경 요약, 테스트 결과, 남은 문제, 다음 추천 작업을 남기고 멈춘다.
- 테스트 없이 완료라고 하지 않는다. 서버는 Pytest, 클라이언트는 Vitest, 흐름은 Playwright.
- AI 관련 변경(프롬프트, 검증기, 판정기)은 `evals` 축소 세트를 실행하고 결과를 함께 보고한다.

## 커밋 규칙

- 브랜치: `agent/client`, `agent/server`에서 작업, main에 직접 커밋하지 않는다.
- 커밋 메시지: `feat(server): NPC 응답 검증기 v1` 형식 (feat, fix, refactor, test, chore, docs). `shared/` 변경만 `spec:` 접두사
- 작은 단위로 자주 커밋한다.

## 금지 사항 (사람이 풀지 않은 것은 그대로)

- `git push` 금지. 푸시는 사람이 한다.
- `sudo`와 시스템 패키지 설치는 먼저 사람에게 묻는다.
- `.github/` 워크플로: `pull_request_target` 금지, 권한은 읽기 전용.
- 비용이 드는 서비스나 유료 API(유료 TTS·이미지·음악 생성 포함)는 쓰기 전에 묻는다.

- API 키, 토큰을 코드나 커밋에 넣지 않는다. `.env`만 사용하고 `.env`는 커밋하지 않는다.
- 클라이언트 코드에서 LLM API를 직접 호출하지 않는다.
- 실제 곡, 실존 브랜드·통신사 이름, 실제 참사를 콘텐츠에 넣지 않는다.
- 2000년 이후의 용어·기술을 게임 내 텍스트에 쓰지 않는다 (스마트폰, 카톡, 와이파이 등).
- 의존성을 추가할 때는 이유를 커밋 메시지나 보고에 적는다.

## 개발 환경

- WSL2 Ubuntu + Docker. 명령어는 bash 기준.
- 서버: `cd server && uv run pytest` / 실행: `docker compose up`
- 클라이언트: `cd client && npm run dev` / 테스트: `npm test`
- 평가: `python -m evals.run --suite smoke`
- LLM: 개발은 Ollama(`LLM_PROVIDER=ollama`), 배포 Provider는 `.env`로 교체

## 코드 스타일

- Python: ruff, 타입 힌트 필수, Pydantic 스키마로 입출력 정의
- TypeScript: strict 모드, API 타입은 `shared/openapi.json`에서 생성한 것만 사용
- 주석과 문서는 한국어, 식별자는 영어

- Write all commit messages in English (Conventional Commits), e.g. feat(server): add content schema loader.

## Token saving rules
- Read only the docs needed for the current task line. Do not re-read all of docs/ every time.
- Run tests quietly (pytest -q, vitest run --reporter=dot) and read only failures.
- Keep plans to 5 lines and reports to a short table. No long explanations.
- Do not paste large files or logs into the conversation; use grep or head instead.
