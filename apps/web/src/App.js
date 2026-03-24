import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useMemo, useRef, useState } from "react";
const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? "http://localhost:3001/api";
function getEditableFields(mcp) {
    return {
        rawJson: JSON.stringify(mcp, null, 2)
    };
}
async function requestJson(path, init) {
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
    return response.json();
}
export function App() {
    const [registry, setRegistry] = useState(null);
    const [mcps, setMcps] = useState([]);
    const [messages, setMessages] = useState([]);
    const [prompt, setPrompt] = useState("");
    const [selectedIds, setSelectedIds] = useState([]);
    const [report, setReport] = useState(null);
    const [editingMcpId, setEditingMcpId] = useState(null);
    const [formState, setFormState] = useState(null);
    const [messageText, setMessageText] = useState("");
    const [messageLevel, setMessageLevel] = useState("info");
    const [loading, setLoading] = useState(true);
    const [submitting, setSubmitting] = useState(false);
    const [saving, setSaving] = useState(false);
    const [dragging, setDragging] = useState(null);
    const [error, setError] = useState(null);
    const mcpsRef = useRef([]);
    const boardRef = useRef(null);
    useEffect(() => {
        async function bootstrap() {
            try {
                const [{ registry: nextRegistry, mcps: nextMcps }, { messages: nextMessages }] = await Promise.all([
                    requestJson("/mcps"),
                    requestJson("/messages")
                ]);
                setRegistry(nextRegistry);
                setMcps(nextMcps);
                setMessages(nextMessages);
            }
            catch (nextError) {
                setError(nextError instanceof Error ? nextError.message : "Falha ao carregar dados.");
            }
            finally {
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
    const editingMcp = useMemo(() => mcps.find((mcp) => mcp.id === editingMcpId) ?? null, [editingMcpId, mcps]);
    function toggleSelection(id) {
        setSelectedIds((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
    }
    function appendMcpMention(mcp) {
        setPrompt((current) => {
            const mention = ` ${mcp.id}`;
            return current.toLowerCase().includes(mcp.id.toLowerCase()) ? current : `${current}${mention}`.trim();
        });
        setSelectedIds((current) => (current.includes(mcp.id) ? current : [...current, mcp.id]));
    }
    function openEditor(mcp) {
        setEditingMcpId(mcp.id);
        setFormState(getEditableFields(mcp));
    }
    function closeEditor() {
        setEditingMcpId(null);
        setFormState(null);
    }
    async function persistPosition(mcp, position) {
        try {
            const updated = await requestJson(`/mcps/${mcp.id}`, {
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
        }
        catch (nextError) {
            setError(nextError instanceof Error ? nextError.message : "Falha ao persistir a posicao do MCP.");
        }
    }
    useEffect(() => {
        if (!dragging) {
            return;
        }
        const currentDrag = dragging;
        function handlePointerMove(event) {
            const board = boardRef.current;
            if (!board) {
                return;
            }
            const boardRect = board.getBoundingClientRect();
            const pointerX = event.clientX - boardRect.left + board.scrollLeft;
            const pointerY = event.clientY - boardRect.top + board.scrollTop;
            setMcps((current) => current.map((mcp) => mcp.id === currentDrag.id
                ? {
                    ...mcp,
                    position: {
                        x: Math.max(24, pointerX - currentDrag.offsetX),
                        y: Math.max(24, pointerY - currentDrag.offsetY)
                    }
                }
                : mcp));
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
    function startDrag(event, mcp) {
        const target = event.target;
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
    async function runPreRefinement(event) {
        event.preventDefault();
        setSubmitting(true);
        setError(null);
        try {
            const nextReport = await requestJson("/pre-refinement", {
                method: "POST",
                body: JSON.stringify({
                    prompt,
                    selectedMcpIds: selectedIds
                })
            });
            setReport(nextReport);
            const nextMessages = await requestJson("/messages");
            setMessages(nextMessages.messages);
        }
        catch (nextError) {
            setError(nextError instanceof Error ? nextError.message : "Falha ao executar o pre-refinamento.");
        }
        finally {
            setSubmitting(false);
        }
    }
    async function saveMcpChanges(event) {
        event.preventDefault();
        if (!editingMcp || !formState) {
            return;
        }
        setSaving(true);
        setError(null);
        try {
            const parsed = JSON.parse(formState.rawJson);
            const updated = await requestJson(`/mcps/${editingMcp.id}`, {
                method: "PUT",
                body: JSON.stringify(parsed)
            });
            setMcps((current) => current.map((mcp) => (mcp.id === updated.id ? updated : mcp)));
            const nextMessages = await requestJson("/messages");
            setMessages(nextMessages.messages);
            closeEditor();
        }
        catch (nextError) {
            setError(nextError instanceof Error ? nextError.message : "Falha ao salvar o MCP.");
        }
        finally {
            setSaving(false);
        }
    }
    async function sendMessage(event) {
        event.preventDefault();
        if (!messageText.trim()) {
            return;
        }
        setError(null);
        try {
            await requestJson("/messages", {
                method: "POST",
                body: JSON.stringify({
                    level: messageLevel,
                    text: messageText,
                    source: "canvas-control"
                })
            });
            const nextMessages = await requestJson("/messages");
            setMessages(nextMessages.messages);
            setMessageText("");
            setMessageLevel("info");
        }
        catch (nextError) {
            setError(nextError instanceof Error ? nextError.message : "Falha ao enviar mensagem.");
        }
    }
    if (loading) {
        return _jsx("div", { className: "screen-state", children: "Carregando plataforma MCP..." });
    }
    return (_jsxs("main", { className: "app-shell", children: [_jsxs("section", { className: "hero-panel", children: [_jsxs("div", { children: [_jsx("p", { className: "eyebrow", children: "Hackton MCP Canvas" }), _jsx("h1", { children: "Pre-refinamento com orquestracao central, mocks e canvas editavel." })] }), _jsxs("div", { className: "hero-stats", children: [_jsxs("article", { children: [_jsx("strong", { children: mcps.length }), _jsx("span", { children: "MCPs registrados" })] }), _jsxs("article", { children: [_jsx("strong", { children: recognizedMcps.length }), _jsx("span", { children: "MCPs reconhecidos no prompt" })] }), _jsxs("article", { children: [_jsx("strong", { children: report?.compatibility.score ?? "--" }), _jsx("span", { children: "Score de compatibilidade" })] })] })] }), error ? _jsx("div", { className: "error-banner", children: error }) : null, _jsxs("section", { className: "workspace", children: [_jsxs("aside", { className: "control-panel", children: [_jsxs("div", { className: "panel-card", children: [_jsxs("div", { className: "card-header", children: [_jsx("h2", { children: "Prompt de Pre-refinamento" }), _jsx("span", { children: registry ? `Registry ${registry.version}` : "Sem registry" })] }), _jsxs("form", { className: "prompt-form", onSubmit: runPreRefinement, children: [_jsx("textarea", { value: prompt, onChange: (event) => setPrompt(event.target.value), placeholder: "Descreva o fluxo e cite os MCPs, por exemplo: usar orchestrator, squad-core, squad-data, gmud e pull-request para uma jornada de liberacao.", rows: 8 }), _jsx("div", { className: "mcp-chip-row", children: mcps.map((mcp) => (_jsx("button", { className: selectedIds.includes(mcp.id) ? "mcp-chip active" : "mcp-chip", onClick: () => toggleSelection(mcp.id), type: "button", children: mcp.name }, mcp.id))) }), _jsxs("div", { className: "recognized-block", children: [_jsx("span", { children: "Reconhecidos no texto" }), _jsx("div", { className: "recognized-list", children: recognizedMcps.length > 0 ? (recognizedMcps.map((mcp) => (_jsx("span", { className: "recognized-tag", children: mcp.id }, mcp.id)))) : (_jsx("span", { className: "recognized-empty", children: "Digite o nome de um MCP para reconhecimento automatico." })) })] }), _jsx("button", { className: "primary-button", disabled: submitting || prompt.trim().length === 0, type: "submit", children: submitting ? "Executando..." : "Executar pre-refinamento" })] })] }), _jsxs("div", { className: "panel-card", children: [_jsxs("div", { className: "card-header", children: [_jsx("h2", { children: "Controle de Mensagens" }), _jsx("span", { children: "Simulacao do barramento" })] }), _jsxs("form", { className: "message-form", onSubmit: sendMessage, children: [_jsxs("select", { value: messageLevel, onChange: (event) => setMessageLevel(event.target.value), children: [_jsx("option", { value: "info", children: "Info" }), _jsx("option", { value: "warning", children: "Warning" }), _jsx("option", { value: "success", children: "Success" })] }), _jsx("input", { value: messageText, onChange: (event) => setMessageText(event.target.value), placeholder: "Ex: GMUD aguardando aprovacao de seguranca." }), _jsx("button", { className: "secondary-button", type: "submit", children: "Enviar mensagem" })] }), _jsx("div", { className: "message-list", children: messages.map((message) => (_jsxs("article", { className: `message-item ${message.level}`, children: [_jsxs("header", { children: [_jsx("strong", { children: message.source }), _jsx("span", { children: new Date(message.createdAt).toLocaleTimeString("pt-BR") })] }), _jsx("p", { children: message.text })] }, message.id))) })] }), _jsxs("div", { className: "panel-card", children: [_jsxs("div", { className: "card-header", children: [_jsx("h2", { children: "Saida do Orquestrador" }), _jsx("span", { children: "Bundle para refinamento manual" })] }), report ? (_jsxs("div", { className: "report-body", children: [_jsxs("div", { className: "score-pill", children: ["Compatibilidade ", report.compatibility.score, "/100"] }), _jsxs("div", { className: "report-section", children: [_jsx("h3", { children: "Conexoes validas" }), report.compatibility.compatible.length > 0 ? (report.compatibility.compatible.map((item) => (_jsxs("div", { className: "report-item", children: [_jsx("strong", { children: item.tag }), _jsx("p", { children: item.reason })] }, `${item.tag}-${item.reason}`)))) : (_jsx("p", { className: "muted", children: "Nenhuma conexao compartilhada encontrada." }))] }), _jsxs("div", { className: "report-section", children: [_jsx("h3", { children: "Lacunas" }), report.compatibility.missingLinks.length > 0 ? (report.compatibility.missingLinks.map((item) => (_jsx("p", { className: "warning-text", children: item }, item)))) : (_jsx("p", { className: "success-text", children: "Sem lacunas criticas para os MCPs selecionados." }))] }), _jsxs("div", { className: "report-section", children: [_jsx("h3", { children: "Plano de interacao" }), report.interactionPlan.map((step) => (_jsxs("div", { className: "report-item", children: [_jsxs("strong", { children: [step.step, ". ", step.mcpId] }), _jsx("p", { children: step.action })] }, `${step.mcpId}-${step.step}`)))] }), _jsxs("div", { className: "report-section", children: [_jsx("h3", { children: "Recomendacoes" }), report.recommendations.map((item) => (_jsx("p", { children: item }, item)))] })] })) : (_jsx("p", { className: "muted", children: "Execute o pre-refinamento para gerar a consolidacao do orquestrador." }))] })] }), _jsx("section", { className: "canvas-board", ref: boardRef, children: _jsx("div", { className: "canvas-surface", children: mcps.map((mcp) => (_jsxs("article", { className: "mcp-node", style: {
                                    left: `${mcp.position.x}px`,
                                    top: `${mcp.position.y}px`,
                                    borderColor: mcp.color,
                                    cursor: dragging?.id === mcp.id ? "grabbing" : "grab"
                                }, children: [_jsx("div", { className: "node-topline", style: { background: mcp.color } }), _jsxs("div", { className: "node-drag-handle", onPointerDown: (event) => startDrag(event, mcp), children: [_jsx("span", { children: "arrastar" }), _jsxs("div", { className: "drag-dots", "aria-hidden": "true", children: [_jsx("i", {}), _jsx("i", {}), _jsx("i", {})] })] }), _jsxs("header", { children: [_jsxs("div", { children: [_jsx("span", { className: "node-type", children: mcp.type }), _jsx("h3", { children: mcp.name })] }), _jsx("button", { className: "ghost-button", onClick: () => openEditor(mcp), type: "button", children: "Editar" })] }), _jsx("p", { className: "node-summary", children: mcp.summary }), _jsx("p", { className: "node-content", children: mcp.content }), _jsxs("div", { className: "manifest-strip", children: [_jsx("span", { children: mcp.server.transport }), _jsx("span", { children: mcp.server.endpoint }), _jsxs("span", { children: ["v", mcp.server.version] })] }), _jsx("div", { className: "node-meta", children: _jsxs("section", { children: [_jsx("span", { children: "Capacidades MCP" }), _jsxs("div", { className: "mini-tags", children: [mcp.capabilities.tools ? _jsx("small", { children: "tools" }) : null, mcp.capabilities.resources ? _jsx("small", { children: "resources" }) : null, mcp.capabilities.prompts ? _jsx("small", { children: "prompts" }) : null, mcp.capabilities.logging ? _jsx("small", { children: "logging" }) : null] })] }) }), _jsxs("div", { className: "node-meta", children: [_jsxs("section", { children: [_jsx("span", { children: "Entradas" }), _jsx("div", { className: "mini-tags", children: mcp.inputContracts.map((item) => (_jsx("small", { children: item }, item))) })] }), _jsxs("section", { children: [_jsx("span", { children: "Saidas" }), _jsx("div", { className: "mini-tags", children: mcp.outputContracts.map((item) => (_jsx("small", { children: item }, item))) })] })] }), _jsx("div", { className: "node-meta", children: _jsxs("section", { children: [_jsx("span", { children: "Manifesto" }), _jsxs("div", { className: "mini-tags", children: [_jsxs("small", { children: [mcp.tools.length, " tools"] }), _jsxs("small", { children: [mcp.resources.length, " resources"] }), _jsxs("small", { children: [mcp.prompts.length, " prompts"] })] })] }) }), _jsxs("div", { className: "practice-block", children: [_jsx("strong", { children: "Boas praticas" }), _jsx("p", { children: mcp.bestPractices.instructions[0] }), _jsx("p", { children: mcp.bestPractices.safetyNotes[0] })] }), _jsxs("div", { className: "mock-block", children: [_jsx("strong", { children: "Mocks padrao" }), mcp.mocks.map((mock) => (_jsxs("div", { className: "mock-item", children: [_jsx("span", { children: mock.name }), _jsx("button", { className: "inline-button", onClick: () => appendMcpMention(mcp), type: "button", children: "usar no prompt" })] }, mock.name)))] })] }, mcp.id))) }) })] }), editingMcp && formState ? (_jsx("div", { className: "modal-backdrop", children: _jsxs("div", { className: "modal-card", children: [_jsxs("div", { className: "card-header", children: [_jsxs("h2", { children: ["Editar ", editingMcp.name] }), _jsx("button", { className: "ghost-button", onClick: closeEditor, type: "button", children: "Fechar" })] }), _jsxs("form", { className: "editor-form", onSubmit: saveMcpChanges, children: [_jsxs("div", { className: "editor-readonly-grid", children: [_jsxs("article", { children: [_jsx("span", { children: "Endpoint MCP" }), _jsx("strong", { children: editingMcp.server.endpoint })] }), _jsxs("article", { children: [_jsx("span", { children: "Transport" }), _jsx("strong", { children: editingMcp.server.transport })] }), _jsxs("article", { children: [_jsx("span", { children: "Tools" }), _jsx("strong", { children: editingMcp.tools.length })] }), _jsxs("article", { children: [_jsx("span", { children: "Resources" }), _jsx("strong", { children: editingMcp.resources.length })] })] }), _jsxs("label", { children: ["JSON completo do MCP", _jsx("textarea", { className: "json-editor", rows: 24, value: formState.rawJson, onChange: (event) => setFormState((current) => (current ? { ...current, rawJson: event.target.value } : current)) })] }), _jsxs("div", { className: "editor-actions", children: [_jsx("button", { className: "secondary-button", onClick: closeEditor, type: "button", children: "Cancelar" }), _jsx("button", { className: "primary-button", disabled: saving, type: "submit", children: saving ? "Salvando..." : "Salvar MCP" })] })] })] }) })) : null] }));
}
