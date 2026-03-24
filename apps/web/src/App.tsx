import { FormEvent, PointerEvent as ReactPointerEvent, useEffect, useMemo, useRef, useState } from "react";

type MockDefinition = {
  name: string;
  request: unknown;
  response: unknown;
};

type ToolDefinition = {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  outputSchema: Record<string, unknown>;
};

type ResourceDefinition = {
  uri: string;
  name: string;
  description: string;
  mimeType: string;
};

type PromptDefinition = {
  name: string;
  description: string;
  arguments: Array<{
    name: string;
    description: string;
    required: boolean;
  }>;
};

type ServerDefinition = {
  protocolVersion: string;
  transport: string;
  endpoint: string;
  owner: string;
  version: string;
  auth: string;
};

type CapabilityDefinition = {
  tools: boolean;
  resources: boolean;
  prompts: boolean;
  logging: boolean;
};

type BestPracticesDefinition = {
  instructions: string[];
  safetyNotes: string[];
  observability: string[];
  failureModes: string[];
};

type Position = {
  x: number;
  y: number;
};

type McpDefinition = {
  id: string;
  name: string;
  type: string;
  color: string;
  summary: string;
  content: string;
  tags: string[];
  inputContracts: string[];
  outputContracts: string[];
  compatibilityTags: string[];
  mocks: MockDefinition[];
  server: ServerDefinition;
  capabilities: CapabilityDefinition;
  tools: ToolDefinition[];
  resources: ResourceDefinition[];
  prompts: PromptDefinition[];
  bestPractices: BestPracticesDefinition;
  position: Position;
};

type Registry = {
  version: string;
  orchestratorId: string;
  mcps: string[];
};

type Message = {
  id: string;
  level: "info" | "warning" | "success";
  text: string;
  source: string;
  createdAt: string;
};

type PreRefinementResult = {
  prompt: string;
  recognizedMcps: McpDefinition[];
  compatibility: {
    compatible: Array<{ tag: string; owners: string[]; reason: string }>;
    missingLinks: string[];
    score: number;
  };
  interactionPlan: Array<{ step: number; mcpId: string; action: string; dependsOn: string[] }>;
  manualRefinementBundle: Array<{
    id: string;
    name: string;
    summary: string;
    outputs: string[];
    mocks: MockDefinition[];
  }>;
  recommendations: string[];
};

type EditableFields = {
  rawJson: string;
};

type DragState = {
  id: string;
  offsetX: number;
  offsetY: number;
};

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? "http://localhost:3001/api";

function getEditableFields(mcp: McpDefinition): EditableFields {
  return {
    rawJson: JSON.stringify(mcp, null, 2)
  };
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {})
    },
    ...init
  });

  if (!response.ok) {
    throw new Error(`Falha na requisicao ${path}`);
  }

  return response.json() as Promise<T>;
}

