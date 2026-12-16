# NeuroMod DAW MCP Server

Lets Antigravity agents drive the NeuroMod headless engine through the Model Context Protocol.

- **Code**: [mcp/neuromod-daw/](../../mcp/neuromod-daw/) — `src/index.ts` (tools/resources), `src/daemonClient.ts` (JSON-RPC over `dsgnrg-cli.exe --rpc-stdio`), `test/e2e.test.mjs`.
- **Global registration**: `~/.gemini/config/mcp_config.json` → `neuromod-daw` (stdio, `node mcp/neuromod-daw/dist/index.js`).
- **Skill**: `.agents/skills/neuromod-mcp-server/SKILL.md`.

```mermaid
flowchart LR
    Agent["Antigravity agent"] -->|"MCP stdio"| MCP["neuromod-daw MCP server"]
    MCP -->|"JSON-RPC 2.0 (stdin/stdout)"| CLI["dsgnrg-cli.exe --rpc-stdio"]
    CLI --> Engine["NeuroMod headless engine"]
```

## Tools
`engine_status`, `get_parameter`, `set_parameter`, `set_transport`, `set_genre`, `generate_composition`, `load_project`, `load_break_sample`, `export_midi`, `export_wav`, `export_stems`.

## Safety
- Outputs are confined to `exports/` (override `NEUROMOD_EXPORT_DIR`); inputs must be inside the workspace.
- Engine logs never reach MCP stdout; each call has a 120 s timeout.

## Build and test
```powershell
cd mcp/neuromod-daw
npm install
npm test
```
`scripts/run-harness.ps1` runs the same test as an extra step.

## Roadmap
Phase B: opt-in loopback endpoint in `NeuroMod.exe` for live control (audio clips, recording, VST3 hosting).
