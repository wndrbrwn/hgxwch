#!/usr/bin/env bash
# 로컬 플레이용 모델 변형 만들기. Ollama는 물리 코어 수만큼만 스레드를 쓰는데, CPU만 있는 PC에서는
# 논리 코어까지 쓰면 프롬프트 읽기가 40~50% 빨라진다 (Ryzen 5 2600, WSL 6코어: 18 → 27 토큰/초).
# 원본 모델 파일을 같이 쓰므로 디스크를 거의 더 쓰지 않는다. 화면을 그릴 코어 하나는 남긴다.
#
#   bash server/scripts/ollama_threads.sh            # qwen2.5:3b → hgxwch-npc
#   그다음 .env에 LLM_MODEL=hgxwch-npc
set -euo pipefail
FROM="${1:-qwen2.5:3b}"
NAME="${2:-hgxwch-npc}"
N="${THREADS:-$(($(nproc) > 2 ? $(nproc) - 1 : 1))}"
FILE="$(mktemp)"
trap 'rm -f "$FILE"' EXIT
printf 'FROM %s\nPARAMETER num_thread %s\n' "$FROM" "$N" >"$FILE"
ollama create "$NAME" -f "$FILE"
echo "$NAME 준비됨 (스레드 $N개). .env에 LLM_MODEL=$NAME 을 적으면 쓴다."