export function App() {
  const [registry, setRegistry] = useState<Registry | null>(null);
  const [mcps, setMcps] = useState<McpDefinition[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [prompt, setPrompt] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [report, setReport] = useState<PreRefinementResult | null>(null);
  const [editingMcpId, setEditingMcpId] = useState<string | null>(null);
  const [formState, setFormState] = useState<EditableFields | null>(null);
  const [messageText, setMessageText] = useState("");
  const [messageLevel, setMessageLevel] = useState<Message["level"]>("info");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [dragging, setDragging] = useState<DragState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const mcpsRef = useRef<McpDefinition[]>([]);
  const boardRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    async function bootstrap() {
      try {
        const [{ registry: nextRegistry, mcps: nextMcps }, { messages: nextMessages }] = await Promise.all([
          requestJson<{ registry: Registry; mcps: McpDefinition[] }>("/mcps"),
          requestJson<{ messages: Message[] }>("/messages")
        ]);
        setRegistry(nextRegistry);
        setMcps(nextMcps);
        setMessages(nextMessages);
      } catch (nextError) {
        setError(nextError instanceof Error ? nextError.message : "Falha ao carregar dados.");
      } finally {
        setLoading(false);
      }
    }

    void bootstrap();
  }, []);

  useEffect(() => {
    mcpsRef.current = mcps;
  }, [mcps]);

  const recognizedMcps = useMemo(() => {
    const normalizedPrompt = prompt.toLowerCase();
    return mcps.filter((mcp) => {
      const candidates = [mcp.id, mcp.name, ...mcp.tags].map((item) => item.toLowerCase());
      return candidates.some((candidate) => normalizedPrompt.includes(candidate)) || selectedIds.includes(mcp.id);
    });
  }, [mcps, prompt, selectedIds]);

  const editingMcp = useMemo(
    () => mcps.find((mcp) => mcp.id === editingMcpId) ?? null,
    [editingMcpId, mcps]
  );

  function toggleSelection(id: string) {
    setSelectedIds((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
  }

  function appendMcpMention(mcp: McpDefinition) {
    setPrompt((current) => {
      const mention = ` ${mcp.id}`;
      return current.toLowerCase().includes(mcp.id.toLowerCase()) ? current : `${current}${mention}`.trim();
    });
    setSelectedIds((current) => (current.includes(mcp.id) ? current : [...current, mcp.id]));
  }

  function openEditor(mcp: McpDefinition) {
    setEditingMcpId(mcp.id);
    setFormState(getEditableFields(mcp));
  }

  function closeEditor() {
    setEditingMcpId(null);
    setFormState(null);
  }

  async function persistPosition(mcp: McpDefinition, position: Position) {
    try {
      const updated = await requestJson<McpDefinition>(`/mcps/${mcp.id}`, {
        method: "PUT",
        body: JSON.stringify({
          summary: mcp.summary,
          content: mcp.content,
          tags: mcp.tags,
          inputContracts: mcp.inputContracts,
          outputContracts: mcp.outputContracts,
          compatibilityTags: mcp.compatibilityTags,
          mocks: mcp.mocks,
          position
        })
      });

      setMcps((current) => current.map((item) => (item.id === updated.id ? updated : item)));
    } catch (nextError) {
      setError(nextError instanceof Error ? nextError.message : "Falha ao persistir a posicao do MCP.");
    }
  }

  useEffect(() => {
    if (!dragging) {
      return;
    }

    const currentDrag = dragging;

    function handlePointerMove(event: globalThis.PointerEvent) {
      const board = boardRef.current;
      if (!board) {
        return;
      }

      const boardRect = board.getBoundingClientRect();
      const pointerX = event.clientX - boardRect.left + board.scrollLeft;
      const pointerY = event.clientY - boardRect.top + board.scrollTop;

      setMcps((current) =>
        current.map((mcp) =>
          mcp.id === currentDrag.id
            ? {
                ...mcp,
                position: {
                  x: Math.max(24, pointerX - currentDrag.offsetX),
                  y: Math.max(24, pointerY - currentDrag.offsetY)
                }
              }
            : mcp
        )
      );
    }

    function handlePointerUp() {
      const movedMcp = mcpsRef.current.find((mcp) => mcp.id === currentDrag.id);
      setDragging(null);
      if (movedMcp) {
        void persistPosition(movedMcp, movedMcp.position);
      }
    }

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp, { once: true });

    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
    };
  }, [dragging]);

  function startDrag(event: ReactPointerEvent<HTMLElement>, mcp: McpDefinition) {
    const target = event.target as HTMLElement;
    if (target.closest("button")) {
      return;
    }

    const board = boardRef.current;
    if (!board) {
      return;
    }

    const boardRect = board.getBoundingClientRect();
    const pointerX = event.clientX - boardRect.left + board.scrollLeft;
    const pointerY = event.clientY - boardRect.top + board.scrollTop;

    setDragging({
      id: mcp.id,
      offsetX: pointerX - mcp.position.x,
      offsetY: pointerY - mcp.position.y
    });
  }

  async function runPreRefinement(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setError(null);

    try {
      const nextReport = await requestJson<PreRefinementResult>("/pre-refinement", {
        method: "POST",
        body: JSON.stringify({
          prompt,
          selectedMcpIds: selectedIds
        })
      });
      setReport(nextReport);
      const nextMessages = await requestJson<{ messages: Message[] }>("/messages");
      setMessages(nextMessages.messages);
    } catch (nextError) {
      setError(nextError instanceof Error ? nextError.message : "Falha ao executar o pre-refinamento.");
    } finally {
      setSubmitting(false);
    }
  }

  async function saveMcpChanges(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editingMcp || !formState) {
      return;
    }

    setSaving(true);
    setError(null);

    try {
      const parsed = JSON.parse(formState.rawJson) as McpDefinition;
      const updated = await requestJson<McpDefinition>(`/mcps/${editingMcp.id}`, {
        method: "PUT",
        body: JSON.stringify(parsed)
      });

      setMcps((current) => current.map((mcp) => (mcp.id === updated.id ? updated : mcp)));
      const nextMessages = await requestJson<{ messages: Message[] }>("/messages");
      setMessages(nextMessages.messages);
      closeEditor();
    } catch (nextError) {
      setError(nextError instanceof Error ? nextError.message : "Falha ao salvar o MCP.");
    } finally {
      setSaving(false);
    }
  }

  async function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!messageText.trim()) {
      return;
    }

    setError(null);

    try {
      await requestJson<Message>("/messages", {
        method: "POST",
        body: JSON.stringify({
          level: messageLevel,
          text: messageText,
          source: "canvas-control"
        })
      });
      const nextMessages = await requestJson<{ messages: Message[] }>("/messages");
      setMessages(nextMessages.messages);
      setMessageText("");
      setMessageLevel("info");
    } catch (nextError) {
      setError(nextError instanceof Error ? nextError.message : "Falha ao enviar mensagem.");
    }
  }

  if (loading) {
    return <div className="screen-state">Carregando plataforma MCP...</div>;
  }

  return (
    <main className="app-shell">
      <section className="hero-panel">
        <div>
          <p className="eyebrow">Hackton MCP Canvas</p>
          <h1>Pre-refinamento com orquestracao central, mocks e canvas editavel.</h1>
        </div>
        <div className="hero-stats">
          <article>
            <strong>{mcps.length}</strong>
            <span>MCPs registrados</span>
          </article>
          <article>
            <strong>{recognizedMcps.length}</strong>
            <span>MCPs reconhecidos no prompt</span>
          </article>
          <article>
            <strong>{report?.compatibility.score ?? "--"}</strong>
            <span>Score de compatibilidade</span>
          </article>
        </div>
      </section>

      {error ? <div className="error-banner">{error}</div> : null}

      <section className="workspace">
        <aside className="control-panel">
          <div className="panel-card">
            <div className="card-header">
              <h2>Prompt de Pre-refinamento</h2>
              <span>{registry ? `Registry ${registry.version}` : "Sem registry"}</span>
            </div>

            <form className="prompt-form" onSubmit={runPreRefinement}>
              <textarea
                value={prompt}
                onChange={(event) => setPrompt(event.target.value)}
                placeholder="Descreva o fluxo e cite os MCPs, por exemplo: usar orchestrator, squad-core, squad-data, gmud e pull-request para uma jornada de liberacao."
                rows={8}
              />

              <div className="mcp-chip-row">
                {mcps.map((mcp) => (
                  <button
                    className={selectedIds.includes(mcp.id) ? "mcp-chip active" : "mcp-chip"}
                    key={mcp.id}
                    onClick={() => toggleSelection(mcp.id)}
                    type="button"
                  >
                    {mcp.name}
                  </button>
                ))}
              </div>

              <div className="recognized-block">
                <span>Reconhecidos no texto</span>
                <div className="recognized-list">
                  {recognizedMcps.length > 0 ? (
                    recognizedMcps.map((mcp) => (
                      <span className="recognized-tag" key={mcp.id}>
                        {mcp.id}
                      </span>
                    ))
                  ) : (
                    <span className="recognized-empty">Digite o nome de um MCP para reconhecimento automatico.</span>
                  )}
                </div>
              </div>

              <button className="primary-button" disabled={submitting || prompt.trim().length === 0} type="submit">
                {submitting ? "Executando..." : "Executar pre-refinamento"}
              </button>
            </form>
          </div>

          <div className="panel-card">
            <div className="card-header">
              <h2>Controle de Mensagens</h2>
              <span>Simulacao do barramento</span>
            </div>

            <form className="message-form" onSubmit={sendMessage}>
              <select value={messageLevel} onChange={(event) => setMessageLevel(event.target.value as Message["level"])}>
                <option value="info">Info</option>
                <option value="warning">Warning</option>
                <option value="success">Success</option>
              </select>
              <input
                value={messageText}
                onChange={(event) => setMessageText(event.target.value)}
                placeholder="Ex: GMUD aguardando aprovacao de seguranca."
              />
              <button className="secondary-button" type="submit">
                Enviar mensagem
              </button>
            </form>

            <div className="message-list">
              {messages.map((message) => (
                <article className={`message-item ${message.level}`} key={message.id}>
                  <header>
                    <strong>{message.source}</strong>
                    <span>{new Date(message.createdAt).toLocaleTimeString("pt-BR")}</span>
                  </header>
                  <p>{message.text}</p>
                </article>
              ))}
            </div>
          </div>

          <div className="panel-card">
            <div className="card-header">
              <h2>Saida do Orquestrador</h2>
              <span>Bundle para refinamento manual</span>
            </div>

            {report ? (
              <div className="report-body">
                <div className="score-pill">Compatibilidade {report.compatibility.score}/100</div>

                <div className="report-section">
                  <h3>Conexoes validas</h3>
                  {report.compatibility.compatible.length > 0 ? (
                    report.compatibility.compatible.map((item) => (
                      <div className="report-item" key={`${item.tag}-${item.reason}`}>
                        <strong>{item.tag}</strong>
                        <p>{item.reason}</p>
                      </div>
                    ))
                  ) : (
                    <p className="muted">Nenhuma conexao compartilhada encontrada.</p>
                  )}
                </div>

                <div className="report-section">
                  <h3>Lacunas</h3>
                  {report.compatibility.missingLinks.length > 0 ? (
                    report.compatibility.missingLinks.map((item) => (
                      <p className="warning-text" key={item}>
                        {item}
                      </p>
                    ))
                  ) : (
                    <p className="success-text">Sem lacunas criticas para os MCPs selecionados.</p>
                  )}
                </div>

                <div className="report-section">
                  <h3>Plano de interacao</h3>
                  {report.interactionPlan.map((step) => (
                    <div className="report-item" key={`${step.mcpId}-${step.step}`}>
                      <strong>
                        {step.step}. {step.mcpId}
                      </strong>
                      <p>{step.action}</p>
                    </div>
                  ))}
                </div>

                <div className="report-section">
                  <h3>Recomendacoes</h3>
                  {report.recommendations.map((item) => (
                    <p key={item}>{item}</p>
                  ))}
                </div>
              </div>
            ) : (
              <p className="muted">Execute o pre-refinamento para gerar a consolidacao do orquestrador.</p>
            )}
          </div>
        </aside>

        <section className="canvas-board" ref={boardRef}>
          <div className="canvas-surface">
            {mcps.map((mcp) => (
              <article
                className="mcp-node"
                key={mcp.id}
                style={{
                  left: `${mcp.position.x}px`,
                  top: `${mcp.position.y}px`,
                  borderColor: mcp.color,
                  cursor: dragging?.id === mcp.id ? "grabbing" : "grab"
                }}
              >
                <div className="node-topline" style={{ background: mcp.color }} />
                <div className="node-drag-handle" onPointerDown={(event) => startDrag(event, mcp)}>
                  <span>arrastar</span>
                  <div className="drag-dots" aria-hidden="true">
                    <i />
                    <i />
                    <i />
                  </div>
                </div>
                <header>
                  <div>
                    <span className="node-type">{mcp.type}</span>
                    <h3>{mcp.name}</h3>
                  </div>
                  <button className="ghost-button" onClick={() => openEditor(mcp)} type="button">
                    Editar
                  </button>
                </header>

                <p className="node-summary">{mcp.summary}</p>
                <p className="node-content">{mcp.content}</p>

                <div className="manifest-strip">
                  <span>{mcp.server.transport}</span>
                  <span>{mcp.server.endpoint}</span>
                  <span>v{mcp.server.version}</span>
                </div>

                <div className="node-meta">
                  <section>
                    <span>Capacidades MCP</span>
                    <div className="mini-tags">
                      {mcp.capabilities.tools ? <small>tools</small> : null}
                      {mcp.capabilities.resources ? <small>resources</small> : null}
                      {mcp.capabilities.prompts ? <small>prompts</small> : null}
                      {mcp.capabilities.logging ? <small>logging</small> : null}
                    </div>
                  </section>
                </div>

                <div className="node-meta">
                  <section>
                    <span>Entradas</span>
                    <div className="mini-tags">
                      {mcp.inputContracts.map((item) => (
                        <small key={item}>{item}</small>
                      ))}
                    </div>
                  </section>

                  <section>
                    <span>Saidas</span>
                    <div className="mini-tags">
                      {mcp.outputContracts.map((item) => (
                        <small key={item}>{item}</small>
                      ))}
                    </div>
                  </section>
                </div>

                <div className="node-meta">
                  <section>
                    <span>Manifesto</span>
                    <div className="mini-tags">
                      <small>{mcp.tools.length} tools</small>
                      <small>{mcp.resources.length} resources</small>
                      <small>{mcp.prompts.length} prompts</small>
                    </div>
                  </section>
                </div>

                <div className="practice-block">
                  <strong>Boas praticas</strong>
                  <p>{mcp.bestPractices.instructions[0]}</p>
                  <p>{mcp.bestPractices.safetyNotes[0]}</p>
                </div>

                <div className="mock-block">
                  <strong>Mocks padrao</strong>
                  {mcp.mocks.map((mock) => (
                    <div className="mock-item" key={mock.name}>
                      <span>{mock.name}</span>
                      <button className="inline-button" onClick={() => appendMcpMention(mcp)} type="button">
                        usar no prompt
                      </button>
                    </div>
                  ))}
                </div>
              </article>
            ))}
          </div>
        </section>
      </section>

      {editingMcp && formState ? (
        <div className="modal-backdrop">
          <div className="modal-card">
            <div className="card-header">
              <h2>Editar {editingMcp.name}</h2>
              <button className="ghost-button" onClick={closeEditor} type="button">
                Fechar
              </button>
            </div>

            <form className="editor-form" onSubmit={saveMcpChanges}>
              <div className="editor-readonly-grid">
                <article>
                  <span>Endpoint MCP</span>
                  <strong>{editingMcp.server.endpoint}</strong>
                </article>
                <article>
                  <span>Transport</span>
                  <strong>{editingMcp.server.transport}</strong>
                </article>
                <article>
                  <span>Tools</span>
                  <strong>{editingMcp.tools.length}</strong>
                </article>
                <article>
                  <span>Resources</span>
                  <strong>{editingMcp.resources.length}</strong>
                </article>
              </div>

              <label>
                JSON completo do MCP
                <textarea
                  className="json-editor"
                  rows={24}
                  value={formState.rawJson}
                  onChange={(event) => setFormState((current) => (current ? { ...current, rawJson: event.target.value } : current))}
                />
              </label>

              <div className="editor-actions">
                <button className="secondary-button" onClick={closeEditor} type="button">
                  Cancelar
                </button>
                <button className="primary-button" disabled={saving} type="submit">
                  {saving ? "Salvando..." : "Salvar MCP"}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </main>
  );
}
