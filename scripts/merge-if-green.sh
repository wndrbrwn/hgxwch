#!/usr/bin/env bash
set -euo pipefail
BR="${1:?usage: merge-if-green.sh agent/server|agent/client}"
ROOT="$HOME/projects"
case "$BR" in
  agent/server) WT="$ROOT/hgxwch-server" ;;
  agent/client) WT="$ROOT/hgxwch-client" ;;
  *) echo "unknown branch"; exit 1 ;;
esac
cd "$ROOT/hgxwch"
[ "$(git branch --show-current)" = "master" ] || { echo "not on master"; exit 1; }
[ -z "$(git status --porcelain)" ] || { echo "master has uncommitted changes"; exit 1; }
[ -z "$(git -C "$WT" status --porcelain)" ] || { echo "worktree has uncommitted changes"; exit 1; }
bad=$(git diff --name-only "master...$BR" | grep -E '^(docs|content|shared|\.github)/' || true)
[ -z "$bad" ] || { echo "forbidden paths changed:"; echo "$bad"; exit 1; }
badmail=$(git log "master..$BR" --format='%ae' | grep -v noreply || true)
[ -z "$badmail" ] || { echo "non-noreply author email found"; exit 1; }
if [ "$BR" = agent/server ]; then
  (cd "$WT/server" && uv run pytest -q && uv run ruff check . && uv run ruff format --check .)
else
  (cd "$WT/client" && npx vitest run && npx tsc --noEmit)
fi
git merge --no-edit "$BR"
echo "merged $BR"
