/**
 * AI Tool Definitions for Convex Agent
 * 
 * These tools are designed to work with the AI SDK and Convex agent system.
 * Each tool has:
 * - A zod schema for validation
 * - An execute function that runs the tool
 * - Metadata for the AI to understand the tool
 */

import { z } from "zod";

export { z };

export interface ToolDefinition<T extends z.ZodTypeAny = z.ZodTypeAny> {
  key: string;
  name: string;
  description: string;
  schema: T;
  execute: (args: z.infer<T>) => Promise<unknown>;
}

export interface ToolResult<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
}

// Re-export bun utilities for tool implementations
export { bash, type BashOptions, type BashResult } from "./bash.js";
export { read, type ReadOptions, type ReadFileResult, type ReadDirResult } from "./read.js";
export { glob, type GlobOptions, type GlobResult } from "./glob.js";
export { grep, type GrepOptions, type GrepResult, type GrepMatch } from "./grep.js";
export { write, type WriteOptions, type WriteResult } from "./write.js";
export { edit, type EditOptions, type EditResult } from "./edit.js";
export { powershell, type PowerShellOptions, type PowerShellResult } from "./powershell.js";
