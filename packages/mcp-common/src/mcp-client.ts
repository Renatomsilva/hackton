import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

export async function inspectMcpServer(endpoint: string) {
  const transport = new StreamableHTTPClientTransport(new URL(endpoint));
  const client = new Client({
    name: "hackton-orchestrator-client",
    version: "1.0.0"
  });

  try {
    await client.connect(transport);
    const [tools, resources, prompts] = await Promise.all([
      client.listTools(),
      client.listResources(),
      client.listPrompts()
    ]);

    return {
      serverVersion: client.getServerVersion(),
      tools: tools.tools,
      resources: resources.resources,
      prompts: prompts.prompts
    };
  } finally {
    await client.close();
  }
}

export async function callMcpTool(endpoint: string, name: string, args: Record<string, unknown> = {}) {
  const transport = new StreamableHTTPClientTransport(new URL(endpoint));
  const client = new Client({
    name: "hackton-orchestrator-client",
    version: "1.0.0"
  });

  try {
    await client.connect(transport);
    return await client.callTool({
      name,
      arguments: args
    });
  } finally {
    await client.close();
  }
}
