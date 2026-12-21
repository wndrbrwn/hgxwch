Read only the docs needed for this task line, not all of docs/.
Read CLAUDE.md and docs/tasks.md. Find the next unfinished line for your role (A: client, B: server and evals).
1. Show a short plan (5 lines max), then implement it.
2. Run all checks for your area (tests, lint, type check) and fix failures.
3. Commit in small steps with English commit messages.
4. docs/ and content/ may be edited by the agent (mark possible AI tells with ai_tell or in ~/projects/AI_TELLS.md). shared/ is additive only; never modify .github/. Never git push. Changes to core settings (truth, endings, 02:22, Sangwoo) are proposals only: stop and ask me.
5. If a design decision is needed, stop and ask me.
6. When done, report in a table: changes, test results, remaining issues. Then stop.
Always respond to me in Korean.
7. The very last line of your final message must be exactly one of:
   STATUS: DONE (line finished, all checks pass)
   STATUS: NEED_HUMAN: <reason> (design decision or forbidden path needed)
   STATUS: NO_MORE_TASKS
