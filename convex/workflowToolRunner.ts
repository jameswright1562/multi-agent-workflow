"use node";

/**
 * Workflow Tool Runner
 *
 * Executes filesystem tools (glob, read, grep) locally within a Convex action.
 * Uses Node.js APIs since the Convex backend runs locally (127.0.0.1:3210).
 *
 * This module handles the tool execution loop: the LLM returns tool calls,
 * this module executes them and returns results, then the LLM continues.
 */

import * as fs from "node:fs";
import * as fsPromises from "node:fs/promises";
import * as path from "node:path";
import { v } from "convex/values";
import { internalAction } from "./_generated/server";

const MAX_TOOL_RESULTS = 200;
const MAX_FILE_SIZE = 1024 * 1024; // 1 MB
const SKIP_DIRS = new Set([
  "node_modules",
  ".git",
  ".convex",
  ".next",
  "dist",
  "build",
  "__pycache__",
  ".cache",
  ".turbo",
]);

function shouldSkipDir(name: string): boolean {
  return SKIP_DIRS.has(name);
}

// ── Glob ──────────────────────────────────────────────────────────────

type GlobMatch = { path: string; modifiedAt: string };

async function execGlob(args: {
  pattern?: string;
  path?: string;
}): Promise<{ matches: GlobMatch[]; count: number }> {
  const rootDir = args.path || ".";
  const pattern = args.pattern || "**/*";

  const matches: GlobMatch[] = [];

  // Simple recursive walk that matches patterns
  async function walk(dir: string, relPrefix: string) {
    if (matches.length >= MAX_TOOL_RESULTS) return;

    let entries: fs.Dirent[];
    try {
      entries = await fsPromises.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      if (matches.length >= MAX_TOOL_RESULTS) break;

      if (entry.isDirectory()) {
        if (shouldSkipDir(entry.name)) continue;
        await walk(
          path.join(dir, entry.name),
          relPrefix ? `${relPrefix}/${entry.name}` : entry.name,
        );
      } else {
        const relPath = relPrefix
          ? `${relPrefix}/${entry.name}`
          : entry.name;

        if (matchesGlob(relPath, pattern)) {
          const fullPath = path.join(dir, entry.name);
          try {
            const stat = await fsPromises.stat(fullPath);
            matches.push({
              path: relPath,
              modifiedAt: stat.mtime.toISOString(),
            });
          } catch {
            matches.push({ path: relPath, modifiedAt: "" });
          }
        }
      }
    }
  }

  await walk(rootDir, "");

  matches.sort(
    (a, b) =>
      new Date(b.modifiedAt).getTime() - new Date(a.modifiedAt).getTime(),
  );

  return { matches, count: matches.length };
}

/**
 * Very simple glob matcher supporting:
 * - `**` matches any path segment(s)
 * - `*` matches any characters within a segment
 * - `?` matches one character
 */
function matchesGlob(filePath: string, pattern: string): boolean {
  const normalized = filePath.replace(/\\/g, "/");

  // Handle **/* pattern (match everything)
  if (pattern === "**/*" || pattern === "**") return true;

  // Convert glob to regex
  let regexStr = "";
  let i = 0;
  while (i < pattern.length) {
    if (pattern[i] === "*" && pattern[i + 1] === "*") {
      if (pattern[i + 2] === "/") {
        regexStr += "(?:.+/)?";
        i += 3;
      } else {
        regexStr += ".*";
        i += 2;
      }
    } else if (pattern[i] === "*") {
      regexStr += "[^/]*";
      i++;
    } else if (pattern[i] === "?") {
      regexStr += "[^/]";
      i++;
    } else if (pattern[i] === ".") {
      regexStr += "\\.";
      i++;
    } else {
      regexStr += pattern[i];
      i++;
    }
  }

  try {
    return new RegExp(`^${regexStr}$`).test(normalized);
  } catch {
    return false;
  }
}

// ── Read ──────────────────────────────────────────────────────────────

async function execRead(args: {
  filePath: string;
  offset?: number;
  limit?: number;
}): Promise<unknown> {
  const { filePath, offset = 1, limit = 2000 } = args;

  const stat = await fsPromises.stat(filePath);

  if (stat.isDirectory()) {
    const entries = await fsPromises.readdir(filePath, {
      withFileTypes: true,
    });
    return {
      path: filePath,
      entries: entries
        .filter((e) => !shouldSkipDir(e.name))
        .map((e) => ({
          name: e.name,
          isDirectory: e.isDirectory(),
        })),
    };
  }

  if (stat.size > MAX_FILE_SIZE) {
    return {
      path: filePath,
      error: `File too large (${(stat.size / 1024 / 1024).toFixed(1)} MB). Max 1 MB.`,
    };
  }

  const content = await fsPromises.readFile(filePath, "utf-8");
  const allLines = content.split("\n");
  const startLine = Math.max(1, offset);
  const endLine = Math.min(allLines.length, startLine + limit - 1);
  const selectedLines = allLines.slice(startLine - 1, endLine);
  const lineNumberedContent = selectedLines
    .map((line, idx) => `${startLine + idx}: ${line}`)
    .join("\n");

  return {
    path: filePath,
    content: lineNumberedContent,
    lines: allLines.length,
    truncated: selectedLines.length < allLines.length,
  };
}

