import { z } from "zod";

export const MockDefinitionSchema = z.object({
  name: z.string().min(1),
  request: z.unknown(),
  response: z.unknown()
});

export const ToolDefinitionSchema = z.object({
  name: z.string().min(1),
  description: z.string().min(1),
  inputSchema: z.record(z.string(), z.unknown()),
  outputSchema: z.record(z.string(), z.unknown())
});

export const ResourceDefinitionSchema = z.object({
  uri: z.string().min(1),
  name: z.string().min(1),
  description: z.string().min(1),
  mimeType: z.string().min(1)
});

export const PromptArgumentSchema = z.object({
  name: z.string().min(1),
  description: z.string().min(1),
  required: z.boolean()
});

export const PromptDefinitionSchema = z.object({
  name: z.string().min(1),
  description: z.string().min(1),
  arguments: z.array(PromptArgumentSchema)
});

export const BestPracticesSchema = z.object({
  instructions: z.array(z.string().min(1)).min(1),
  safetyNotes: z.array(z.string().min(1)).min(1),
  observability: z.array(z.string().min(1)).min(1),
  failureModes: z.array(z.string().min(1)).min(1)
});

export const ServerDefinitionSchema = z.object({
  protocolVersion: z.string().min(1),
  transport: z.string().min(1),
  endpoint: z.string().min(1),
  owner: z.string().min(1),
  version: z.string().min(1),
  auth: z.string().min(1)
});

export const CapabilityDefinitionSchema = z.object({
  tools: z.boolean(),
  resources: z.boolean(),
  prompts: z.boolean(),
  logging: z.boolean()
});

export const PositionSchema = z.object({
  x: z.number(),
  y: z.number()
});

export const McpDefinitionSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  type: z.string().min(1),
  color: z.string().min(1),
  summary: z.string().min(1),
  content: z.string().min(1),
  tags: z.array(z.string().min(1)).min(1),
  inputContracts: z.array(z.string().min(1)).min(1),
  outputContracts: z.array(z.string().min(1)).min(1),
  compatibilityTags: z.array(z.string().min(1)).min(1),
  mocks: z.array(MockDefinitionSchema),
  server: ServerDefinitionSchema,
  capabilities: CapabilityDefinitionSchema,
  tools: z.array(ToolDefinitionSchema),
  resources: z.array(ResourceDefinitionSchema),
  prompts: z.array(PromptDefinitionSchema),
  bestPractices: BestPracticesSchema,
  position: PositionSchema
});

export const PartialMcpDefinitionSchema = McpDefinitionSchema.partial().refine((value) => Object.keys(value).length > 0, {
  message: "Payload vazio."
});

export const RegistryServiceSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  endpoint: z.string().url(),
  port: z.number().int().positive()
});

export const RegistrySchema = z.object({
  version: z.string().min(1),
  orchestratorId: z.string().min(1),
  mcps: z.array(z.string().min(1)).min(1),
  services: z.array(RegistryServiceSchema).min(1)
});

export type MockDefinition = z.infer<typeof MockDefinitionSchema>;
export type ToolDefinition = z.infer<typeof ToolDefinitionSchema>;
export type ResourceDefinition = z.infer<typeof ResourceDefinitionSchema>;
export type PromptDefinition = z.infer<typeof PromptDefinitionSchema>;
export type BestPracticesDefinition = z.infer<typeof BestPracticesSchema>;
export type ServerDefinition = z.infer<typeof ServerDefinitionSchema>;
export type CapabilityDefinition = z.infer<typeof CapabilityDefinitionSchema>;
export type Position = z.infer<typeof PositionSchema>;
export type McpDefinition = z.infer<typeof McpDefinitionSchema>;
export type Registry = z.infer<typeof RegistrySchema>;
