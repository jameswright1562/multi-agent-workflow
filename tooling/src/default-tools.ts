/**
 * Default AI tool catalog
 *
 * Pre-configured tools ready for use with the AI SDK and Convex agents.
 * Each tool includes a zod schema for parameter validation and an execute function.
 */

import { z } from "zod";
import { bash as execBash, powershell as execPowershell, edit, glob, grep, read, write } from "./tools/index.js";
import type { ToolDefinition } from "./tools/index.js";

function withToolErrorHandling<TArgs>(execute: (args: TArgs) => Promise<unknown>) {
  return async (args: TArgs) => {
    try {
      return await execute(args);
    } catch (error) {
      return { error: error instanceof Error ? error.message : String(error) };
    }
  };
}

const readSchema = z.object({
  filePath: z.string().describe("The absolute path to the file or directory to read"),
  offset: z.number().optional().default(1).describe("Line number to start reading from (1-indexed)"),
  limit: z.number().optional().default(2000).describe("Maximum number of lines to read"),
});

const writeSchema = z.object({
  filePath: z.string().describe("The absolute path to the file to write"),
  content: z.string().describe("The content to write to the file"),
});

const editSchema = z.object({
  filePath: z.string().describe("The absolute path to the file to edit"),
  oldString: z.string().describe("The exact text to find and replace"),
  newString: z.string().describe("The replacement text"),
  replaceAll: z.boolean().optional().default(false).describe("Replace all occurrences"),
});

const globSchema = z.object({
  pattern: z.string().describe("The glob pattern to match (e.g., '**/*.ts', 'src/**/*.js')"),
  path: z.string().optional().describe("The directory to search in (defaults to current directory)"),
});

const grepSchema = z.object({
  pattern: z.string().describe("The regex pattern to search for"),
  path: z.string().optional().describe("The directory to search in (defaults to current directory)"),
  include: z.string().optional().describe("File pattern to include (e.g., '*.ts', '*.js')"),
});

const bashSchema = z.object({
  command: z.string().describe("The shell command to execute"),
  workdir: z.string().optional().describe("The working directory for the command"),
  timeout: z.number().optional().default(120000).describe("Timeout in milliseconds"),
});

const powershellSchema = z.object({
  command: z.string().describe("The powershell command to execute"),
  workdir: z.string().optional().describe("The working directory for the command"),
  timeout: z.number().optional().default(120000).describe("Timeout in milliseconds"),
});

export const readTool: ToolDefinition<typeof readSchema> = {
  key: "read",
  name: "Read File",
  description: "Read a file or list directory contents. Returns line-numbered file content with optional offset/limit.",
  schema: readSchema,
  execute: withToolErrorHandling(read),
};

export const writeTool: ToolDefinition<typeof writeSchema> = {
  key: "write",
  name: "Write File",
  description: "Write content to a file. Creates parent directories if they don't exist.",
  schema: writeSchema,
  execute: withToolErrorHandling(write),
};

export const editTool: ToolDefinition<typeof editSchema> = {
  key: "edit",
  name: "Edit File",
  description: "Replace exact text in a file. Use replaceAll for all occurrences.",
  schema: editSchema,
  execute: withToolErrorHandling(edit),
};

export const globTool: ToolDefinition<typeof globSchema> = {
  key: "glob",
  name: "Glob",
  description: "Find files matching a glob pattern. Returns sorted by modification time (newest first).",
  schema: globSchema,
  execute: withToolErrorHandling(glob),
};

export const grepTool: ToolDefinition<typeof grepSchema> = {
  key: "grep",
  name: "Grep",
  description: "Search for text in files. Returns matching lines with file paths and line numbers.",
  schema: grepSchema,
  execute: withToolErrorHandling(grep),
};

export const bashTool: ToolDefinition<typeof bashSchema> = {
  key: "bash",
  name: "Bash",
  description: "Execute a shell command. Returns stdout, stderr, and exit code.",
  schema: bashSchema,
  execute: withToolErrorHandling(execBash),
};

export const powershellTool: ToolDefinition<typeof powershellSchema> = {
  key: "powershell",
  name: "PowerShell",
  description: "Execute a powershell command. Returns stdout, stderr, and exit code.",
  schema: powershellSchema,
  execute: withToolErrorHandling(execPowershell),
};

export const defaultTools = {
  read: readTool,
  write: writeTool,
  edit: editTool,
  glob: globTool,
  grep: grepTool,
  bash: bashTool,
  powershell: powershellTool,
};

export type DefaultToolKey = keyof typeof defaultTools;

export const tools = defaultTools;

export const allDefaultTools = Object.values(defaultTools);

export const allTools = allDefaultTools;

export function getDefaultTool(key: string) {
  return defaultTools[key as DefaultToolKey];
}

export const getTool = getDefaultTool;
