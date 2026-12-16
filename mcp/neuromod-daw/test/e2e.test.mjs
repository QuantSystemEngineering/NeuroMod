import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, statSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const server = path.resolve(here, "..", "dist", "index.js");
const outName = "mcp_e2e_test.mid";
const outPath = path.resolve(here, "..", "..", "..", "exports", outName);

async function connect() {
  const transport = new StdioClientTransport({ command: process.execPath, args: [server] });
  const client = new Client({ name: "e2e", version: "3.0.0" });
  await client.connect(transport);
  return client;
}

test("exposes strictly 2 Code Mode tools (search + execute) and resources", async () => {
  const client = await connect();
  try {
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name).sort();
    assert.deepEqual(names, ["execute", "search"]);
    const { resources } = await client.listResources();
    assert.ok(resources.some((r) => r.uri === "neuromod://status"));
  } finally {
    await client.close();
  }
});

test("search discovers live v3 and headless SDK methods on demand", async () => {
  const client = await connect();
  try {
    const res = await client.callTool({ name: "search", arguments: { query: "midi" } });
    assert.ok(!res.isError);
    const text = res.content[0].text;
    assert.ok(text.includes("daw.v3.writeMidiClip"), text);
    assert.ok(text.includes("daw.headless.exportMidi"), text);
  } finally {
    await client.close();
  }
});

test("execute batches generate + exportMidi + status in 1 single tool call", async () => {
  if (existsSync(outPath)) rmSync(outPath);
  const client = await connect();
  try {
    const res = await client.callTool({
      name: "execute",
      arguments: {
        code: `
          await daw.headless.generate({ genre: 'neurofunk', bpm: 174 });
          await daw.headless.exportMidi({ outputPath: '${outName}', bars: 2 });
          const st = await daw.headless.status();
          return { bpm: st.bpm, ok: true };
        `,
      },
    });
    assert.ok(!res.isError, JSON.stringify(res));
    assert.ok(existsSync(outPath) && statSync(outPath).size > 50, "MIDI file missing or empty");
  } finally {
    await client.close();
    if (existsSync(outPath)) rmSync(outPath);
  }
});

test("execute enforces sandbox isolation and workspace path guard", async () => {
  const client = await connect();
  try {
    const escapeRes = await client.callTool({
      name: "execute",
      arguments: { code: "return typeof process !== 'undefined' ? process.env : 'blocked';" },
    });
    assert.ok(!escapeRes.isError);
    assert.ok(escapeRes.content[0].text.includes('"blocked"'));

    const pathRes = await client.callTool({
      name: "execute",
      arguments: { code: "return await daw.headless.exportMidi({ outputPath: 'C:/Windows/evil.mid' });" },
    });
    assert.equal(pathRes.isError, true);
  } finally {
    await client.close();
  }
});
