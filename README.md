# HGXWCH

1999년 12월 27일 밤, PC통신 동호회에 행운의 편지가 돈다. 96시간이 끝나는 때는 2000년 1월 1일 0시다.
브라우저에서 하는 한국어 텍스트 호러 미스터리. 다섯 밤, 엔딩 다섯 개.

설계와 평가 결과는 [포트폴리오 글](docs/portfolio.md)에 정리했다. 줄거리의 진상은 나오지 않는다.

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

## 구조

판정은 코드가 하고, 언어 모델은 대사만 맡는다. 모델의 대사는 검증기를 통과해야 나가고, 모델이 꺼져 있어도 엔딩까지 간다.

- 이야기 데이터는 `content/`의 YAML과 마크다운에 있다. 서버가 켜질 때 스키마로 검사한다.
- 3D 장면은 직접 짠 WebGL 렌더러(`client/src/room3d/`)로 그린다.
- 평가 방법과 결과는 [docs/eval.md](docs/eval.md)에 있다.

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
