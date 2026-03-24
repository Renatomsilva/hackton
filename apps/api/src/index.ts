import cors from "cors";
import express from "express";
import {
  PartialMcpDefinitionSchema,
  callMcpTool,
  createManifestHttpApp,
  inspectMcpServer,
  loadAllMcps,
  loadMcpDefinition,
  loadRegistry,
  saveMcpDefinition,
  type McpDefinition
} from "@hackton/mcp-common";
import { z } from "zod";

type Message = {
  id: string;
  level: "info" | "warning" | "success";
  text: string;
  source: string;
  createdAt: string;
};

const app = express();
const port = Number(process.env.PORT ?? 3001);

const messageStore: Message[] = [
  {
    id: "msg-1",
    level: "info",
    text: "Orquestrador MCP inicializado e pronto para coordenar os servidores remotos.",
    source: "orchestrator",
    createdAt: new Date().toISOString()
  }
];

app.use(cors({ origin: process.env.CORS_ORIGIN ?? "*" }));
app.use(express.json({ limit: "2mb" }));

const preRefinementSchema = z.object({
  prompt: z.string().min(1),
  selectedMcpIds: z.array(z.string()).optional()
});

const messageSchema = z.object({
  level: z.enum(["info", "warning", "success"]),
  text: z.string().min(1),
  source: z.string().min(1)
});

function findMentionedMcps(prompt: string, mcps: McpDefinition[]) {
  const normalizedPrompt = prompt.toLowerCase();
  return mcps.filter((mcp) => {
    const candidates = [mcp.id, mcp.name, ...mcp.tags].map((item) => item.toLowerCase());
    return candidates.some((candidate) => normalizedPrompt.includes(candidate));
  });
}

function buildCompatibility(selectedMcps: McpDefinition[]) {
  const sharedTags = new Map<string, string[]>();
  const missingLinks: string[] = [];

  for (const mcp of selectedMcps) {
    for (const tag of mcp.compatibilityTags) {
      const owners = sharedTags.get(tag) ?? [];
      owners.push(mcp.name);
      sharedTags.set(tag, owners);
    }
  }

  const compatible = Array.from(sharedTags.entries())
    .filter(([, owners]) => owners.length > 1)
    .map(([tag, owners]) => ({
      tag,
      owners,
      reason: `Tag compartilhada "${tag}" encontrada em ${owners.join(", ")}.`
    }));

  for (const mcp of selectedMcps) {
    const hasMatch = mcp.compatibilityTags.some((tag) => (sharedTags.get(tag) ?? []).length > 1);
    if (!hasMatch) {
      missingLinks.push(`${mcp.name} nao conversa diretamente com os demais MCPs selecionados.`);
    }
  }

  return {
    compatible,
    missingLinks,
    score: selectedMcps.length === 0 ? 0 : Math.max(0, Math.min(100, compatible.length * 20 - missingLinks.length * 10 + 50))
  };
}

app.get("/api/health", (_req, res) => {
  res.json({ status: "ok", role: "orchestrator" });
});

app.get("/api/mcps", async (_req, res, next) => {
  try {
    const [registry, mcps] = await Promise.all([loadRegistry(), loadAllMcps()]);
    const inspected = await Promise.all(
      registry.services.map(async (service) => {
        try {
          const remote = await inspectMcpServer(service.endpoint);
          return {
            id: service.id,
            endpoint: service.endpoint,
            remote
          };
        } catch (error) {
          return {
            id: service.id,
            endpoint: service.endpoint,
            remote: null,
            error: error instanceof Error ? error.message : "Falha ao inspecionar MCP remoto."
          };
        }
      })
    );

    res.json({ registry, mcps, inspected });
  } catch (error) {
    next(error);
  }
});

app.put("/api/mcps/:id", async (req, res, next) => {
  try {
    const payload = PartialMcpDefinitionSchema.parse(req.body);
    const updated = await saveMcpDefinition(req.params.id, payload);
    messageStore.unshift({
      id: `msg-${Date.now()}`,
      level: "success",
      text: `${updated.name} atualizado no manifesto MCP.`,
      source: updated.id,
      createdAt: new Date().toISOString()
    });
    res.json(updated);
  } catch (error) {
    next(error);
  }
});

