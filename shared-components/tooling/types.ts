import type { FunctionReference } from "convex/server";

export type AgentRole = "planner" | "executor";

export type WorkflowRecord = {
  _id: string;
  _creationTime: number;
  key: string;
  name: string;
  description: string | null;
  active: boolean;
  updatedAt: number;
};

export type ToolRecord = {
  _id: string;
  _creationTime: number;
  key: string;
  name: string;
  description: string | null;
  category: string | null;
  spec: string | null;
  enabled: boolean;
  updatedAt: number;
};

export type McpTransport = "stdio" | "http" | "sse";

export type McpServerRecord = {
  _id: string;
  _creationTime: number;
  key: string;
  name: string;
  description: string | null;
  transport: McpTransport;
  command: string | null;
  url: string | null;
  envJson: string | null;
  enabled: boolean;
  updatedAt: number;
};

export type ToolAssignmentRecord = {
  _id: string;
  _creationTime: number;
  workflowId: string;
  toolId: string;
  role: AgentRole;
  enabled: boolean;
  priority: number;
  notes: string | null;
  updatedAt: number;
};

export type WorkspaceRecord = {
  _id: string;
  _creationTime: number;
  workflowId: string;
  name: string;
  description: string | null;
  enabled: boolean;
  updatedAt: number;
};

export type WorkspaceFolderRecord = {
  _id: string;
  _creationTime: number;
  workspaceId: string;
  path: string;
  label: string | null;
  updatedAt: number;
};

export type WorkflowToolingScope = {
  workflow: WorkflowRecord | null;
  assignments: ToolAssignmentRecord[];
  workspaces: WorkspaceRecord[];
  foldersByWorkspace: Record<string, WorkspaceFolderRecord[]>;
  roles: Record<AgentRole, ToolAssignmentRecord[]>;
};

export type ToolingFunctionRefs = {
  listWorkflows: FunctionReference<"query">;
  listTools: FunctionReference<"query">;
  listMcpServers: FunctionReference<"query">;
  getWorkflowTooling: FunctionReference<"query">;
  upsertWorkflow: FunctionReference<"mutation">;
  deleteWorkflow: FunctionReference<"mutation">;
  seedDefaultTools: FunctionReference<"mutation">;
  upsertWorkspace: FunctionReference<"mutation">;
  deleteWorkspace: FunctionReference<"mutation">;
  upsertWorkspaceFolder: FunctionReference<"mutation">;
  deleteWorkspaceFolder: FunctionReference<"mutation">;
  upsertTool: FunctionReference<"mutation">;
  deleteTool: FunctionReference<"mutation">;
  upsertMcpServer: FunctionReference<"mutation">;
  deleteMcpServer: FunctionReference<"mutation">;
  upsertToolAssignment: FunctionReference<"mutation">;
  deleteToolAssignment: FunctionReference<"mutation">;
};

export type WorkflowFormState = {
  workflowId: string | null;
  key: string;
  name: string;
  description: string;
  active: boolean;
};

export type ToolFormState = {
  toolId: string | null;
  key: string;
  name: string;
  description: string;
  category: string;
  spec: string;
  enabled: boolean;
};

export type McpServerFormState = {
  serverId: string | null;
  key: string;
  name: string;
  description: string;
  transport: McpTransport;
  command: string;
  url: string;
  envJson: string;
  enabled: boolean;
};

export type WorkspaceFormState = {
  workspaceId: string | null;
  workflowId: string;
  name: string;
  description: string;
  enabled: boolean;
};

export type WorkspaceFolderFormState = {
  folderId: string | null;
  workspaceId: string;
  path: string;
  label: string;
};

export type AssignmentFormState = {
  toolId: string;
  role: AgentRole;
  priority: number;
  notes: string;
  enabled: boolean;
};
