Run the pre-merge checks for the current branch and report the result as a table:
1. Tests (client: npm test, server: uv run pytest)
2. Lint and type check (client: npx tsc --noEmit, server: uv run ruff check . and ruff format --check)
3. Changed files vs master: list any changes under shared/ or .github/ (should be none unless I approved). Changes under docs/ and content/ are allowed; just list them, and flag edits to core settings (truth, endings) as needing approval
4. Author emails of new commits: all must be noreply addresses
5. Newly added dependencies, with the reason
End with one line: "OK to merge" or "Not OK: <reason>". Do not merge anything.
Always respond to me in Korean.
