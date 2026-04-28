# Contributing

Thank you for your interest in contributing to `multi-agent-workflow`!

## Development Setup

1. Clone the repository
2. Install dependencies with `bun install`
3. Run `bun run dev` to start the Convex backend and Vite frontend

## Project Structure

- `convex/` - Convex backend functions and schema
- `frontend/` - React + Vite web frontend
- `tauri-project/` - Tauri desktop application wrapper
- `shared-components/` - Shared React components used by both frontends
- `tooling/` - Workspace-level TypeScript tooling library

## Scripts

- `bun run test` - Run backend tests
- `bun run build` - Build tooling and frontend
- `bun run build:tauri` - Build Tauri desktop app
- `bun run test:e2e` - Run Playwright end-to-end tests

## Pull Requests

1. Create a feature branch
2. Make your changes
3. Ensure tests pass: `bun run test` and `bun run build`
4. Submit a pull request with a clear description

## Code Style

- TypeScript strict mode is enabled
- Follow existing patterns in the codebase
- Keep changes minimal and focused
