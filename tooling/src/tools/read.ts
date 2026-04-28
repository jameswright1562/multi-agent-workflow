/**
 * File/directory read tool
 * Uses Bun's native file() API
 */

export interface ReadOptions {
  filePath: string;
  offset?: number;
  limit?: number;
}

export interface ReadFileResult {
  path: string;
  content: string;
  lines: number;
  truncated: boolean;
}

export interface ReadDirResult {
  path: string;
  entries: Array<{
    name: string;
    isDirectory: boolean;
  }>;
}

export async function read(options: ReadOptions): Promise<ReadFileResult | ReadDirResult> {
  const { filePath, offset = 1, limit = 2000 } = options;

  const file = Bun.file(filePath);
  const exists = await file.exists();

  if (!exists) {
    throw new Error(`File not found: ${filePath}`);
  }

  const stat = await file.stat();

  if (stat.isDirectory()) {
    const entries = await Bun.readableStreamToJSON(file.stream()) as Array<{ name: string; kind: string }>;
    
    return {
      path: filePath,
      entries: entries.map((entry) => ({
        name: entry.name,
        isDirectory: entry.kind === "directory",
      })),
    };
  }

  const content = await file.text();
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
