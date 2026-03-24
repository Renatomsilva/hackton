import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createMcpExpressApp } from "@modelcontextprotocol/sdk/server/express.js";
import * as z from "zod/v4";
import { loadMcpDefinition } from "./config.js";
import { McpDefinition, ToolDefinition } from "./schemas.js";

function descriptorToSchema(descriptor: unknown): z.ZodTypeAny {
  if (typeof descriptor === "string") {
    if (descriptor === "string") return z.string();
    if (descriptor === "number") return z.number();
    if (descriptor === "boolean") return z.boolean();
    if (descriptor === "object") return z.object({}).passthrough();
    if (descriptor === "array") return z.array(z.unknown());
    if (descriptor === "string[]") return z.array(z.string());
  }

  if (Array.isArray(descriptor)) {
    return z.array(z.unknown());
  }

  if (descriptor && typeof descriptor === "object") {
    const shape: Record<string, z.ZodTypeAny> = {};
    for (const [key, value] of Object.entries(descriptor)) {
      shape[key] = descriptorToSchema(value);
    }
    return z.object(shape).passthrough();
  }

  return z.unknown();
}

function buildToolInputSchema(tool: ToolDefinition) {
  return Object.fromEntries(Object.entries(tool.inputSchema).map(([key, value]) => [key, descriptorToSchema(value).optional()]));
}

function buildMockPayload(manifest: McpDefinition, toolName?: string, receivedArgs?: Record<string, unknown>) {
  const matchingMock =
    manifest.mocks.find((mock) => mock.name === toolName) ??
    manifest.mocks.find((mock) => mock.name.toLowerCase().includes((toolName ?? "").toLowerCase())) ??
    manifest.mocks[0] ??
    null;

  return {
    mcpId: manifest.id,
    mcpName: manifest.name,
    toolName: toolName ?? "describe_mcp",
    summary: manifest.summary,
    outputs: manifest.outputContracts,
    mock: matchingMock,
    receivedArgs: receivedArgs ?? {},
    generatedAt: new Date().toISOString()
  };
}

export async function buildManifestServer(mcpId: string) {
  const manifest = await loadMcpDefinition(mcpId);
  const server = new McpServer(
    {
      name: manifest.id,
      version: manifest.server.version
    },
    {
      capabilities: manifest.capabilities.logging ? { logging: {} } : {}
    }
  );

  server.registerTool("describe_mcp", { description: `Descreve ${manifest.name}.`, inputSchema: {} }, async () => ({
    content: [
      {
        type: "text",
        text: JSON.stringify(
          {
            id: manifest.id,
            name: manifest.name,
            summary: manifest.summary,
            capabilities: manifest.capabilities,
            tools: manifest.tools.map((tool) => tool.name),
            resources: manifest.resources.map((resource) => resource.uri),
            prompts: manifest.prompts.map((prompt) => prompt.name),
            compatibilityTags: manifest.compatibilityTags
          },
          null,
          2
        )
      }
    ],
    structuredContent: {
      id: manifest.id,
      name: manifest.name,
      summary: manifest.summary,
      capabilities: manifest.capabilities,
      tools: manifest.tools.map((tool) => tool.name),
      resources: manifest.resources.map((resource) => resource.uri),
      prompts: manifest.prompts.map((prompt) => prompt.name),
      compatibilityTags: manifest.compatibilityTags
    }
  }));

  server.registerTool(
    "run_mock",
    {
      description: `Executa um mock do ${manifest.name}.`,
      inputSchema: {
        mockName: z.string().optional()
      }
    },
    async ({ mockName }) => {
      const payload = buildMockPayload(manifest, mockName);
      return {
        content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
        structuredContent: payload
      };
    }
  );

  for (const tool of manifest.tools) {
    server.registerTool(
      tool.name,
      {
        description: tool.description,
        inputSchema: buildToolInputSchema(tool)
      },
      async (args) => {
        const payload = {
          ...buildMockPayload(manifest, tool.name, args),
          declaredOutputSchema: tool.outputSchema
        };

        return {
          content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
          structuredContent: payload
        };
      }
    );
  }

  for (const resource of manifest.resources) {
    server.registerResource(
      resource.name,
      resource.uri,
      {
        title: resource.name,
        description: resource.description,
        mimeType: resource.mimeType
      },
      async () => ({
        contents: [
          {
            uri: resource.uri,
            mimeType: resource.mimeType,
            text: JSON.stringify(
              {
                resource,
                manifest: {
                  id: manifest.id,
                  name: manifest.name,
                  summary: manifest.summary
                },
                bestPractices: manifest.bestPractices
              },
              null,
              2
            )
          }
        ]
      })
    );
  }

  for (const prompt of manifest.prompts) {
    const argsSchema = Object.fromEntries(prompt.arguments.map((argument) => [argument.name, z.string().optional()]));
    server.registerPrompt(prompt.name, { description: prompt.description, argsSchema }, async (args) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: [
              `Prompt MCP: ${prompt.name}`,
              `Descricao: ${prompt.description}`,
              `MCP: ${manifest.name}`,
              `Argumentos: ${JSON.stringify(args, null, 2)}`,
              `Boas praticas: ${manifest.bestPractices.instructions.join(" | ")}`
            ].join("\n")
          }
        }
      ]
    }));
  }

  return { manifest, server };
}

export function createManifestHttpApp(mcpId: string) {
  const app = createMcpExpressApp({ host: "0.0.0.0" });

  app.get("/health", (_req, res) => {
    res.json({ status: "ok", mcpId });
  });

  app.post("/mcp", async (req, res) => {
    const { server } = await buildManifestServer(mcpId);

    try {
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined
      });
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
      res.on("close", () => {
        void transport.close();
        void server.close();
      });
    } catch (error) {
      console.error(`Error handling MCP request for ${mcpId}:`, error);
      if (!res.headersSent) {
        res.status(500).json({
          jsonrpc: "2.0",
          error: {
            code: -32603,
            message: "Internal server error"
          },
          id: null
        });
      }
    }
  });

  app.get("/mcp", (_req, res) => {
    res.status(405).json({
      jsonrpc: "2.0",
      error: {
        code: -32000,
        message: "Method not allowed."
      },
      id: null
    });
  });

  app.delete("/mcp", (_req, res) => {
    res.status(405).json({
      jsonrpc: "2.0",
      error: {
        code: -32000,
        message: "Method not allowed."
      },
      id: null
    });
  });

  return app;
}

export function startManifestService(mcpId: string, defaultPort: number) {
  const port = Number(process.env.PORT ?? defaultPort);
  const app = createManifestHttpApp(mcpId);
  app.listen(port, () => {
    console.log(`${mcpId} MCP server listening on ${port}`);
  });
}
