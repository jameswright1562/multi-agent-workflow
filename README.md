# multi-agent-workflow

Multi-agent workflow orchestration with a Convex backend and a React/Vite frontend.

## Shared React UI

The web frontend (`frontend/`) and Tauri frontend (`tauri-project/`) now share the
same top-level React portal shell from:

- `shared-components/portal/OperationsPortalApp.tsx`
- `shared-components/portal/operationsPortal.css`
- `shared-components/portal/portalBase.css`

Each app keeps a tiny wrapper `src/App.tsx` and can toggle behavior through props.
The web frontend enables provider edit/delete controls with
`enableProviderManagement`, while the Tauri wrapper uses the default read/create-only
provider controls.

## Install

```bash
bun install
```

## Run Locally

Run Convex and the frontend from one terminal:

```bash
bun run dev
```

The dev runner starts:

- Convex at `http://127.0.0.1:3210`
- Vite at `http://127.0.0.1:5173`

Press `Ctrl+C` once to stop both processes.

The Providers screen includes a `Codex` preset that pre-fills an OpenAI-compatible
provider entry with `https://api.openai.com/v1`. Codex providers can now read
`%USERPROFILE%\.codex\auth.json`, refresh access tokens automatically, and expose a
manual `Refresh auth` action from the provider card. The form's credential field is
optional for Codex and acts as a manual access-token or refresh-token override when you
need it.

Codex auth resolution also checks `~/.codex/config.json` and
`%LOCALAPPDATA%\Codex\config.json` when no provider override token is set. When a
refresh token rotates, the backend persists the latest refresh token to the provider so
future requests continue to refresh automatically instead of failing with
`refresh_token_reused`.

## Workflow Studio

Workflow drafts are saved in Convex and can be reopened from the saved draft picker
in the Workflow Studio. Drafts keep the task, selected planning/execution models,
workspace context, generated plan, execution output, and run history.

When planning starts, the draft is saved first and the planning request includes
OpenAI Responses-compatible function tool definitions from the enabled Tooling
catalog. Planner-role assignments from active tooling workflows are preferred; if
none are assigned yet, all enabled tools are exposed, falling back to the built-in
default tool catalog when the tools table is empty.

Use the workspace folder picker in the composer to attach folder context to a task.
Browsers expose selected folders as a relative folder name rather than a full local
filesystem path; edit the workspace path field manually when the agent needs a more
specific path.

Models can be marked as favorites from Chat or Workflow Studio. Favorite models are
listed first in model selectors and the favorite is keyed by provider/model key, so it
survives model re-syncs.

## Tooling And MCPs

The Tooling screen manages workflow-scoped tools, workspace folder access, and MCP
server definitions. MCP entries include a stable key, transport (`stdio`, `http`, or
`sse`), command or URL details, optional JSON environment/configuration, and an enabled
toggle. Disable an MCP to keep it registered without making it available to agents.

You can still run each side separately when debugging:

```bash
bun run dev:convex
bun run dev:frontend
```

## Verify

```bash
bun run test
bun run build:frontend
bun run build:tooling
bun run test:e2e
```
