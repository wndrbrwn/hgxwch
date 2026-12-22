# 서버 배포 순서

architecture 9장의 실행 순서. 비용 0원이 기준이고, 유료 전환·Provider 선택은 사람이 정한다.

## 1. 배포 전 점검 (로컬)

```bash
cd server && uv run ruff check . && uv run pytest -q
bash server/scripts/docker_smoke.sh   # 저장소 루트에서. 이미지 빌드 → healthz, 가입·대화방, 메시지 SSE, 오류 모양, 429, 413
```

LLM 없이 돈다 (닿지 않는 주소 → 대체 대사). 비용이 들지 않는다.

## 2. 환경변수

| 이름 | 기본 | 설명 |
|---|---|---|
| `LLM_PROVIDER` | ollama | 배포는 `openai_compatible` |
| `LLM_BASE_URL`, `LLM_MODEL`, `LLM_API_KEY` | | 대시보드에서 직접 입력. 저장소에 넣지 않는다 |
| `LLM_PRICE_IN_PER_1K`, `LLM_PRICE_OUT_PER_1K` | 0 | 0이면 비용을 세지 않아 하루 상한이 작동하지 않는다 |
| `LLM_DAILY_COST_LIMIT_USD` | 0 | UTC 날짜마다 다시 센다. 가격이 있으면 반드시 양수 |
| `LLM_SESSION_CALL_LIMIT` | 300 | 세션당 LLM 호출 수 |
| `CORS_ORIGINS` | | itch.io 출처 (쉼표 구분) |
| `RATE_REQUESTS_PER_MIN` / `RATE_SESSIONS_PER_HOUR` / `RATE_MESSAGES_PER_MIN` | 600 / 30 / 40 | IP별 제한. 0이면 끔 |
| `SESSION_MAX` / `SESSION_IDLE_HOURS` / `SESSION_PRESSURE_IDLE_MIN` | 500 / 24 / 30 | 메모리 세션 상한. 차면 30분 넘게 쉰 세션만 버리고, 없으면 새 세션을 429 `server_full`로 거절 |
| `MAX_BODY_BYTES` | 16384 | 요청 본문 상한 |
| `REPLY_BUDGET_SEC` | 30 | NPC 대답 하나의 시간 상한. 넘으면 남은 재시도 대신 대체 대사. 0이면 끔 |
| `DATABASE_URL` | | `sqlite:///...`이면 llm_calls·npc_replies 기록. 디스크가 없는 Render 무료에서는 비워 둔다 |
| `FORWARDED_ALLOW_IPS` | `*` (이미지) | 믿을 프록시 주소. 아래 4번 참고 |

서버는 시작할 때 위험한 조합(키 없음, 가격이 있는데 상한 0, CORS 비어 있음)을 `설정 확인:` 경고로 로그에 남긴다.

## 3. Render (무료)

- `render.yaml` Blueprint로 만든다. `autoDeploy: false`라 배포는 손으로 누른다.
- 15분 무접속이면 잠든다. 깨어나는 데 수십 초. 세션은 메모리에만 있어 잠들면 사라진다.
- 디스크가 없으므로 llm_calls 기록은 재시작 때 사라진다. 하루 비용 상한도 재시작하면 0부터 센다.

## 4. 프록시 주소 확인 (배포 직후 한 번)

이미지는 `FORWARDED_ALLOW_IPS="*"`로 `X-Forwarded-For` 맨 앞 주소를 접속 주소로 쓴다.
정상 사용자가 막히지는 않지만, 헤더를 꾸미면 IP별 제한을 피할 수 있다.
배포 로그의 접속 주소와 프록시 대역을 확인한 뒤 그 대역(CIDR)으로 좁힌다.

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

## 7. 사람이 정할 것: 세션 보존

세션(진행 상황)은 서버 메모리에만 있다. Render 무료는 15분 무접속이면 잠들어서, 플레이어가 그만큼 쉬면 진행이 사라진다.
세션에는 본명과 지운 문장(개인정보)이 들어 있으므로 저장 방식은 개인정보 결정이다. 에이전트는 구현하지 않았다.

| 안 | 방법 | 장점 | 문제 |
|---|---|---|---|
| A. 그대로 | 메모리만 | 개인정보가 디스크에 남지 않음 | 잠들면 진행 소실 |
| B. 서버 디스크 | `DATABASE_URL` SQLite에 세션 스냅숏, 만료 때 삭제 | 클라이언트 변경 없음 | Render 무료는 디스크가 없어 효과 없음. 본명이 서버 디스크에 남음 |
| C. 클라이언트 보관 | 서버가 세션을 암호화한 덩어리를 주고, 클라이언트가 브라우저에 두었다가 `404 session_not_found` 때 되돌려 보냄 | Render 무료에서도 동작, 서버에 남지 않음 | `shared/`에 엔드포인트 추가, 클라이언트(A) 작업, 서버 키 관리 |
