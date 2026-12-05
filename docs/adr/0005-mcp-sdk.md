# ADR 0005 — The official MCP SDK for the AI assistant server

**Status:** Accepted
**Date:** 2026-12-05
**Context issue:** [89] (spec §10 item 29: record why a library is added)

## Context

[89] serves App Register to AI assistants (Claude, ChatGPT, Copilot) as an MCP server at `/api/mcp`. The product owner decided on 5 Dec 2026 to use the official `@modelcontextprotocol/sdk`, and approved it for [89] only.

## Decision

- **@modelcontextprotocol/sdk 1.32.2** (MIT, published 23 Oct 2026, pinned exactly). Only its low-level `Server` and the web-standard Streamable HTTP transport are used, stateless with JSON answers, so it runs inside a Next.js route handler with no Express server and no in-memory sessions.
- Tool input schemas are plain JSON Schema read from our OpenAPI spec, so no schema library (such as zod) is imported by our code.
- Each tool calls one REST route handler in-process with the caller's token. The SDK never reaches a service or the database.

## Alternatives

| Option | Why not |
| --- | --- |
| Hand-written JSON-RPC over HTTP | The product owner chose the official SDK; it keeps up with protocol versions and the transport rules |
| The SDK's `McpServer` with zod schemas | Would make zod a direct dependency and duplicate the OpenAPI request schemas |
| Stateful sessions (`Mcp-Session-Id`) | Sessions in memory do not survive a restart or a second instance, and no tool needs them |

## Trade-offs

- The SDK brings its own dependencies (Express, ajv, zod and others) into the lock file, though the route uses none of them directly.
- No server-to-client stream: a tool cannot push progress. None of the tools needs to.
