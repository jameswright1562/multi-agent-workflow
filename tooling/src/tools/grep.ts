/**
 * Content search tool (grep)
 * Uses native file APIs for cross-platform grep
 */

export interface GrepOptions {
  pattern: string;
  path?: string;
  include?: string;
}

export interface GrepMatch {
  path: string;
  line: number;
  content: string;
}

export interface GrepResult {
  matches: GrepMatch[];
  totalMatches: number;
  filesSearched: number;
}

const SKIP_DIRS = new Set(["node_modules", ".git", ".convex", ".next", "dist", "build", "__pycache__"]);

function shouldSkip(filePath: string): boolean {
  const parts = filePath.replace(/\\/g, "/").split("/");
  return parts.some((part) => SKIP_DIRS.has(part));
}

export async function grep(options: GrepOptions): Promise<GrepResult> {
  const { pattern, path = ".", include } = options;

  const matches: GrepMatch[] = [];
  const filesSearched = new Set<string>();
  const regex = new RegExp(pattern);

  const globPattern = include && include !== "*"
    ? (include.startsWith("*.") ? `**/*${include.slice(1)}` : `**/*.${include}`)
    : "**/*";
  
  const glob = new Bun.Glob(globPattern);
  const files: string[] = [];
  
  for await (const file of glob.scan({ cwd: path })) {
    files.push(file);
    if (files.length > 1000) break;
  }

  for (let i = 0; i < files.length; i++) {
    const filePath = files[i];
    if (shouldSkip(filePath)) continue;
    
    filesSearched.add(filePath);
    
    try {
      const file = Bun.file(filePath);
      const exists = await file.exists();
      
      if (!exists) continue;
      
      const stat = await file.stat();
      if (stat.size > 1024 * 1024) continue; // Skip files > 1MB
      
      const content = await file.text();
      const lines = content.split("\n");
      
      for (let j = 0; j < lines.length; j++) {
        regex.lastIndex = 0;
        if (regex.test(lines[j])) {
          matches.push({
            path: filePath,
            line: j + 1,
            content: lines[j].slice(0, 200),
          });
        }
      }
    } catch (err) {
      // Skip files that can't be read
    }
  }

  matches.sort((a, b) => {
    if (a.path !== b.path) return a.path.localeCompare(b.path);
    return a.line - b.line;
  });

  return {
    matches,
    totalMatches: matches.length,
    filesSearched: filesSearched.size,
  };
}
