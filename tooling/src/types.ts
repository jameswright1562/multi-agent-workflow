/**
 * Core types for the tooling system
 */

export interface ToolResult<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
}

export interface FileInfo {
  path: string;
  isDirectory: boolean;
  size: number;
  modifiedAt: Date;
}

export interface GrepMatch {
  path: string;
  line: number;
  column: number;
  content: string;
}
