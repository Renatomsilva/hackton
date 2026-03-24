import { promises as fs } from "node:fs";
import path from "node:path";
import { McpDefinition, McpDefinitionSchema, PartialMcpDefinitionSchema, Registry, RegistrySchema } from "./schemas.js";

export function getConfigDir() {
  return process.env.MCP_CONFIG_DIR ?? path.resolve(process.cwd(), "config");
}

export function getRegistryPath() {
  return path.join(getConfigDir(), "mcp-registry.json");
}

export function getMcpPath(id: string) {
  return path.join(getConfigDir(), "mcps", `${id}.json`);
}

export async function loadRegistry(): Promise<Registry> {
  const raw = await fs.readFile(getRegistryPath(), "utf-8");
  return RegistrySchema.parse(JSON.parse(raw));
}

export async function loadMcpDefinition(id: string): Promise<McpDefinition> {
  const raw = await fs.readFile(getMcpPath(id), "utf-8");
  return McpDefinitionSchema.parse(JSON.parse(raw));
}

export async function loadAllMcps(): Promise<McpDefinition[]> {
  const registry = await loadRegistry();
  return Promise.all(registry.mcps.map((id) => loadMcpDefinition(id)));
}

export async function saveMcpDefinition(id: string, payload: unknown): Promise<McpDefinition> {
  const current = await loadMcpDefinition(id);
  const parsed = PartialMcpDefinitionSchema.parse(payload);
  const merged = McpDefinitionSchema.parse({ ...current, ...parsed });
  await fs.writeFile(getMcpPath(id), `${JSON.stringify(merged, null, 2)}\n`, "utf-8");
  return merged;
}
