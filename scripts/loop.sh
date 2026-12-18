#!/usr/bin/env bash
set -uo pipefail
ROLE="${1:?usage: loop.sh server|client [max_iterations]}"
MAX="${2:-1}"
WT="$HOME/projects/hgxwch-$ROLE"
LOG="$HOME/projects/loop-$ROLE.log"
cd "$WT" || exit 1
for i in $(seq 1 "$MAX"); do
  echo "=== iteration $i $(date) ===" | tee -a "$LOG"
  git merge master --no-edit >>"$LOG" 2>&1 || { echo "merge master failed"; exit 1; }
  OUT=$(claude -p "$(cat .claude/commands/next.md)" \
    --allowedTools "Read,Edit,Write,Bash(git:*),Bash(uv:*),Bash(npm:*),Bash(npx:*)" 2>&1)
  echo "$OUT" >>"$LOG"
  echo "$OUT" | tail -5
  echo "$OUT" | grep -q "STATUS: DONE" && continue
  echo "stopped: $(echo "$OUT" | grep 'STATUS:' | tail -1)"
  break
done
