#!/usr/bin/env bash
# 배포 전 이미지 점검: 이미지를 빌드해 띄우고, 외부에서 부르는 것처럼 몇 가지를 확인한다.
# LLM은 닿지 않는 주소로 두므로 비용이 들지 않는다 (NPC는 대체 대사).
#   bash server/scripts/docker_smoke.sh        (저장소 루트에서)
# 확인: healthz, 세션 생성·가입·접속, 대화방 메시지 SSE(대체 대사), ErrorBody 모양, 프록시 주소별 429, 413
set -euo pipefail
cd "$(dirname "$0")/../.."

IMAGE=hgxwch-server:smoke
NAME=hgxwch-smoke-$$
PORT=${SMOKE_PORT:-18124}
URL=http://127.0.0.1:$PORT
ERR=$(mktemp)

docker build -q -f server/Dockerfile -t "$IMAGE" . >/dev/null
docker run -d --rm --name "$NAME" -p "$PORT:8000" \
  -e LLM_PROVIDER=ollama -e LLM_BASE_URL=http://127.0.0.1:9/v1 -e LLM_MODEL=none -e LLM_TIMEOUT_SEC=2 \
  -e RATE_SESSIONS_PER_HOUR=3 "$IMAGE" >/dev/null
trap 'docker rm -f "$NAME" >/dev/null 2>&1 || true; rm -f "$ERR"' EXIT

for _ in $(seq 40); do curl -sf "$URL/healthz" >/dev/null && break; sleep 0.5; done

fail() { echo "실패: $*"; docker logs "$NAME" 2>&1 | tail -20; exit 1; }
ok() { echo "통과: $*"; }

[ "$(curl -sf "$URL/healthz")" = '{"status":"ok"}' ] || fail healthz
ok healthz

# 세션 → 가입 → 대화방
XFF="X-Forwarded-For: 198.51.100.7"
J='Content-Type: application/json'
body=$(curl -sf -H "$XFF" -H "$J" -d '{}' "$URL/api/sessions") || fail "세션 생성"
sid=$(printf '%s' "$body" | python3 -c 'import json,sys;print(json.load(sys.stdin)["session_id"])')
tok=$(printf '%s' "$body" | python3 -c 'import json,sys;print(json.load(sys.stdin)["token"])')
T="X-Session-Token: $tok"
B="$URL/api/sessions/$sid"
curl -sf -H "$XFF" -H "$J" -H "$T" -d '{"type":"signup","real_name":"김철수","handle":"철수"}' "$B/actions" >/dev/null || fail 가입
for s in main_menu club chat_room; do
  curl -sf -H "$XFF" -H "$J" -H "$T" -d "{\"type\":\"move\",\"screen\":\"$s\"}" "$B/actions" >/dev/null || fail "이동 $s"
done
ok "세션·가입·대화방"

sse=$(curl -sf -N --max-time 60 -H "$XFF" -H "$J" -H "$T" \
  -d '{"channel":"room","text":"안녕하세요","client_msg_id":"smoke1"}' "$B/messages") || fail "메시지 SSE"
printf '%s' "$sse" | grep -q '"done":true' || fail "메시지 SSE에 끝난 NPC 대사 없음"
ok "메시지 SSE (LLM 없이 대체 대사로 끝남)"

code=$(curl -s -o "$ERR" -w '%{http_code}' -H "$XFF" -H "$T" "$URL/api/sessions/nope/state")
[ "$code" = 404 ] && grep -q '"code":"session_not_found"' "$ERR" || fail "ErrorBody 404"
ok "ErrorBody 모양"

# 같은 주소에서 세션 3개째까지 허용(위에서 1개), 4개째 429. 다른 주소는 따로 센다
for _ in 1 2; do curl -sf -o /dev/null -H "$XFF" -H "$J" -d '{}' "$URL/api/sessions" || fail "세션 허용 범위"; done
code=$(curl -s -o /dev/null -w '%{http_code}' -H "$XFF" -H "$J" -d '{}' "$URL/api/sessions")
[ "$code" = 429 ] || fail "429 기대, $code"
code=$(curl -s -o /dev/null -w '%{http_code}' -H "X-Forwarded-For: 198.51.100.8" -H "$J" -d '{}' "$URL/api/sessions")
[ "$code" = 201 ] || fail "다른 주소 201 기대, $code"
# 127.0.0.1을 꾸며 보내도 로컬 예외를 받지 못한다
for _ in 1 2 3; do curl -s -o /dev/null -H "X-Forwarded-For: 127.0.0.1" -H "$J" -d '{}' "$URL/api/sessions"; done
code=$(curl -s -o /dev/null -w '%{http_code}' -H "X-Forwarded-For: 127.0.0.1" -H "$J" -d '{}' "$URL/api/sessions")
[ "$code" = 429 ] || fail "꾸민 127.0.0.1에 429 기대, $code"
ok "IP별 세션 생성 제한 (꾸민 루프백 포함)"

code=$(python3 -c 'print("{\"pad\":\"" + "x"*20000 + "\"}")' |
  curl -s -o /dev/null -w '%{http_code}' -H "X-Forwarded-For: 198.51.100.9" -H "$J" --data-binary @- "$URL/api/sessions")
[ "$code" = 413 ] || fail "413 기대, $code"
ok "본문 상한"

rm -f "$ERR"
echo "이미지 점검 끝"
