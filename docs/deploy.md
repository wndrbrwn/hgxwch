# 배포 순서 (0원)

화면과 `/api` 앞단은 Cloudflare Worker, 게임 서버는 Render 무료, 모델은 처음에 끈 채로(`none`) 시작한다.
**Cloudflare와 Render 어디에도 결제 수단을 등록하지 않는다.** Workers AI 무료 플랜은 하루 몫(10,000 Neurons)을 넘으면 요금 대신 오류가 난다.
실제 배포와 `git push`는 사람이 한다.

## 1. 배포 전 점검 (로컬)

```bash
cd server && uv run ruff check . && uv run pytest -q && cd ..
bash server/scripts/docker_smoke.sh          # 저장소 루트에서. 모델 없이 돈다
cd deploy/edge && npm test && cd ../..
cd client && npm ci && npm run build && cd ..   # client/dist가 Worker에 올라간다
```

## 2. 올리는 순서

1. 비밀값을 하나 만든다: `openssl rand -hex 32`. 채팅이나 저장소에 적지 않는다.
2. 서버 브랜치와 클라이언트 브랜치를 `master`에 머지하고 푸시한다 (Render는 기본 브랜치를 쓴다).
3. Render: 카드 없이 가입 → New → Blueprint → 저장소 선택 → `EDGE_SECRET`에 1의 값 → 만들기. `SESSION_SEAL_KEY`는 Render가 만든다. 배포가 끝나면 `https://<이름>.onrender.com/healthz`가 `{"status":"ok"}`인지 본다.
4. `deploy/edge/wrangler.jsonc`의 `ORIGIN`을 그 주소로 바꾼다.
5. Cloudflare 무료 계정으로:

```bash
cd deploy/edge
npx wrangler login
npx wrangler deploy                  # 화면과 앞단. 주소가 나온다
npx wrangler secret put EDGE_SECRET  # 1과 같은 값
```

6. 나온 주소에서 가입 → 대화방 → 말 걸기까지 해 본다. 비밀값을 넣기 전에는 `/api`가 503 `edge_not_configured`다.

### 모델을 켜려면 (선택)

1. Cloudflare 대시보드에서 계정 ID와 Workers AI용 API 토큰을 만든다. `.env`에만 `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`으로 적는다.
2. 비교한다 (한 번에 최대 2,000 Neurons):

```bash
set -a; . ./.env; set +a
CONTENT_DIR=$PWD/content uv run --project server python -m evals.compare_models
```

3. 말투가 좋고 누설이 0인 모델이 있을 때만 켠다. `render.yaml`에서 `LLM_PROVIDER`를 `openai_compatible`로 바꾸고 `LLM_BASE_URL`·`LLM_MODEL`·`LLM_API_KEY` 주석을 푼 뒤 값은 Render 대시보드에 넣는다. "생각 노출·빈 답"이 0이 아니면 `LLM_EXTRA_BODY`로 생각 과정을 꺼야 한다. 끄는 방법은 모델 문서에서 확인한다 (아직 미확인).

## 3. 환경변수

| 이름 | 기본 | 설명 |
|---|---|---|
| `LLM_PROVIDER` | ollama | 배포는 `none`(모델 없이) 또는 `openai_compatible` |
| `EDGE_SECRET` | | Worker에 넣은 값과 같게. 있으면 Worker를 거치지 않은 요청은 403 |
| `SESSION_SEAL_KEY`, `SESSION_SEAL_DAYS` | , 30 | 진행 상황을 잠그는 키(32자 이상). 바꾸면 전에 맡긴 것을 못 연다 |
| `AI_CALLS_PER_ACT` / `AI_CALLS_PER_GAME` / `AI_CALLS_PER_IP_DAY` | 8 / 30 / 90 (로컬 0) | 재시도를 포함한 모델 호출 상한. 0이면 끔 |
| `LLM_MAX_RETRIES` | 1 (로컬 2) | 대답이 버려졌을 때 다시 부르는 횟수 |
| `CHAT_LINES` | 1 | 써 둔 잡담을 먼저 쓴다 |
| `LLM_EXTRA_BODY` | | 요청에 더할 JSON (생각 과정 끄기 등) |
| `LLM_BASE_URL`, `LLM_MODEL`, `LLM_API_KEY` | | 대시보드에서 직접 입력. 저장소에 넣지 않는다 |
| `LLM_PRICE_IN_PER_1K`, `LLM_PRICE_OUT_PER_1K` | 0 | 0이면 비용을 세지 않아 하루 상한이 작동하지 않는다 |
| `LLM_DAILY_COST_LIMIT_USD` | 0 | UTC 날짜마다 다시 센다. 가격이 있으면 반드시 양수 |
| `LLM_SESSION_CALL_LIMIT` | 300 | 세션당 LLM 호출 수 |
| `CORS_ORIGINS` | | Worker를 쓰면 필요 없다. 화면을 다른 주소에 둘 때만 |
| `RATE_REQUESTS_PER_MIN` / `RATE_SESSIONS_PER_HOUR` / `RATE_MESSAGES_PER_MIN` | 600 / 30 / 40 | IP별 제한. 0이면 끔 |
| `SESSION_MAX` / `SESSION_IDLE_HOURS` / `SESSION_PRESSURE_IDLE_MIN` | 500 / 24 / 30 | 메모리 세션 상한. 차면 30분 넘게 쉰 세션만 버리고, 없으면 새 세션을 429 `server_full`로 거절 |
| `MAX_BODY_BYTES` | 16384 | 요청 본문 상한 |
| `REPLY_BUDGET_SEC` | 30 | NPC 대답 하나의 시간 상한. 넘으면 남은 재시도 대신 대체 대사. 0이면 끔 |
| `DATABASE_URL` | | `sqlite:///...`이면 llm_calls·npc_replies 기록. 디스크가 없는 Render 무료에서는 비워 둔다 |
| `FORWARDED_ALLOW_IPS` | `*` (이미지) | 믿을 프록시 주소. 아래 4번 참고 |