app.get("/api/messages", (_req, res) => {
  res.json({ messages: messageStore.slice(0, 20) });
});

app.post("/api/messages", (req, res, next) => {
  try {
    const payload = messageSchema.parse(req.body);
    const message: Message = {
      id: `msg-${Date.now()}`,
      createdAt: new Date().toISOString(),
      ...payload
    };
    messageStore.unshift(message);
    res.status(201).json(message);
  } catch (error) {
    next(error);
  }
});

app.post("/api/pre-refinement", async (req, res, next) => {
  try {
    const payload = preRefinementSchema.parse(req.body);
    const [registry, mcps] = await Promise.all([loadRegistry(), loadAllMcps()]);
    const explicitlySelected = payload.selectedMcpIds?.length
      ? mcps.filter((mcp) => payload.selectedMcpIds?.includes(mcp.id))
      : [];
    const mentioned = findMentionedMcps(payload.prompt, mcps);
    const selectedMap = new Map<string, McpDefinition>();

    for (const item of [...explicitlySelected, ...mentioned]) {
      selectedMap.set(item.id, item);
    }

    const selectedMcps = Array.from(selectedMap.values());
    const compatibility = buildCompatibility(selectedMcps);

    const remoteResults = await Promise.all(
      selectedMcps.map(async (mcp) => {
        const service = registry.services.find((entry) => entry.id === mcp.id);
        if (!service) {
          return {
            id: mcp.id,
            endpoint: null,
            describe: null,
            error: "MCP nao registrado no registry."
          };
        }

        try {
          const [remote, describe] = await Promise.all([
            inspectMcpServer(service.endpoint),
            callMcpTool(service.endpoint, "describe_mcp")
          ]);

          return {
            id: mcp.id,
            endpoint: service.endpoint,
            remote,
            describe
          };
        } catch (error) {
          return {
            id: mcp.id,
            endpoint: service.endpoint,
            remote: null,
            describe: null,
            error: error instanceof Error ? error.message : "Falha ao consultar MCP remoto."
          };
        }
      })
    );

    const interactionPlan = remoteResults.map((item, index) => ({
      step: index + 1,
      mcpId: item.id,
      action: `Consultar ${item.id} via MCP padrao em ${item.endpoint ?? "endpoint ausente"}.`,
      dependsOn: index === 0 ? [] : [remoteResults[index - 1].id]
    }));

    const manualRefinementBundle = selectedMcps.map((mcp) => {
      const remote = remoteResults.find((item) => item.id === mcp.id);
      return {
        id: mcp.id,
        name: mcp.name,
        summary: mcp.summary,
        outputs: mcp.outputContracts,
        remoteTools: remote?.remote?.tools.map((tool) => tool.name) ?? [],
        remoteResources: remote?.remote?.resources.map((resource) => resource.uri) ?? [],
        remotePrompts: remote?.remote?.prompts.map((prompt) => prompt.name) ?? [],
        mocks: mcp.mocks
      };
    });

    messageStore.unshift({
      id: `msg-${Date.now()}`,
      level: compatibility.missingLinks.length > 0 ? "warning" : "success",
      text: `Pre-refinamento executado via orquestrador MCP com ${selectedMcps.length} servidor(es).`,
      source: "orchestrator",
      createdAt: new Date().toISOString()
    });

    res.json({
      prompt: payload.prompt,
      recognizedMcps: selectedMcps,
      compatibility,
      interactionPlan,
      remoteResults,
      manualRefinementBundle,
      recommendations: [
        compatibility.missingLinks.length > 0
          ? "Existem lacunas de compatibilidade entre MCPs. Revise contratos antes do refinamento manual."
          : "Os MCPs selecionados apresentam sinais consistentes de compatibilidade.",
        "Use o bundle remoto consolidado para o refinamento manual."
      ]
    });
  } catch (error) {
    next(error);
  }
});

app.use(createManifestHttpApp("orchestrator"));

app.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (error instanceof z.ZodError) {
    return res.status(400).json({ message: "Payload invalido.", issues: error.flatten() });
  }

  console.error(error);
  return res.status(500).json({ message: "Erro interno no orquestrador." });
});

app.listen(port, () => {
  console.log(`Orchestrator listening on ${port}`);
});
