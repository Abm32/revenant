// Revenant MCP server (stdio).
// Contract: see .kiro/specs/revenant-core/design.md (`src/mcp/server.ts`) and
// Requirements 9.1, 9.2, 9.3 in .kiro/specs/revenant-core/requirements.md.
//
// Exposes two tools to Kiro agents over stdio:
//   - `revenant_verdict({ name, range })` -> verdict + reasons (Req 9.1)
//   - `revenant_scan({ path })`           -> graveyard as data  (Req 9.2)
//
// The SDK API used here (`McpServer`, `registerTool`, `StdioServerTransport`)
// was verified against the installed @modelcontextprotocol/sdk@1.32.2: tool
// input schemas are a Zod *raw shape* and the callback receives the parsed
// args (see node_modules/@modelcontextprotocol/sdk/dist/esm/server/mcp.d.ts).
// Tool failures are reported as MCP error results, never by throwing, so the
// server survives a bad call (Requirement 9.3). The actual work lives in
// ./handlers so it can be tested without a transport.

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

import {
  runScanTool,
  runVerdictTool,
  type ToolResult,
} from "./handlers";

/** Package metadata reported in the MCP `initialize` response. */
export const SERVER_INFO = { name: "revenant", version: "0.1.0" } as const;

/** Turn a handler `ToolResult` into the SDK's CallToolResult shape. A failed
 *  result carries `isError: true` so the caller sees a recoverable error
 *  rather than the server crashing (Requirement 9.3). */
function toCallToolResult(result: ToolResult) {
  const base = {
    content: [{ type: "text" as const, text: result.text }],
    ...(result.data !== undefined ? { structuredContent: { result: result.data } } : {}),
  };
  return result.isError ? { ...base, isError: true as const } : base;
}

/** Build and configure the MCP server with both Revenant tools registered.
 *  Exported so a test can construct the server without connecting a
 *  transport. */
export function createServer(): McpServer {
  const server = new McpServer(SERVER_INFO);

  server.registerTool(
    "revenant_verdict",
    {
      description:
        "Return the Revenant verdict (alive, dormant, dying, or dead) and the " +
        "reasons for a single npm package name and version range.",
      inputSchema: {
        name: z.string().describe("npm package name, e.g. \"request\""),
        range: z
          .string()
          .describe("semver range, e.g. \"^2.88.0\". Empty means any version."),
      },
    },
    async (args) => toCallToolResult(await runVerdictTool(args)),
  );

  server.registerTool(
    "revenant_scan",
    {
      description:
        "Scan a local package.json file and return its dependency graveyard " +
        "(a verdict per dependency) as structured data.",
      inputSchema: {
        path: z
          .string()
          .describe("Filesystem path to a package.json file to scan."),
      },
    },
    async (args) => toCallToolResult(await runScanTool(args)),
  );

  return server;
}

/** Connect the server to stdio and run until the transport closes. */
export async function main(): Promise<void> {
  const server = createServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
  // The stdio transport keeps the process alive; log to stderr only so stdout
  // stays a clean JSON-RPC channel.
  process.stderr.write("revenant MCP server listening on stdio\n");
}
