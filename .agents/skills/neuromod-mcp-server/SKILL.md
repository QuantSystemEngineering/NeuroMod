---
name: neuromod-mcp-server
description: Use the neuromod-daw MCP server to generate, configure, transport-control and export music from the NeuroMod headless DAW engine; also how to extend, rebuild and test the server.
---

# NeuroMod DAW MCP Server

Source: `mcp/neuromod-daw/` (TypeScript, stdio). It spawns `dsgnrg-cli.exe --rpc-stdio` and maps MCP tools to the engine's JSON-RPC methods. Registered globally in `~/.gemini/config/mcp_config.json` as `neuromod-daw`.

## Tools
| Tool | Engine method | Notes |
|---|---|---|
| `engine_status` | `engine.status` | tempo, transport, genre, params |
| `get_parameter` / `set_parameter` | `engine.getParameter` / `setParameter` | e.g. `tempo`, `complexity`, `swing`, `rootKey` |
| `set_transport` | `engine.setTransport` | `action` play/pause/stop, `bpm`, `seekSample` |
| `set_genre` | `engine.setGenre` | neurofunk, liquid, jungle, jumpup, halftime |
| `generate_composition` | `engine.generate` | genre, bpm, complexity, rootKey (0=C..11=B) |
| `load_project`, `load_break_sample` | `engine.loadProjectFile`, `engine.loadBreakFile` | inputs must be inside the workspace |
| `export_midi`, `export_wav`, `export_stems` | `engine.export*` | relative paths go to `exports/`; outside paths are rejected |

Resources: `neuromod://status`, `neuromod://docs/knowledgebase`.

## Typical agent flow
1. `set_genre` / `generate_composition` (genre, bpm, rootKey).
2. `export_midi` for a quick check, then `export_wav` or `export_stems`.

## Develop / test
```powershell
cd mcp/neuromod-daw
npm install
npm test        # builds, then runs the stdio end-to-end tests against dsgnrg-cli.exe
```
After editing `src/`, run `npm run build` and restart the MCP server from Antigravity (Additional Options > MCP Servers).

## Requirements
- `build/Debug/dsgnrg-cli.exe` must exist (`cmake --build build --target dsgnrg-cli --config Debug`). Override with `NEUROMOD_CLI_PATH`.
- Env: `NEUROMOD_ROOT`, `NEUROMOD_EXPORT_DIR` (default `<root>/exports`).

## Adding a tool
1. Add the method in `Source/Headless/HeadlessDaemon.cpp` if the engine lacks it.
2. Register it with `server.tool(...)` in `mcp/neuromod-daw/src/index.ts` using a zod schema.
3. Extend `test/e2e.test.mjs`.

## Not covered yet (Phase B)
Live control of a running `NeuroMod.exe` (audio clips, recording, VST3 loading) needs an opt-in loopback endpoint in the GUI app.
