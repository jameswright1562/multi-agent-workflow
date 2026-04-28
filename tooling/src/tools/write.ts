/**
 * File write tool
 * Uses Bun's native write() API
 */

export interface WriteOptions {
  filePath: string;
  content: string;
}

export interface WriteResult {
  path: string;
  bytesWritten: number;
}

export async function write(options: WriteOptions): Promise<WriteResult> {
  const { filePath, content } = options;

  const bytesWritten = await Bun.write(filePath, content);

  return {
    path: filePath,
    bytesWritten,
  };
}
