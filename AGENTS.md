# CoinCrew: instructions for every agent

Read `CLAUDE.md` in this folder first. It holds the project rules (workspace layout, import rules, commands, UI) and applies to every agent, not only Claude.

**Before any UI work**, read `libs/web/ui/COMPONENTS.md` and use what it lists. Order: an existing component, then a shadcn part we haven't installed, then something new. Never hand-build a list block, radio, tab, switch or field. The guard tests in `libs/web/screens/src/test/` fail if you do; fix the code, never the guard's lists.

When you finish, report each UI component you used as "reused", "added from shadcn", or "new, because …".