서버는 시작할 때 위험한 조합(키 없음, 가격이 있는데 상한 0, CORS 비어 있음)을 `설정 확인:` 경고로 로그에 남긴다.

## 4. 무료 한도와 알아 둘 것

- Render: 15분 무접속이면 잠들고 깨는 데 1분쯤 걸린다. 그동안 화면은 전화를 다시 건다. 한 달 750시간.
- 진행 상황은 암호화해 플레이어 브라우저에 맡긴다. 서버가 다시 켜지면 화면이 되돌려 보낸다. 최대 1분쯤 전으로 돌아갈 수 있고, 브라우저 기록을 지우면 사라진다.
- Worker: 하루 10만 요청. 정적 파일은 세지 않는다. 배포 뒤 대시보드에서 하루 요청 수를 한 번 본다.
- 디스크가 없어 `llm_calls` 기록과 IP별 호출 수는 서버가 다시 켜지면 0부터 센다. Workers AI의 하루 몫은 Cloudflare가 따로 막는다.
- `EDGE_SECRET`이 있으면 `X-Forwarded-For`는 보지 않는다. Worker 없이 쓸 때만 `FORWARDED_ALLOW_IPS`를 프록시 대역으로 좁힌다.

## 5. Oracle 무료 VM (선택)

```bash
docker build -f server/Dockerfile -t hgxwch-server .
docker run -d --restart unless-stopped --name hgxwch -p 127.0.0.1:8000:8000 \
  --env-file .env -e FORWARDED_ALLOW_IPS=127.0.0.1 \
  -e DATABASE_URL=sqlite:////app/data/hgxwch.db -v "$PWD/data:/app/data" hgxwch-server
```

HTTPS는 앞에 리버스 프록시(무료)를 둔다. 프록시가 같은 VM이면 `FORWARDED_ALLOW_IPS=127.0.0.1`.
디스크가 있어 llm_calls가 남고, 재시작해도 오늘 쓴 비용을 이어받는다.

## 6. 배포 뒤

```bash
uv run python -m app.llm.calllog --days 7   # DATABASE_URL이 있는 곳에서. 작업별 호출·지연·비용, 대체 대사 비율, 거절 사유
```

본문(플레이어 말, NPC 대사)은 어디에도 남기지 않는다.

## 7. 결정 기록

- 2026-12-23 세션 보존: 서버 디스크(Render 무료에는 없다)나 메모리만 쓰는 대신, 서버가 암호화한 덩어리를 브라우저에 맡긴다. 본명과 지운 문장이 들어 있어 서버에는 남기지 않는다.
- 2026-12-23 서버를 Workers로 옮기지 않는다: 무료 CPU 10ms 제한과 파이썬 코드 재작성 때문에. 앞단만 Worker로 둔다.
- 2026-12-23 모델은 꺼진 채로 시작한다: 비교 점수가 아직 없고, 모델 없이도 끝까지 간다.
- 2026-12-23 모델 호출 수(대본 11개, 가짜 모델, 한도 끔): 플레이어 말 168줄에 모델 호출 5번, 가장 많은 판이 2번. 대본은 써 둔 대답을 쓸 때 참고한 것이라 실제 플레이어는 이보다 많이 부른다. 공개 뒤 `line.units`로 다시 본다.
