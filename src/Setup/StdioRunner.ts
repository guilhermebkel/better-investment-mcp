import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import type { Env } from "@/Protocols/EnvProtocol.ts";
import { McpRuntimeSurface } from "@/Surfaces/McpRuntimeSurface.ts";

export class StdioRunner {
  static async run(env: Env): Promise<void> {
    const runtime = await McpRuntimeSurface.open(env);
    const mcpServer = runtime.buildMcpServer();
    const ended = StdioRunner.waitForEnd(mcpServer);
    await mcpServer.connect(new StdioServerTransport());
    await ended;
    await mcpServer.close();
    await runtime.close();
  }

  private static waitForEnd(mcpServer: McpServer): Promise<void> {
    // Why: the client ends the session by closing stdin, or the owner stops the process; both release what the runtime holds (the browser) before exit.
    return new Promise((resolve) => {
      const finish = (): void => {
        resolve();
      };
      mcpServer.server.onclose = finish;
      // Why: the MCP transport does not listen for the end of stdin, so the client closing it is read here.
      process.stdin.once("end", finish);
      process.once("SIGINT", finish);
      process.once("SIGTERM", finish);
    });
  }
}
