import { v } from "convex/values";
import {
  internalMutation,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { getDefaultToolCatalog } from "./tools";

const agentRoleValidator = v.union(v.literal("planner"), v.literal("executor"));

const workflowInputValidator = v.object({
  key: v.string(),
  name: v.string(),
  description: v.optional(v.string()),
  active: v.boolean(),
});

const toolInputValidator = v.object({
  key: v.string(),
  name: v.string(),
  description: v.optional(v.string()),
  category: v.optional(v.string()),
  spec: v.optional(v.string()),
  enabled: v.boolean(),
});

const mcpTransportValidator = v.union(
  v.literal("stdio"),
  v.literal("http"),
  v.literal("sse"),
);

const mcpServerInputValidator = v.object({
  key: v.string(),
  name: v.string(),
  description: v.optional(v.string()),
  transport: mcpTransportValidator,
  command: v.optional(v.string()),
  url: v.optional(v.string()),
  envJson: v.optional(v.string()),
  enabled: v.boolean(),
});

const workspaceInputValidator = v.object({
  workflowId: v.string(),
  name: v.string(),
  description: v.optional(v.string()),
  enabled: v.boolean(),
});

const workspaceFolderInputValidator = v.object({
  workspaceId: v.string(),
  path: v.string(),
  label: v.optional(v.string()),
});

const toolAssignmentInputValidator = v.object({
  workflowId: v.string(),
  toolId: v.string(),
  role: agentRoleValidator,
  enabled: v.boolean(),
  priority: v.number(),
  notes: v.optional(v.string()),
});

type ToolingRole = "planner" | "executor";

type WorkflowInput = {
  key: string;
  name: string;
  description?: string;
  active: boolean;
};

type ToolInput = {
  key: string;
  name: string;
  description?: string;
  category?: string;
  spec?: string;
  enabled: boolean;
};

type McpTransport = "stdio" | "http" | "sse";

type McpServerInput = {
  key: string;
  name: string;
  description?: string;
  transport: McpTransport;
  command?: string;
  url?: string;
  envJson?: string;
  enabled: boolean;
};

type WorkspaceInput = {
  workflowId: string;
  name: string;
  description?: string;
  enabled: boolean;
};

type WorkspaceFolderInput = {
  workspaceId: string;
  path: string;
  label?: string;
};

type ToolAssignmentInput = {
  workflowId: string;
  toolId: string;
  role: ToolingRole;
  enabled: boolean;
  priority: number;
  notes?: string;
};

type WorkflowRecord = {
  _id: string;
  _creationTime: number;
  key: string;
  name: string;
  description: string | null;
  active: boolean;
  updatedAt: number;
};

type ToolRecord = {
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

type McpServerRecord = {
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

type WorkspaceRecord = {
  _id: string;
  _creationTime: number;
  workflowId: string;
  name: string;
  description: string | null;
  enabled: boolean;
  updatedAt: number;
};

type WorkspaceFolderRecord = {
  _id: string;
  _creationTime: number;
  workspaceId: string;
  path: string;
  label: string | null;
  updatedAt: number;
};

type ToolAssignmentRecord = {
  _id: string;
  _creationTime: number;
  workflowId: string;
  toolId: string;
  role: ToolingRole;
  enabled: boolean;
  priority: number;
  notes: string | null;
  updatedAt: number;
};

type ToolingQuery = {
  withIndex: (
    indexName: string,
    callback: (q: ToolingIndexQuery) => unknown,
  ) => ToolingQuery;
  order: (direction: "asc" | "desc") => ToolingQuery;
  take: (count: number) => Promise<unknown[]>;
  unique: () => Promise<unknown | null>;
};

type ToolingIndexQuery = {
  eq: (field: string, value: unknown) => ToolingIndexQuery;
};

type ToolingDb = {
  query: (tableName: string) => ToolingQuery;
  get: (id: string) => Promise<unknown | null>;
  insert: (tableName: string, document: Record<string, unknown>) => Promise<string>;
  patch: (id: string, patch: Record<string, unknown>) => Promise<void>;
  delete: (id: string) => Promise<void>;
};

type ToolingScope = {
  workflow: WorkflowRecord | null;
  assignments: ToolAssignmentRecord[];
  workspaces: WorkspaceRecord[];
  foldersByWorkspace: Record<string, WorkspaceFolderRecord[]>;
};

type SeedDefaultToolsResult = {
  inserted: number;
  existing: number;
  keys: string[];
};

function db(ctx: QueryCtx | MutationCtx): ToolingDb {
  return ctx.db as unknown as ToolingDb;
}

function normalizeKey(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function normalizeOptionalText(value: string | undefined): string | null {
  const trimmed = value?.trim() ?? "";
  return trimmed.length > 0 ? trimmed : null;
}

function normalizeWorkflowInput(input: WorkflowInput) {
  const key = normalizeKey(input.key || input.name);
  if (!key) {
    throw new Error("Workflow key cannot be empty");
  }

  return {
    key,
    name: input.name.trim(),
    description: normalizeOptionalText(input.description),
    active: input.active,
  };
}

function normalizeToolInput(input: ToolInput) {
  const key = normalizeKey(input.key || input.name);
  if (!key) {
    throw new Error("Tool key cannot be empty");
  }

  return {
    key,
    name: input.name.trim(),
    description: normalizeOptionalText(input.description),
    category: normalizeOptionalText(input.category),
    spec: normalizeOptionalText(input.spec),
    enabled: input.enabled,
  };
}

function normalizeMcpServerInput(input: McpServerInput) {
  const key = normalizeKey(input.key || input.name);
  const name = input.name.trim();
  const command = normalizeOptionalText(input.command);
  const url = normalizeOptionalText(input.url);
  const envJson = normalizeOptionalText(input.envJson);

  if (!key) {
    throw new Error("MCP key cannot be empty");
  }

  if (!name) {
    throw new Error("MCP name cannot be empty");
  }

  if (input.transport === "stdio" && !command) {
    throw new Error("Stdio MCP servers need a command");
  }

  if ((input.transport === "http" || input.transport === "sse") && !url) {
    throw new Error("Remote MCP servers need a URL");
  }

  if (envJson) {
    try {
      JSON.parse(envJson);
    } catch {
      throw new Error("MCP environment/config must be valid JSON");
    }
  }

  return {
    key,
    name,
    description: normalizeOptionalText(input.description),
    transport: input.transport,
    command,
    url,
    envJson,
    enabled: input.enabled,
  };
}

function normalizeWorkspaceInput(input: WorkspaceInput) {
  const workflowId = input.workflowId.trim();
  const name = input.name.trim();

  if (!workflowId) {
    throw new Error("Workspace must belong to a workflow");
  }

  if (!name) {
    throw new Error("Workspace name cannot be empty");
  }

  return {
    workflowId,
    name,
    description: normalizeOptionalText(input.description),
    enabled: input.enabled,
  };
}

function normalizeWorkspaceFolderInput(input: WorkspaceFolderInput) {
  const workspaceId = input.workspaceId.trim();
  const path = input.path.trim();

  if (!workspaceId) {
    throw new Error("Workspace folder must belong to a workspace");
  }

  if (!path) {
    throw new Error("Folder path cannot be empty");
  }

  return {
    workspaceId,
    path,
    label: normalizeOptionalText(input.label),
  };
}

function normalizeAssignmentInput(input: ToolAssignmentInput) {
  return {
    workflowId: input.workflowId.trim(),
    toolId: input.toolId.trim(),
    role: input.role,
    enabled: input.enabled,
    priority: Number.isFinite(input.priority) ? Math.trunc(input.priority) : 0,
    notes: normalizeOptionalText(input.notes),
  };
}

function asWorkflow(record: unknown): WorkflowRecord | null {
  return (record as WorkflowRecord | null) ?? null;
}

function asTool(record: unknown): ToolRecord | null {
  return (record as ToolRecord | null) ?? null;
}

function asMcpServer(record: unknown): McpServerRecord | null {
  return (record as McpServerRecord | null) ?? null;
}

function asWorkspace(record: unknown): WorkspaceRecord | null {
  return (record as WorkspaceRecord | null) ?? null;
}

function asWorkspaceFolder(record: unknown): WorkspaceFolderRecord | null {
  return (record as WorkspaceFolderRecord | null) ?? null;
}

function asAssignment(record: unknown): ToolAssignmentRecord {
  return record as ToolAssignmentRecord;
}

function sortByName<T extends { name: string }>(records: T[]): T[] {
  return [...records].sort((left, right) => left.name.localeCompare(right.name));
}

function sortByKeyAndName<T extends { name: string; key: string }>(records: T[]): T[] {
  return [...records].sort((left, right) => {
    const byName = left.name.localeCompare(right.name);
    return byName !== 0 ? byName : left.key.localeCompare(right.key);
  });
}

async function ensureDefaultTools(ctx: MutationCtx): Promise<SeedDefaultToolsResult> {
  const toolingDb = db(ctx);
  const defaultTools = getDefaultToolCatalog();
  const now = Date.now();
  let inserted = 0;
  let existing = 0;

  for (const tool of defaultTools) {
    const current = asTool(
      await toolingDb
        .query("tools")
        .withIndex("by_key", (q) => q.eq("key", tool.key))
        .unique(),
    );

    if (current) {
      existing += 1;
      continue;
    }

    await toolingDb.insert("tools", {
      key: tool.key,
      name: tool.name,
      description: tool.description,
      category: tool.category,
      spec: JSON.stringify(tool),
      enabled: true,
      createdAt: now,
      updatedAt: now,
    });
    inserted += 1;
  }

  return {
    inserted,
    existing,
    keys: defaultTools.map((tool) => tool.key),
  };
}

async function addDefaultAssignmentsForWorkflow(
  ctx: MutationCtx,
  workflowId: string,
): Promise<number> {
  const toolingDb = db(ctx);
  const tools = (await toolingDb.query("tools").order("asc").take(100)) as unknown[];
  const enabledTools = sortByKeyAndName(
    tools.map((tool) => tool as ToolRecord).filter((tool) => tool.enabled),
  );
  const now = Date.now();
  let created = 0;

  for (const [index, tool] of enabledTools.entries()) {
    for (const role of ["planner", "executor"] as const) {
      await toolingDb.insert("toolAssignments", {
        workflowId,
        toolId: tool._id,
        role,
        enabled: true,
        priority: index,
        notes: null,
        createdAt: now,
        updatedAt: now,
      });
      created += 1;
    }
  }

  return created;
}

async function loadScope(ctx: QueryCtx, workflowId: string): Promise<ToolingScope> {
  const toolingDb = db(ctx);
  if (!workflowId.trim()) {
    return {
      workflow: null,
      assignments: [],
      workspaces: [],
      foldersByWorkspace: {},
    };
  }

  const workflow = asWorkflow(await toolingDb.get(workflowId));
  if (!workflow) {
    return {
      workflow: null,
      assignments: [],
      workspaces: [],
      foldersByWorkspace: {},
    };
  }

  const assignments = (await toolingDb
    .query("toolAssignments")
    .withIndex("by_workflowId", (q) => q.eq("workflowId", workflowId))
    .order("asc")
    .take(100)) as unknown[];

  const workspaces = (await toolingDb
    .query("workspaces")
    .withIndex("by_workflowId", (q) => q.eq("workflowId", workflowId))
    .order("asc")
    .take(50)) as unknown[];

  const workspaceRecords = sortByName(
    workspaces.map(asWorkspace).filter(Boolean) as WorkspaceRecord[],
  );
  const foldersByWorkspace: Record<string, WorkspaceFolderRecord[]> = {};

  for (const workspace of workspaceRecords) {
    const folders = (await toolingDb
      .query("workspaceFolders")
      .withIndex("by_workspaceId", (q) => q.eq("workspaceId", workspace._id))
      .order("asc")
      .take(200)) as unknown[];

    foldersByWorkspace[workspace._id] = (
      folders.map(asWorkspaceFolder).filter(Boolean) as WorkspaceFolderRecord[]
    ).sort((left, right) => left.path.localeCompare(right.path));
  }

  return {
    workflow,
    assignments: assignments.map(asAssignment),
    workspaces: workspaceRecords,
    foldersByWorkspace,
  };
}

async function deleteAssignmentsByWorkflow(
  ctx: MutationCtx,
  workflowId: string,
): Promise<number> {
  const toolingDb = db(ctx);
  let deleted = 0;

  while (true) {
    const batch = (await toolingDb
      .query("toolAssignments")
      .withIndex("by_workflowId", (q) => q.eq("workflowId", workflowId))
      .take(50)) as unknown[];

    if (batch.length === 0) {
      return deleted;
    }

    for (const item of batch) {
      const assignment = asAssignment(item);
      await toolingDb.delete(assignment._id);
      deleted += 1;
    }
  }
}

async function deleteAssignmentsByTool(
  ctx: MutationCtx,
  toolId: string,
): Promise<number> {
  const toolingDb = db(ctx);
  let deleted = 0;

  while (true) {
    const batch = (await toolingDb
      .query("toolAssignments")
      .withIndex("by_toolId", (q) => q.eq("toolId", toolId))
      .take(50)) as unknown[];

    if (batch.length === 0) {
      return deleted;
    }

    for (const item of batch) {
      const assignment = asAssignment(item);
      await toolingDb.delete(assignment._id);
      deleted += 1;
    }
  }
}

async function deleteFoldersByWorkspace(
  ctx: MutationCtx,
  workspaceId: string,
): Promise<number> {
  const toolingDb = db(ctx);
  let deleted = 0;

  while (true) {
    const batch = (await toolingDb
      .query("workspaceFolders")
      .withIndex("by_workspaceId", (q) => q.eq("workspaceId", workspaceId))
      .take(50)) as unknown[];

    if (batch.length === 0) {
      return deleted;
    }

    for (const item of batch) {
      const folder = asWorkspaceFolder(item);
      if (!folder) {
        continue;
      }

      await toolingDb.delete(folder._id);
      deleted += 1;
    }
  }
}

async function deleteWorkspacesByWorkflow(
  ctx: MutationCtx,
  workflowId: string,
): Promise<{ deletedWorkspaces: number; deletedFolders: number }> {
  const toolingDb = db(ctx);
  let deletedWorkspaces = 0;
  let deletedFolders = 0;

  while (true) {
    const batch = (await toolingDb
      .query("workspaces")
      .withIndex("by_workflowId", (q) => q.eq("workflowId", workflowId))
      .take(25)) as unknown[];

    if (batch.length === 0) {
      return { deletedWorkspaces, deletedFolders };
    }

    for (const item of batch) {
      const workspace = asWorkspace(item);
      if (!workspace) {
        continue;
      }

      deletedFolders += await deleteFoldersByWorkspace(ctx, workspace._id);
      await toolingDb.delete(workspace._id);
      deletedWorkspaces += 1;
    }
  }
}

export const listWorkflows = query({
  args: {},
  handler: async (ctx): Promise<WorkflowRecord[]> => {
    const workflows = (await db(ctx)
      .query("workflows")
      .order("asc")
      .take(100)) as unknown[];
    return sortByKeyAndName(workflows.map((workflow) => workflow as WorkflowRecord));
  },
});

export const listTools = query({
  args: {},
  handler: async (ctx): Promise<ToolRecord[]> => {
    const tools = (await db(ctx).query("tools").order("asc").take(100)) as unknown[];
    return sortByKeyAndName(tools.map((tool) => tool as ToolRecord));
  },
});

export const listMcpServers = query({
  args: {},
  handler: async (ctx): Promise<McpServerRecord[]> => {
    const servers = (await db(ctx)
      .query("mcpServers")
      .order("asc")
      .take(100)) as unknown[];
    return sortByKeyAndName(
      servers.map((server) => server as McpServerRecord),
    );
  },
});

export const getWorkflowTooling = query({
  args: { workflowId: v.string() },
  handler: async (
    ctx,
    { workflowId },
  ): Promise<ToolingScope & { roles: Record<ToolingRole, ToolAssignmentRecord[]> }> => {
    const scope = await loadScope(ctx, workflowId);
    const roles: Record<ToolingRole, ToolAssignmentRecord[]> = {
      planner: [],
      executor: [],
    };

    for (const assignment of scope.assignments) {
      roles[assignment.role].push(assignment);
    }

    return { ...scope, roles };
  },
});

export const upsertWorkflow = mutation({
  args: {
    workflowId: v.optional(v.string()),
    workflow: workflowInputValidator,
  },
  handler: async (
    ctx,
    { workflowId, workflow },
  ): Promise<{
    workflowId: string;
    workflow: WorkflowRecord;
    defaultToolCount: number;
    defaultAssignmentCount: number;
  }> => {
    const toolingDb = db(ctx);
    const normalized = normalizeWorkflowInput(workflow);
    const now = Date.now();

    const existingByKey = asWorkflow(
      await toolingDb
        .query("workflows")
        .withIndex("by_key", (q) => q.eq("key", normalized.key))
        .unique(),
    );

    if (workflowId !== undefined) {
      const existing = asWorkflow(await toolingDb.get(workflowId));
      if (!existing) {
        throw new Error("Workflow not found");
      }

      if (existingByKey && existingByKey._id !== workflowId) {
        throw new Error("Another workflow already uses that key");
      }

      await toolingDb.patch(workflowId, {
        ...normalized,
        description: normalized.description ?? null,
        updatedAt: now,
      });
      const savedWorkflow = asWorkflow(await toolingDb.get(workflowId));
      if (!savedWorkflow) {
        throw new Error("Workflow not found after update");
      }

      return {
        workflowId,
        workflow: savedWorkflow,
        defaultToolCount: 0,
        defaultAssignmentCount: 0,
      };
    }

    if (existingByKey) {
      await toolingDb.patch(existingByKey._id, {
        ...normalized,
        description: normalized.description ?? null,
        updatedAt: now,
      });
      const savedWorkflow = asWorkflow(await toolingDb.get(existingByKey._id));
      if (!savedWorkflow) {
        throw new Error("Workflow not found after update");
      }

      return {
        workflowId: existingByKey._id,
        workflow: savedWorkflow,
        defaultToolCount: 0,
        defaultAssignmentCount: 0,
      };
    }

    const createdId = await toolingDb.insert("workflows", {
      ...normalized,
      description: normalized.description ?? null,
      createdAt: now,
      updatedAt: now,
    });
    const defaultTools = await ensureDefaultTools(ctx);
    const defaultAssignmentCount = await addDefaultAssignmentsForWorkflow(ctx, createdId);
    const savedWorkflow = asWorkflow(await toolingDb.get(createdId));
    if (!savedWorkflow) {
      throw new Error("Workflow not found after creation");
    }

    return {
      workflowId: createdId,
      workflow: savedWorkflow,
      defaultToolCount: defaultTools.inserted + defaultTools.existing,
      defaultAssignmentCount,
    };
  },
});

export const deleteWorkflow = mutation({
  args: { workflowId: v.string() },
  handler: async (
    ctx,
    { workflowId },
  ): Promise<{
    workflowId: string;
    deletedAssignments: number;
    deletedWorkspaces: number;
    deletedFolders: number;
  }> => {
    const toolingDb = db(ctx);
    const workflow = asWorkflow(await toolingDb.get(workflowId));
    if (!workflow) {
      throw new Error("Workflow not found");
    }

    const deletedAssignments = await deleteAssignmentsByWorkflow(ctx, workflowId);
    const { deletedWorkspaces, deletedFolders } = await deleteWorkspacesByWorkflow(
      ctx,
      workflowId,
    );
    await toolingDb.delete(workflowId);
    return { workflowId, deletedAssignments, deletedWorkspaces, deletedFolders };
  },
});

export const upsertWorkspace = mutation({
  args: {
    workspaceId: v.optional(v.string()),
    workspace: workspaceInputValidator,
  },
  handler: async (
    ctx,
    { workspaceId, workspace },
  ): Promise<{ workspaceId: string }> => {
    const toolingDb = db(ctx);
    const normalized = normalizeWorkspaceInput(workspace);
    const now = Date.now();

    if (!(await toolingDb.get(normalized.workflowId))) {
      throw new Error("Workflow not found");
    }

    if (workspaceId !== undefined) {
      const existing = asWorkspace(await toolingDb.get(workspaceId));
      if (!existing) {
        throw new Error("Workspace not found");
      }

      await toolingDb.patch(workspaceId, {
        ...normalized,
        description: normalized.description ?? null,
        updatedAt: now,
      });
      return { workspaceId };
    }

    const createdId = await toolingDb.insert("workspaces", {
      ...normalized,
      description: normalized.description ?? null,
      createdAt: now,
      updatedAt: now,
    });
    return { workspaceId: createdId };
  },
});

export const deleteWorkspace = mutation({
  args: { workspaceId: v.string() },
  handler: async (
    ctx,
    { workspaceId },
  ): Promise<{ workspaceId: string; deletedFolders: number }> => {
    const toolingDb = db(ctx);
    const workspace = asWorkspace(await toolingDb.get(workspaceId));
    if (!workspace) {
      throw new Error("Workspace not found");
    }

    const deletedFolders = await deleteFoldersByWorkspace(ctx, workspaceId);
    await toolingDb.delete(workspaceId);
    return { workspaceId, deletedFolders };
  },
});

export const upsertWorkspaceFolder = mutation({
  args: {
    folderId: v.optional(v.string()),
    folder: workspaceFolderInputValidator,
  },
  handler: async (
    ctx,
    { folderId, folder },
  ): Promise<{ folderId: string }> => {
    const toolingDb = db(ctx);
    const normalized = normalizeWorkspaceFolderInput(folder);
    const now = Date.now();

    if (!(await toolingDb.get(normalized.workspaceId))) {
      throw new Error("Workspace not found");
    }

    const existingByPath = asWorkspaceFolder(
      await toolingDb
        .query("workspaceFolders")
        .withIndex("by_workspaceId_and_path", (q) =>
          q.eq("workspaceId", normalized.workspaceId).eq("path", normalized.path),
        )
        .unique(),
    );

    if (folderId !== undefined) {
      const existing = asWorkspaceFolder(await toolingDb.get(folderId));
      if (!existing) {
        throw new Error("Workspace folder not found");
      }

      if (existingByPath && existingByPath._id !== folderId) {
        throw new Error("That folder is already attached to this workspace");
      }

      await toolingDb.patch(folderId, {
        ...normalized,
        label: normalized.label ?? null,
        updatedAt: now,
      });
      return { folderId };
    }

    if (existingByPath) {
      await toolingDb.patch(existingByPath._id, {
        ...normalized,
        label: normalized.label ?? null,
        updatedAt: now,
      });
      return { folderId: existingByPath._id };
    }

    const createdId = await toolingDb.insert("workspaceFolders", {
      ...normalized,
      label: normalized.label ?? null,
      createdAt: now,
      updatedAt: now,
    });
    return { folderId: createdId };
  },
});

export const deleteWorkspaceFolder = mutation({
  args: { folderId: v.string() },
  handler: async (ctx, { folderId }): Promise<{ folderId: string }> => {
    const toolingDb = db(ctx);
    const folder = asWorkspaceFolder(await toolingDb.get(folderId));
    if (!folder) {
      throw new Error("Workspace folder not found");
    }

    await toolingDb.delete(folderId);
    return { folderId };
  },
});

export const upsertTool = mutation({
  args: {
    toolId: v.optional(v.string()),
    tool: toolInputValidator,
  },
  handler: async (ctx, { toolId, tool }): Promise<{ toolId: string }> => {
    const toolingDb = db(ctx);
    const normalized = normalizeToolInput(tool);
    const now = Date.now();

    const existingByKey = asTool(
      await toolingDb
        .query("tools")
        .withIndex("by_key", (q) => q.eq("key", normalized.key))
        .unique(),
    );

    if (toolId !== undefined) {
      const existing = asTool(await toolingDb.get(toolId));
      if (!existing) {
        throw new Error("Tool not found");
      }

      if (existingByKey && existingByKey._id !== toolId) {
        throw new Error("Another tool already uses that key");
      }

      await toolingDb.patch(toolId, {
        ...normalized,
        description: normalized.description ?? null,
        category: normalized.category ?? null,
        spec: normalized.spec ?? null,
        updatedAt: now,
      });
      return { toolId };
    }

    if (existingByKey) {
      await toolingDb.patch(existingByKey._id, {
        ...normalized,
        description: normalized.description ?? null,
        category: normalized.category ?? null,
        spec: normalized.spec ?? null,
        updatedAt: now,
      });
      return { toolId: existingByKey._id };
    }

    const createdId = await toolingDb.insert("tools", {
      ...normalized,
      description: normalized.description ?? null,
      category: normalized.category ?? null,
      spec: normalized.spec ?? null,
      createdAt: now,
      updatedAt: now,
    });
    return { toolId: createdId };
  },
});

export const deleteTool = mutation({
  args: { toolId: v.string() },
  handler: async (
    ctx,
    { toolId },
  ): Promise<{ toolId: string; deletedAssignments: number }> => {
    const toolingDb = db(ctx);
    const tool = asTool(await toolingDb.get(toolId));
    if (!tool) {
      throw new Error("Tool not found");
    }

    const deletedAssignments = await deleteAssignmentsByTool(ctx, toolId);
    await toolingDb.delete(toolId);
    return { toolId, deletedAssignments };
  },
});

export const upsertMcpServer = mutation({
  args: {
    serverId: v.optional(v.string()),
    server: mcpServerInputValidator,
  },
  handler: async (
    ctx,
    { serverId, server },
  ): Promise<{ serverId: string }> => {
    const toolingDb = db(ctx);
    const normalized = normalizeMcpServerInput(server);
    const now = Date.now();

    const existingByKey = asMcpServer(
      await toolingDb
        .query("mcpServers")
        .withIndex("by_key", (q) => q.eq("key", normalized.key))
        .unique(),
    );

    if (serverId !== undefined) {
      const existing = asMcpServer(await toolingDb.get(serverId));
      if (!existing) {
        throw new Error("MCP server not found");
      }

      if (existingByKey && existingByKey._id !== serverId) {
        throw new Error("Another MCP server already uses that key");
      }

      await toolingDb.patch(serverId, {
        ...normalized,
        description: normalized.description ?? null,
        command: normalized.command ?? null,
        url: normalized.url ?? null,
        envJson: normalized.envJson ?? null,
        updatedAt: now,
      });
      return { serverId };
    }

    if (existingByKey) {
      await toolingDb.patch(existingByKey._id, {
        ...normalized,
        description: normalized.description ?? null,
        command: normalized.command ?? null,
        url: normalized.url ?? null,
        envJson: normalized.envJson ?? null,
        updatedAt: now,
      });
      return { serverId: existingByKey._id };
    }

    const createdId = await toolingDb.insert("mcpServers", {
      ...normalized,
      description: normalized.description ?? null,
      command: normalized.command ?? null,
      url: normalized.url ?? null,
      envJson: normalized.envJson ?? null,
      createdAt: now,
      updatedAt: now,
    });
    return { serverId: createdId };
  },
});

export const deleteMcpServer = mutation({
  args: { serverId: v.string() },
  handler: async (ctx, { serverId }): Promise<{ serverId: string }> => {
    const toolingDb = db(ctx);
    const server = asMcpServer(await toolingDb.get(serverId));
    if (!server) {
      throw new Error("MCP server not found");
    }

    await toolingDb.delete(serverId);
    return { serverId };
  },
});

export const upsertToolAssignment = mutation({
  args: { assignment: toolAssignmentInputValidator },
  handler: async (
    ctx,
    { assignment },
  ): Promise<{ assignmentId: string }> => {
    const toolingDb = db(ctx);
    const normalized = normalizeAssignmentInput(assignment);
    const now = Date.now();

    if (!(await toolingDb.get(normalized.workflowId))) {
      throw new Error("Workflow not found");
    }
    if (!(await toolingDb.get(normalized.toolId))) {
      throw new Error("Tool not found");
    }

    const existing = asAssignment(
      await toolingDb
        .query("toolAssignments")
        .withIndex("by_workflowId_and_toolId_and_role", (q) =>
          q
            .eq("workflowId", normalized.workflowId)
            .eq("toolId", normalized.toolId)
            .eq("role", normalized.role),
        )
        .unique(),
    );

    if (existing) {
      await toolingDb.patch(existing._id, {
        ...normalized,
        notes: normalized.notes ?? null,
        updatedAt: now,
      });
      return { assignmentId: existing._id };
    }

    const assignmentId = await toolingDb.insert("toolAssignments", {
      ...normalized,
      notes: normalized.notes ?? null,
      createdAt: now,
      updatedAt: now,
    });
    return { assignmentId };
  },
});

export const deleteToolAssignment = mutation({
  args: { assignmentId: v.string() },
  handler: async (ctx, { assignmentId }): Promise<{ assignmentId: string }> => {
    const toolingDb = db(ctx);
    const assignment = asAssignment(await toolingDb.get(assignmentId));
    if (!assignment) {
      throw new Error("Tool assignment not found");
    }

    await toolingDb.delete(assignmentId);
    return { assignmentId };
  },
});

export const cleanupToolingByKeyPrefix = internalMutation({
  args: { keyPrefix: v.string() },
  handler: async (
    ctx,
    { keyPrefix },
  ): Promise<{
    deletedWorkflows: number;
    deletedTools: number;
    deletedMcpServers: number;
    deletedAssignments: number;
    deletedWorkspaces: number;
    deletedFolders: number;
  }> => {
    const normalizedPrefix = keyPrefix.trim().toLowerCase();
    if (!normalizedPrefix) {
      throw new Error("keyPrefix is required");
    }

    const toolingDb = db(ctx);
    const workflows = (await toolingDb.query("workflows").order("asc").take(100)) as unknown[];
    const tools = (await toolingDb.query("tools").order("asc").take(200)) as unknown[];
    const mcpServers = (await toolingDb
      .query("mcpServers")
      .order("asc")
      .take(200)) as unknown[];

    let deletedWorkflows = 0;
    let deletedTools = 0;
    let deletedMcpServers = 0;
    let deletedAssignments = 0;
    let deletedWorkspaces = 0;
    let deletedFolders = 0;

    for (const item of workflows) {
      const workflow = asWorkflow(item);
      if (!workflow || !workflow.key.startsWith(normalizedPrefix)) {
        continue;
      }

      deletedAssignments += await deleteAssignmentsByWorkflow(ctx, workflow._id);
      const workspaceCleanup = await deleteWorkspacesByWorkflow(ctx, workflow._id);
      deletedWorkspaces += workspaceCleanup.deletedWorkspaces;
      deletedFolders += workspaceCleanup.deletedFolders;
      await toolingDb.delete(workflow._id);
      deletedWorkflows += 1;
    }

    for (const item of tools) {
      const tool = asTool(item);
      if (!tool || !tool.key.startsWith(normalizedPrefix)) {
        continue;
      }

      deletedAssignments += await deleteAssignmentsByTool(ctx, tool._id);
      await toolingDb.delete(tool._id);
      deletedTools += 1;
    }

    for (const item of mcpServers) {
      const server = asMcpServer(item);
      if (!server || !server.key.startsWith(normalizedPrefix)) {
        continue;
      }

      await toolingDb.delete(server._id);
      deletedMcpServers += 1;
    }

    return {
      deletedWorkflows,
      deletedTools,
      deletedMcpServers,
      deletedAssignments,
      deletedWorkspaces,
      deletedFolders,
    };
  },
});
