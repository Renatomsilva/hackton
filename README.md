# hackton

Plataforma de pre-refinamento com arquitetura MCP real:

- um servidor MCP `Streamable HTTP` por dominio:
  `squad-core`, `squad-risk`, `squad-data`, `gmud`, `pull-request`
- um orquestrador separado com API REST para a web e endpoint MCP proprio
- manifestos MCP configurados por JSON em `config/mcps`
- registro dos servidores em `config/mcp-registry.json`
- frontend React em canvas para visualizar e editar o JSON completo de cada MCP
- stack completa via `docker compose`

Servicos expostos:

- web: `http://localhost:3000`
- orquestrador REST: `http://localhost:3001/api`
- orquestrador MCP: `http://localhost:3001/mcp`
- squad-core MCP: `http://localhost:3011/mcp`
- squad-risk MCP: `http://localhost:3012/mcp`
- squad-data MCP: `http://localhost:3013/mcp`
- gmud MCP: `http://localhost:3014/mcp`
- pull-request MCP: `http://localhost:3015/mcp`
