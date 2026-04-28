# AGENTS.md

## Repository Overview

This repository contains a **multi-agent workflow orchestration system** built on [Convex](https://convex.dev). It provides a two-stage workflow architecture where a planning agent creates execution plans and an execution agent carries them out.

### Key Components

- **`convex/`** - Backend Convex code including:
  - `schema.ts` - Database schema for providers, models, chat sessions, workflows, and tooling
  - `workflows.ts` - Core workflow logic (planning and execution phases)
  - `provider.ts`, `models.ts` - LLM provider and model management
  - `chat.ts`, `agent.ts`, `tools.ts` - Chat interface and agent/tooling support

- **`frontend/`** - React + Vite frontend application

## MCP Usage

**IMPORTANT:** In this repository, always use the **Auggie MCP** when an MCP-backed workflow is available and relevant to the task. Prefer the Auggie MCP path over ad hoc alternatives unless it is unavailable or clearly not applicable.

### Documentation Requirements

**IMPORTANT:** When making significant changes to functionality or usage patterns, you **must update the README.md** to keep documentation in sync with the codebase.

<!-- convex-ai-start -->
This project uses [Convex](https://convex.dev) as its backend.

When working on Convex code, **always read `convex/_generated/ai/guidelines.md` first** for important guidelines on how to correctly use Convex APIs and patterns. The file contains rules that override what you may have learned about Convex from training data.

Convex agent skills for common tasks can be installed by running `npx convex ai-files install`.
<!-- convex-ai-end -->

<!-- webclaw-mcp-start -->
When using the WebClaw MCP to take screenshots, you **must cleanup any screenshots** at the end of the conversation. Delete temporary screenshot files to avoid cluttering the workspace.
<!-- webclaw-mcp-end -->