// ── Grep ──────────────────────────────────────────────────────────────

type GrepMatchResult = { path: string; line: number; content: string };

async function execGrep(args: {
  pattern: string;
  path?: string;
  include?: string;
}): Promise<{
  matches: GrepMatchResult[];
  totalMatches: number;
  filesSearched: number;
}> {
  const rootDir = args.path || ".";
  const include = args.include;
  const matches: GrepMatchResult[] = [];
  let filesSearched = 0;

  let regex: RegExp;
  try {
    regex = new RegExp(args.pattern);
  } catch {
    return { matches: [], totalMatches: 0, filesSearched: 0 };
  }

  async function walk(dir: string) {
    if (matches.length >= MAX_TOOL_RESULTS) return;

    let entries: fs.Dirent[];
    try {
      entries = await fsPromises.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      if (matches.length >= MAX_TOOL_RESULTS) break;

      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (shouldSkipDir(entry.name)) continue;
        await walk(fullPath);
      } else {
        if (include && !matchesInclude(entry.name, include)) continue;

        try {
          const stat = await fsPromises.stat(fullPath);
          if (stat.size > MAX_FILE_SIZE) continue;

          const content = await fsPromises.readFile(fullPath, "utf-8");
          filesSearched++;
          const lines = content.split("\n");
          for (let j = 0; j < lines.length; j++) {
            if (matches.length >= MAX_TOOL_RESULTS) break;
            regex.lastIndex = 0;
            if (regex.test(lines[j])) {
              matches.push({
                path: fullPath,
                line: j + 1,
                content: lines[j].slice(0, 200),
              });
            }
          }
        } catch {
          // Skip files that can't be read (binary, permissions, etc.)
        }
      }
    }
  }

  await walk(rootDir);

  matches.sort((a, b) => {
    if (a.path !== b.path) return a.path.localeCompare(b.path);
    return a.line - b.line;
  });

  return {
    matches,
    totalMatches: matches.length,
    filesSearched,
  };
}

function matchesInclude(filename: string, include: string): boolean {
  if (!include || include === "*") return true;
  if (include.startsWith("*.")) {
    return filename.endsWith(include.slice(1));
  }
  return filename.includes(include);
}

// ── Exported Convex Action ────────────────────────────────────────────

export type ToolCallInput = {
  callId: string;
  name: string;
  arguments: string;
};

export type ToolCallResult = {
  callId: string;
  name: string;
  output: string;
};

/**
 * Execute a batch of tool calls and return results.
 *
 * This runs in the Node.js runtime so it can access the local filesystem.
 */
export const executeToolCalls = internalAction({
  args: {
    calls: v.array(
      v.object({
        callId: v.string(),
        name: v.string(),
        arguments: v.string(),
      }),
    ),
  },
  handler: async (
    _ctx,
    { calls },
  ): Promise<ToolCallResult[]> => {
    const results: ToolCallResult[] = [];

    for (const call of calls) {
      let parsedArgs: Record<string, unknown>;
      try {
        parsedArgs = JSON.parse(call.arguments || "{}");
      } catch {
        results.push({
          callId: call.callId,
          name: call.name,
          output: JSON.stringify({ error: `Invalid JSON arguments: ${call.arguments}` }),
        });
        continue;
      }

      try {
        let result: unknown;

        switch (call.name) {
          case "glob":
            result = await execGlob(parsedArgs as Parameters<typeof execGlob>[0]);
            break;
          case "read":
            result = await execRead(parsedArgs as Parameters<typeof execRead>[0]);
            break;
          case "grep":
            result = await execGrep(parsedArgs as Parameters<typeof execGrep>[0]);
            break;
          default:
            result = {
              error: `Tool "${call.name}" is not supported during planning. Only glob, read, and grep are available.`,
            };
        }

        results.push({
          callId: call.callId,
          name: call.name,
          output: JSON.stringify(result),
        });
      } catch (error) {
        results.push({
          callId: call.callId,
          name: call.name,
          output: JSON.stringify({
            error: error instanceof Error ? error.message : String(error),
          }),
        });
      }
    }

    return results;
  },
});
