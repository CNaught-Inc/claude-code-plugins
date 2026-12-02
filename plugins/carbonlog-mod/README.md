# carbonlog-mod (prototype)

Carbonlog's live tracking rebuilt as a Claude Code **mod** (function hooks running inside Claude Code), to try out against the current carbonlog plugin before deciding how to fold it in.

This is step 1 of the migration: collect and show. It does not sync, report, back-fill, or touch carbonlog's SQLite database.

## What it does

- **Collects from the engine, not from transcripts.** A `turn.step` hook sees every model request (the main loop and each subagent) with the usage the API reported, and runs it through carbonlog's own calculator (`lib/carbonlog-calculator.ts`, a verbatim copy). No transcript parsing, no Node/npx, no process per turn.
- **Shows where each surface can draw:**
  - **Terminal:** appended to the status line, after whatever your own `statusLine` command prints. Your `settings.json` isn't touched.
  - **Desktop app, VS Code, mobile:** these don't draw the status line, so the same text goes in a row above the prompt.

  ```
  Climate Impact: CO₂ 12.4g · 41.3Wh this session | CO₂ 0.42kg · 1.40kWh all-time
  ```
- **Keeps totals in the mod's own store** (`$.store`, across sessions): `session:<id>` per session (a resumed session continues its count) and `allTime`. "All-time" means since this mod started counting on this machine. It doesn't include history from carbonlog's database.

## Trying it

Requires a Claude Code build with mods.

Terminal:

```bash
claude --plugin-dir /path/to/claude-code-plugins/plugins/carbonlog-mod
```

Desktop app (or any session you can't pass a flag to): add the folder to the `env` block of `~/.claude/settings.json`, then start a new session:

```json
{
  "env": {
    "CLAUDE_CODE_PLUGIN_DIRS": "/path/to/claude-code-plugins/plugins/carbonlog-mod"
  }
}
```

It can run alongside the installed carbonlog plugin. With both on, the terminal shows carbonlog's line followed by this one, and the session numbers can be checked against the `sessions` row carbonlog's Stop hook writes for the same session ID.

## Developing

```bash
claude plugin validate plugins/carbonlog-mod
claude plugin test plugins/carbonlog-mod
```

- `lib/carbonlog-calculator.ts` must stay identical to `plugins/carbonlog/src/carbonlog-calculator.ts` (a mod can't import files outside its own folder). `plugins/carbonlog/src/mod-calculator-copy.test.ts` fails when they drift: re-copy after editing the calculator.
- `lib/session-parser.ts` is a types-only stand-in for the two types the calculator imports.
- The mod API is early access and changes between Claude Code releases. The declarations for your build appear in `.claude-plugin/types/` once Claude Code has loaded the mod (git-ignored).
