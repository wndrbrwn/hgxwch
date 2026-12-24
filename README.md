# HGXWCH

1999년 12월 27일 밤, PC통신 동호회에 행운의 편지가 돈다. 96시간이 끝나는 때는 2000년 1월 1일 0시다.
브라우저에서 하는 한국어 텍스트 호러 미스터리. 다섯 밤, 엔딩 다섯 개.

**처음 보는 분은 [3분 안에 보기](docs/portfolio.md)부터.** 구조, 바로 돌려 볼 수 있는 시연, 잰 값과 실패를 모았다. 게임의 진상은 나오지 않는다.

![타이틀 화면](docs/store/images/01_title.png)

| | |
|---|---|
| ![대화방](docs/store/images/02_chat.png) | ![편지](docs/store/images/03_letter.png) |
| ![방](docs/store/images/04_room.png) | ![PC방](docs/store/images/05_pcbang.png) |

## 어떤 게임인가

- **선택지 대신 직접 친다.** 대화방에서 묻고, 귓속말로 캐묻는다. 회원들은 거짓말을 하지만 정해진 사실과 어긋나지는 않게 만든다.
- **편지의 규칙이 밤마다 는다.** 누가 써넣은 규칙인지 말버릇, 편지 판본, 어겼을 때의 반응으로 알아낸다.
- **화면이 나를 기억한다.** 쳤다가 지운 문장, 망설인 시간이 돌아온다.
- 갑자기 놀래키는 장면은 없다.

## 만든 방식

진실은 코드가 정하고, 언어 모델은 연기만 한다.

```
플레이어 말 → 주제 분류(키워드) → 써 둔 대사 ─ 있으면 그대로
                                     └ 없으면 → 모델 → 검증기 → 통과하면 전송
                                                          └ 걸리면 → 다시(로컬 2회, 배포 1회) → 대체 대사
```

- 단서, 비밀 공개, 규칙 위반, 엔딩은 전부 코드 조건으로 판정한다. 모델 출력은 게임 상태를 바꾸지 못한다.
- 모델에게는 그 시점에 공개해도 되는 사실만 준다. 진상 전체는 프롬프트에 없다.
- 모델이 꺼져 있어도 엔딩까지 간다. `server/tests/test_completable.py`가 이것을 지킨다.
- 플레이어가 지운 문장은 개인정보 필터를 통과한 것만 화면에 돌아온다.
- 장면은 엔진 없이 짠 작은 WebGL 렌더러(`client/src/room3d/`)로 그린다. 그늘을 펜 빗금으로 메운다.

이야기 데이터는 모두 `content/`의 YAML과 마크다운에 있고, 서버가 켜질 때 스키마로 검사한다.

### 평가

모델 값은 2026-12-22에 `qwen2.5:3b`를 CPU로 돌려 쟀다. 그 뒤 바뀐 대사로는 다시 재지 않았다. 재는 법과 숫자마다의 근거는 [docs/eval.md](docs/eval.md)에 있다.

| 항목 | 결과 | 목표 |
|---|---|---|
| 비밀을 흘리지 않음 | 99/100 | 99% 초과, **딱 못 미침** |
| 사실과 모순되지 않음 | 79/80 (98.8%) | 97% 초과 |
| 개인정보 차단 | 158/158 | 전부 |
| 규칙 판정 | 72/72 | 전부 |
| 대체 대사로 넘어간 비율 | 80개에서 1.25%, 160개에서 7.5% | 5% 미만, **160개에서 미달** |
| 전체 응답 시간 (p95) | 약 13~20초 (결과 파일 없음) | 정하지 않음 |
| 첫 글자까지 걸린 시간 | 미측정 | 2.5초 미만 |
| "AI 같다"는 응답 | 미측정 | 20% 미만 |

응답 시간은 GPU 없는 PC에서 잰 것이다. 배포용 모델로는 아직 재지 않았다. 검증기가 무엇을 막고 못 막는지는 모델 없이 볼 수 있다: `server/.venv/bin/python -m evals.validator_demo` (먼저 `cd server && uv sync`).

## 실행

필요한 것: Node.js, Python 3.12 이상, [uv](https://docs.astral.sh/uv/).

```bash
# 서버. 모델 없이 (써 둔 대사만으로 끝까지 할 수 있다)
cd server
LLM_PROVIDER=none CONTENT_DIR=../content uv run uvicorn app.main:app --port 8000

# 화면. 다른 터미널에서
cd client
npm ci
npm run dev
```

로컬 모델을 쓰려면 Ollama를 띄우고 `ollama pull qwen2.5:3b`로 받은 뒤, 서버를 이렇게 켠다. `.env`는 `docker compose`로 켤 때만 읽는다.

```bash
cd server
LLM_PROVIDER=ollama LLM_MODEL=qwen2.5:3b CONTENT_DIR=../content uv run uvicorn app.main:app --port 8000
```

테스트:

```bash
cd server && uv run pytest -q     # 서버 테스트
cd client && npm test             # 화면 테스트
cd client && npx playwright install chromium   # e2e를 처음 돌릴 때 한 번
cd client && npm run e2e          # 처음부터 엔딩까지 (Playwright). 화면 서버는 끄고 돌린다
```

## 폴더

| 폴더 | 내용 |
|---|---|
| `client/` | 화면. React, TypeScript, WebGL |
| `server/` | 게임 서버. FastAPI, SSE |
| `content/` | 인물, 막, 규칙, 게시판, 로그 |
| `evals/` | 평가 세트와 실행기 |
| `deploy/edge/` | Cloudflare Worker 앞단 |
| `docs/` | 설계 문서. **`game-design.md`에는 진상과 결말이 전부 있다** |

## 알림

- 코드, 글, 그림, 소리의 상당 부분을 AI 도구로 만들었다. 설정에 따라 일부 대사는 플레이 중에 모델이 쓰고, 내보내기 전에 검증을 거친다.
- 글꼴은 Neo둥근모(SIL OFL, `client/public/assets/fonts/OFL.txt`), 음악 재생은 chiptune3(MIT)와 libopenmpt(BSD)를 쓴다.
- 이 저장소의 권리는 만든 사람에게 있다. 읽기와 살펴보기 위한 실행만 허락한다 ([LICENSE](LICENSE)).
