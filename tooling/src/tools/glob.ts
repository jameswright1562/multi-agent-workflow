/**
 * File pattern matching tool (glob)
 * Uses Bun's Glob class
 */

export interface GlobOptions {
  pattern: string;
  path?: string;
}

export interface GlobResult {
  matches: Array<{
    path: string;
    modifiedAt: Date;
  }>;
  count: number;
}

export async function glob(options: GlobOptions): Promise<GlobResult> {
  const { pattern, path = "." } = options;

  const glob = new Bun.Glob(pattern);
  const relativePaths = await Array.fromAsync(glob.scan({ cwd: path }));

  const fileInfos = await Promise.all(
    relativePaths.map(async (filePath: string) => {
      const fullPath = filePath.startsWith("/") || filePath.includes(":")
        ? filePath
        : `${path}/${filePath}`.replace(/\/+/g, "/");
      const file = Bun.file(fullPath);
      const stat = await file.stat();
      return {
        path: fullPath,
        modifiedAt: stat.mtime,
      };
    })
  );

  fileInfos.sort((a: { modifiedAt: Date }, b: { modifiedAt: Date }) => b.modifiedAt.getTime() - a.modifiedAt.getTime());

  return {
    matches: fileInfos,
    count: fileInfos.length,
  };
}
