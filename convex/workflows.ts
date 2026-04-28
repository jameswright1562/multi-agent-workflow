import OpenAI from "openai";
import { v } from "convex/values";
import {
  buildMockExecutionResponse,
  buildMockPlanningResponse,
  isMockProvider,
} from "./mockProviders";
import { isCodexProvider } from "./providerCredentials";
import { getDefaultToolCatalog } from "./tools";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import type { ActionCtx, MutationCtx, QueryCtx } from "./_generated/server";
import {
  action,
  internalMutation,
  internalQuery,
  mutation,
  query,
} from "./_generated/server";
import type { ToolCallInput, ToolCallResult } from "./workflowToolRunner";

type WorkflowId = string;
type WorkflowPhase = "planning" | "execution";
type WorkflowDraftStatus =
  | "draft"
  | "planning"
  | "planned"
  | "ready_for_execution"
  | "executing"
  | "completed"
  | "error";
type WorkflowRunStatus = "running" | "completed" | "error";

type ResponseToolParameter = {
  type: "string" | "number" | "boolean";
  description?: string;
  default?: string | number | boolean;
};

type ResponseToolSpec = {
  type: "object";
  properties: Record<string, ResponseToolParameter>;
  required?: string[];
};

type ResponseToolDefinition = {
  type: "function";
  name: string;
  description: string;
  parameters: ResponseToolSpec;
};

type ResponseFunctionToolCall = {
  type?: string;
  call_id?: string;
  id?: string;
  name?: string;
  arguments?: string | Record<string, unknown>;
};

type ResponseWithToolCalls = {
  id?: string | null;
  output?: ResponseFunctionToolCall[];
  output_text?: string;
};

type PlanningToolLoopRequest = Record<string, unknown>;

type ToolRecord = {
  _id: string;
  key: string;
  name: string;
  description: string | null;
  spec: string | null;
  enabled: boolean;
};

type ToolAssignmentRecord = {
  workflowId: string;
  toolId: string;
  role: "planner" | "executor";
  enabled: boolean;
  priority: number;
};

type ToolingWorkflowRecord = {
  _id: string;
  active: boolean;
};

type WorkflowSelectionInput = {
  providerId: Id<"providers">;
  modelId: Id<"models">;
};

type WorkflowSelectionSnapshot = {
  providerId: Id<"providers">;
  providerName: string;
  providerSlug: string;
  providerBaseUrl: string;
  modelId: Id<"models">;
  modelName: string;
  modelKey: string;
};

type WorkflowDraftRecord = {
  _id: WorkflowId;
  _creationTime: number;
  task: string;
  workspaceName?: string | null;
  workspacePath?: string | null;
  status: WorkflowDraftStatus;
  planningSelection: WorkflowSelectionSnapshot | null;
  executionSelection: WorkflowSelectionSnapshot | null;
  planningRunId: WorkflowId | null;
  executionRunId: WorkflowId | null;
  planningOutput: string | null;
  planningThinking: string | null;
  planningSummary: string | null;
  executionOutput: string | null;
  executionThinking: string | null;
  executionSummary: string | null;
  planRequestedAt: number | null;
  planCompletedAt: number | null;
  executionRequestedAt: number | null;
  executionCompletedAt: number | null;
  lastError: string | null;
  updatedAt: number;
};

type WorkflowRunRecord = {
  _id: WorkflowId;
  _creationTime: number;
  workflowDraftId: WorkflowId;
  phase: WorkflowPhase;
  status: WorkflowRunStatus;
  providerId: string;
  providerName: string;
  providerSlug: string;
  providerBaseUrl: string;
  modelId: string;
  modelName: string;
  modelKey: string;
  input: string;
  output: string | null;
  thinking: string | null;
  summary: string | null;
  lastError: string | null;
  startedAt: number;
  completedAt: number | null;
  updatedAt: number;
};

type WorkflowProviderDoc = {
  _id: Id<"providers">;
  name: string;
  slug: string;
  baseUrl: string;
  apiKey: string;
};

type WorkflowModelDoc = {
  _id: Id<"models">;
  name: string;
  modelKey: string;
  providerId: Id<"providers">;
};

type WorkflowSelectionRuntime = {
  snapshot: WorkflowSelectionSnapshot;
  provider: WorkflowProviderDoc;
  model: WorkflowModelDoc;
};

type WorkflowRuntime = {
  draft: WorkflowDraftRecord;
  planningSelection: WorkflowSelectionRuntime;
  executionSelection: WorkflowSelectionRuntime | null;
};

const workflowSelectionInputValidator = v.object({
  providerId: v.id("providers"),
  modelId: v.id("models"),
});

const nullableWorkflowSelectionInputValidator = v.union(
  v.null(),
  workflowSelectionInputValidator,
);
const nullableStringInputValidator = v.union(v.string(), v.null());

const workflowPhaseValidator = v.union(
  v.literal("planning"),
  v.literal("execution"),
);

const workflowInternal = internal as any;

function getDb(ctx: QueryCtx | MutationCtx) {
  return ctx.db as any;
}

function cleanModelText(text: string) {
  const trimmed = text.trim();
  const fencedMatch = trimmed.match(/^```(?:markdown|md|text)?\s*\n([\s\S]*?)\n```$/i);
  if (fencedMatch?.[1]) {
    return fencedMatch[1].trim();
  }

  return trimmed;
}

function summarizeModelText(text: string) {
  const cleaned = cleanModelText(text);
  const lines = cleaned
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  return (lines[0] ?? cleaned).slice(0, 220);
}

function appendThinkingLine(existing: string | null, line: string) {
  const nextLine = line.trim();
  if (!nextLine) {
    return existing;
  }
  if (!existing) {
    return `- ${nextLine}`;
  }
  return `${existing}\n- ${nextLine}`;
}

async function resolveProviderTokenForWorkflow(
  ctx: ActionCtx,
  provider: WorkflowProviderDoc,
) {
  if (!isCodexProvider(provider)) {
    const apiKey = provider.apiKey.trim();
    if (!apiKey) {
      throw new Error(`${provider.name} is missing an API key.`);
    }
    return apiKey;
  }

  const auth = await ctx.runAction(
    internal.providerAuth.resolveProviderAccessToken,
    { providerId: provider._id },
  );
  return auth.token;
}

function normalizeResponseToolName(value: string) {
  return value
    .trim()
    .replace(/[^A-Za-z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 64);
}

function defaultToolToResponseTool(tool: ReturnType<typeof getDefaultToolCatalog>[number]): ResponseToolDefinition {
  return {
    type: "function",
    name: normalizeResponseToolName(tool.key),
    description: tool.description,
    parameters: {
      type: "object",
      properties: tool.schema.properties,
      required: tool.schema.required,
    },
  };
}

function toolRecordToResponseTool(tool: ToolRecord): ResponseToolDefinition | null {
  if (!tool.enabled) {
    return null;
  }

  const fallback = getDefaultToolCatalog().find(
    (defaultTool) => defaultTool.key === tool.key,
  );

  if (!tool.spec) {
    return fallback
      ? defaultToolToResponseTool(fallback)
      : {
          type: "function",
          name: normalizeResponseToolName(tool.key),
          description: tool.description ?? tool.name,
          parameters: { type: "object", properties: {}, required: [] },
        };
  }

  try {
    const parsed = JSON.parse(tool.spec) as {
      key?: string;
      description?: string;
      schema?: ResponseToolSpec;
    };
    const name = normalizeResponseToolName(parsed.key ?? tool.key);
    if (!name || parsed.schema?.type !== "object") {
      return fallback ? defaultToolToResponseTool(fallback) : null;
    }

    return {
      type: "function",
      name,
      description: parsed.description ?? tool.description ?? tool.name,
      parameters: {
        type: "object",
        properties: parsed.schema.properties ?? {},
        required: parsed.schema.required ?? [],
      },
    };
  } catch {
    return fallback ? defaultToolToResponseTool(fallback) : null;
  }
}

function extractResponseFunctionToolCalls(
  response: ResponseWithToolCalls,
): ToolCallInput[] {
  return (response.output ?? [])
    .filter((item) => item.type === "function_call")
    .map((item) => ({
      callId: item.call_id || item.id || "",
      name: item.name || "",
      arguments:
        typeof item.arguments === "string"
          ? item.arguments
          : JSON.stringify(item.arguments ?? {}),
    }))
    .filter((item) => item.callId.length > 0 && item.name.length > 0);
}

function buildFunctionToolResultInput(results: ToolCallResult[]) {
  return results.map((result) => ({
    type: "function_call_output" as const,
    call_id: result.callId,
    output: result.output,
  }));
}

export async function resolvePlanningResponseWithToolCalls(args: {
  initialRequest: PlanningToolLoopRequest;
  createResponse: (
    request: PlanningToolLoopRequest,
  ) => Promise<ResponseWithToolCalls>;
  executeToolCalls: (calls: ToolCallInput[]) => Promise<ToolCallResult[]>;
  maxRounds?: number;
}) {
  const maxRounds = args.maxRounds ?? 8;
  let response = await args.createResponse(args.initialRequest);
  let toolCallsExecuted = 0;

  for (let round = 0; round < maxRounds; round += 1) {
    const toolCalls = extractResponseFunctionToolCalls(response);
    if (toolCalls.length === 0) {
      return {
        outputText: response.output_text ?? "",
        responseId: response.id ?? null,
        toolCallsExecuted,
      };
    }

    if (!response.id) {
      throw new Error("Planner response is missing an id for tool continuation.");
    }

    const toolResults = await args.executeToolCalls(toolCalls);
    toolCallsExecuted += toolResults.length;
    response = await args.createResponse({
      previous_response_id: response.id,
      input: buildFunctionToolResultInput(toolResults),
    });
  }

  throw new Error("Planner exceeded the tool execution limit.");
}

function normalizeOptionalText(value: string | null | undefined) {
  const trimmed = value?.trim() ?? "";
  return trimmed.length > 0 ? trimmed : null;
}

function buildWorkspaceContext(
  draft: Pick<WorkflowDraftRecord, "workspaceName" | "workspacePath">,
) {
  const workspaceName = normalizeOptionalText(draft.workspaceName);
  const workspacePath = normalizeOptionalText(draft.workspacePath);

  if (!workspaceName && !workspacePath) {
    return "";
  }

  const lines = [
    "",
    "Workspace context:",
    `- Name: ${workspaceName ?? "Unlabeled workspace"}`,
    `- Folder: ${workspacePath ?? "Folder selected in the browser"}`,
  ];

  if (workspacePath) {
    lines.push(
      "",
      "You have direct filesystem access to this workspace via the tools provided.",
      "You MUST use these tools to explore the workspace before writing your plan.",
      "Start by using 'glob' to discover the project structure, then use 'read' to examine key files (README, config files, source entry points).",
      "Use 'grep' to search for patterns relevant to the task.",
      "Base your plan on what you actually find — do NOT guess or make assumptions about the codebase.",
    );
  } else {
    lines.push(
      "Treat this as the working folder for the task.",
    );
  }

  return lines.join("\n");
}

function computeDraftStatus(
  draft: Pick<
    WorkflowDraftRecord,
    | "lastError"
    | "planningOutput"
    | "planningSelection"
    | "executionSelection"
    | "planRequestedAt"
    | "planCompletedAt"
    | "executionRequestedAt"
    | "executionCompletedAt"
  >,
): WorkflowDraftStatus {
  if (draft.lastError) {
    return "error";
  }

  if (draft.executionCompletedAt !== null) {
    return "completed";
  }

  if (draft.executionRequestedAt !== null) {
    return "executing";
  }

  if (draft.planRequestedAt !== null && draft.planCompletedAt === null) {
    return "planning";
  }

  if (draft.planCompletedAt !== null) {
    return draft.executionSelection ? "ready_for_execution" : "planned";
  }

  return "draft";
}

function toSelectionSnapshot(
  provider: WorkflowProviderDoc,
  model: WorkflowModelDoc,
): WorkflowSelectionSnapshot {
  return {
    providerId: provider._id,
    providerName: provider.name,
    providerSlug: provider.slug,
    providerBaseUrl: provider.baseUrl,
    modelId: model._id,
    modelName: model.name,
    modelKey: model.modelKey,
  };
}

function selectionSnapshotsEqual(
  left: WorkflowSelectionSnapshot | null,
  right: WorkflowSelectionSnapshot | null,
) {
  if (left === right) {
    return true;
  }

  if (!left || !right) {
    return left === right;
  }

  return (
    left.providerId === right.providerId &&
    left.providerName === right.providerName &&
    left.providerSlug === right.providerSlug &&
    left.providerBaseUrl === right.providerBaseUrl &&
    left.modelId === right.modelId &&
    left.modelName === right.modelName &&
    left.modelKey === right.modelKey
  );
}

async function loadSelection(
  ctx: QueryCtx | MutationCtx,
  selection: WorkflowSelectionInput | null | undefined,
  label: string,
): Promise<WorkflowSelectionRuntime | null> {
  if (!selection) {
    return null;
  }

  const db = getDb(ctx);
  const provider = (await db.get(selection.providerId)) as WorkflowProviderDoc | null;
  if (!provider) {
    throw new Error(`${label} provider not found`);
  }

  const model = (await db.get(selection.modelId)) as WorkflowModelDoc | null;
  if (!model) {
    throw new Error(`${label} model not found`);
  }

  if (model.providerId !== provider._id) {
    throw new Error(`${label} model must belong to the selected provider`);
  }

  return {
    snapshot: toSelectionSnapshot(provider, model),
    provider,
    model,
  };
}

async function loadWorkflowDraft(
  ctx: QueryCtx | MutationCtx,
  draftId: WorkflowId,
): Promise<WorkflowDraftRecord | null> {
  return (await getDb(ctx).get(draftId)) as WorkflowDraftRecord | null;
}

async function patchWorkflowDraft(
  ctx: MutationCtx,
  draftId: WorkflowId,
  patch: Partial<WorkflowDraftRecord>,
) {
  const db = getDb(ctx);
  const existing = (await db.get(draftId)) as WorkflowDraftRecord | null;
  if (!existing) {
    throw new Error("Workflow draft not found");
  }

  const merged: WorkflowDraftRecord = {
    ...existing,
    ...patch,
    _id: existing._id,
    _creationTime: existing._creationTime,
  };

  merged.status = computeDraftStatus(merged);
  merged.updatedAt = Date.now();

  await db.patch(draftId, {
    ...patch,
    status: merged.status,
    updatedAt: merged.updatedAt,
  });

  return (await db.get(draftId)) as WorkflowDraftRecord;
}

async function createWorkflowDraftRecord(
  ctx: MutationCtx,
  args: {
    task: string;
    workspaceName?: string | null;
    workspacePath?: string | null;
    planningSelection?: WorkflowSelectionInput | null;
    executionSelection?: WorkflowSelectionInput | null;
  },
): Promise<WorkflowDraftRecord> {
  const db = getDb(ctx);
  const now = Date.now();
  const planningSelection = await loadSelection(
    ctx,
    args.planningSelection,
    "Planning",
  );
  const executionSelection = await loadSelection(
    ctx,
    args.executionSelection,
    "Execution",
  );

  const draftId = await db.insert("workflowDrafts", {
    task: args.task.trim(),
    workspaceName: normalizeOptionalText(args.workspaceName),
    workspacePath: normalizeOptionalText(args.workspacePath),
    status: "draft" as WorkflowDraftStatus,
    planningSelection: planningSelection?.snapshot ?? null,
    executionSelection: executionSelection?.snapshot ?? null,
    planningRunId: null,
    executionRunId: null,
    planningOutput: null,
    planningThinking: null,
    planningSummary: null,
    executionOutput: null,
    executionThinking: null,
    executionSummary: null,
    planRequestedAt: null,
    planCompletedAt: null,
    executionRequestedAt: null,
    executionCompletedAt: null,
    lastError: null,
    updatedAt: now,
  });

  const draft = (await db.get(draftId)) as WorkflowDraftRecord | null;
  if (!draft) {
    throw new Error("Workflow draft was not created");
  }

  return draft;
}

async function updateWorkflowDraftRecord(
  ctx: MutationCtx,
  args: {
    draftId: WorkflowId;
    task?: string;
    workspaceName?: string | null;
    workspacePath?: string | null;
    planningSelection?: WorkflowSelectionInput | null;
    executionSelection?: WorkflowSelectionInput | null;
  },
): Promise<WorkflowDraftRecord> {
  const db = getDb(ctx);
  const existing = (await db.get(args.draftId)) as WorkflowDraftRecord | null;
  if (!existing) {
    throw new Error("Workflow draft not found");
  }

  const nextPatch: Partial<WorkflowDraftRecord> = {};
  let planningSelectionChanged = false;
  let executionSelectionChanged = false;

  if (args.task !== undefined) {
    const nextTask = args.task.trim();
    if (nextTask !== existing.task) {
      nextPatch.task = nextTask;
      planningSelectionChanged = true;
      executionSelectionChanged = true;
    }
  }

  if (args.workspaceName !== undefined) {
    nextPatch.workspaceName = normalizeOptionalText(args.workspaceName);
  }

  if (args.workspacePath !== undefined) {
    nextPatch.workspacePath = normalizeOptionalText(args.workspacePath);
  }

  if (args.planningSelection !== undefined) {
    const planningSelection = await loadSelection(
      ctx,
      args.planningSelection,
      "Planning",
    );
    const planningSnapshot = planningSelection?.snapshot ?? null;
    const current = existing.planningSelection;
    const hasChanged = !selectionSnapshotsEqual(current, planningSnapshot);

    if (hasChanged) {
      nextPatch.planningSelection = planningSnapshot;
      planningSelectionChanged = true;
    }
  }

  if (args.executionSelection !== undefined) {
    const executionSelection = await loadSelection(
      ctx,
      args.executionSelection,
      "Execution",
    );
    const executionSnapshot = executionSelection?.snapshot ?? null;
    const current = existing.executionSelection;
    const hasChanged = !selectionSnapshotsEqual(current, executionSnapshot);

    if (hasChanged) {
      nextPatch.executionSelection = executionSnapshot;
      executionSelectionChanged = true;
    }
  }

  if (planningSelectionChanged) {
    nextPatch.planRequestedAt = null;
    nextPatch.planCompletedAt = null;
    nextPatch.planningRunId = null;
    nextPatch.planningOutput = null;
    nextPatch.planningThinking = null;
    nextPatch.planningSummary = null;
    nextPatch.executionRequestedAt = null;
    nextPatch.executionCompletedAt = null;
    nextPatch.executionRunId = null;
    nextPatch.executionOutput = null;
    nextPatch.executionThinking = null;
    nextPatch.executionSummary = null;
    nextPatch.lastError = null;
  } else if (executionSelectionChanged) {
    nextPatch.executionRequestedAt = null;
    nextPatch.executionCompletedAt = null;
    nextPatch.executionRunId = null;
    nextPatch.executionOutput = null;
    nextPatch.executionThinking = null;
    nextPatch.executionSummary = null;
    nextPatch.lastError = null;
  }

  return await patchWorkflowDraft(ctx, args.draftId, nextPatch);
}

async function createWorkflowRunRecord(
  ctx: MutationCtx,
  args: {
    draftId: WorkflowId;
    phase: WorkflowPhase;
    provider: WorkflowProviderDoc;
    model: WorkflowModelDoc;
    input: string;
    startedAt: number;
  },
): Promise<WorkflowRunRecord> {
  const db = getDb(ctx);
  const runId = await db.insert("workflowRuns", {
    workflowDraftId: args.draftId,
    phase: args.phase,
    status: "running" as WorkflowRunStatus,
    providerId: args.provider._id,
    providerName: args.provider.name,
    providerSlug: args.provider.slug,
    providerBaseUrl: args.provider.baseUrl,
    modelId: args.model._id,
    modelName: args.model.name,
    modelKey: args.model.modelKey,
    input: args.input,
    output: null,
    thinking: null,
    summary: null,
    lastError: null,
    startedAt: args.startedAt,
    completedAt: null,
    updatedAt: args.startedAt,
  });

  const run = (await db.get(runId)) as WorkflowRunRecord | null;
  if (!run) {
    throw new Error("Workflow run was not created");
  }

  return run;
}

async function beginWorkflowRunPatch(
  ctx: MutationCtx,
  args: {
    draftId: WorkflowId;
    runId: WorkflowId;
    phase: WorkflowPhase;
    startedAt: number;
  },
) {
  const db = getDb(ctx);
  const draft = (await db.get(args.draftId)) as WorkflowDraftRecord | null;
  if (!draft) {
    throw new Error("Workflow draft not found");
  }

  const patch: Partial<WorkflowDraftRecord> = {
    lastError: null,
  };

  if (args.phase === "planning") {
    patch.planRequestedAt = args.startedAt;
    patch.planCompletedAt = null;
    patch.planningRunId = args.runId;
    patch.planningOutput = null;
    patch.planningThinking = null;
    patch.planningSummary = null;
    patch.executionRequestedAt = null;
    patch.executionCompletedAt = null;
    patch.executionRunId = null;
    patch.executionOutput = null;
    patch.executionThinking = null;
    patch.executionSummary = null;
  } else {
    patch.executionRequestedAt = args.startedAt;
    patch.executionCompletedAt = null;
    patch.executionRunId = args.runId;
    patch.executionOutput = null;
    patch.executionThinking = null;
    patch.executionSummary = null;
  }

  await patchWorkflowDraft(ctx, args.draftId, patch);
}

async function recordWorkflowRunResultPatch(
  ctx: MutationCtx,
  args: {
    draftId: WorkflowId;
    phase: WorkflowPhase;
    runId?: WorkflowId;
    output: string;
    thinking?: string | null;
    summary: string;
    completedAt: number;
  },
) {
  const db = getDb(ctx);
  const draft = (await db.get(args.draftId)) as WorkflowDraftRecord | null;
  if (!draft) {
    throw new Error("Workflow draft not found");
  }

  if (args.runId) {
    const run = (await db.get(args.runId)) as WorkflowRunRecord | null;
    if (!run) {
      throw new Error("Workflow run not found");
    }

    await db.patch(args.runId, {
      status: "completed" as WorkflowRunStatus,
      output: args.output,
      thinking: args.thinking ?? run.thinking,
      summary: args.summary,
      lastError: null,
      completedAt: args.completedAt,
      updatedAt: args.completedAt,
    });
  }

  const patch: Partial<WorkflowDraftRecord> = {
    lastError: null,
  };

  if (args.phase === "planning") {
    patch.planCompletedAt = args.completedAt;
    patch.planningOutput = args.output;
    patch.planningThinking = args.thinking ?? draft.planningThinking;
    patch.planningSummary = args.summary;
    patch.planningRunId = args.runId ?? draft.planningRunId;
    patch.executionRequestedAt = null;
    patch.executionCompletedAt = null;
    patch.executionRunId = null;
    patch.executionOutput = null;
    patch.executionThinking = null;
    patch.executionSummary = null;
    if (draft.executionSelection) {
      patch.status = "ready_for_execution";
    }
  } else {
    patch.executionCompletedAt = args.completedAt;
    patch.executionOutput = args.output;
    patch.executionThinking = args.thinking ?? draft.executionThinking;
    patch.executionSummary = args.summary;
    patch.executionRunId = args.runId ?? draft.executionRunId;
  }

  await patchWorkflowDraft(ctx, args.draftId, patch);
}

async function recordWorkflowRunErrorPatch(
  ctx: MutationCtx,
  args: {
    draftId: WorkflowId;
    phase: WorkflowPhase;
    runId?: WorkflowId;
    error: string;
    completedAt: number;
  },
) {
  const db = getDb(ctx);
  const draft = (await db.get(args.draftId)) as WorkflowDraftRecord | null;
  if (!draft) {
    throw new Error("Workflow draft not found");
  }

  if (args.runId) {
    const run = (await db.get(args.runId)) as WorkflowRunRecord | null;
    if (!run) {
      throw new Error("Workflow run not found");
    }

    await db.patch(args.runId, {
      status: "error" as WorkflowRunStatus,
      output: run.output,
      thinking: run.thinking,
      summary: run.summary,
      lastError: args.error,
      completedAt: args.completedAt,
      updatedAt: args.completedAt,
    });
  }

  const patch: Partial<WorkflowDraftRecord> = {
    lastError: args.error,
  };

  if (args.phase === "planning") {
    patch.planCompletedAt = args.completedAt;
  } else {
    patch.executionCompletedAt = args.completedAt;
  }

  await patchWorkflowDraft(ctx, args.draftId, patch);
}

function buildPlanningPrompt(draft: Pick<WorkflowDraftRecord, "task" | "workspaceName" | "workspacePath">) {
  const hasWorkspacePath = Boolean(normalizeOptionalText(draft.workspacePath));
  const lines = [
    "You are the planning agent in a two-stage multi-agent workflow.",
  ];

  if (hasWorkspacePath) {
    lines.push(
      "You have tools to explore the workspace. You MUST call these tools BEFORE writing your plan.",
      "Do NOT just describe what you would do — actually use the tools to read the project structure and key files.",
      "Your plan must be grounded in real information gathered from the workspace.",
      "",
      "Workflow:",
      "1. Use 'glob' to discover the project structure (e.g. glob with pattern '**/*' on the workspace path).",
      "2. Use 'read' to examine important files (README, package.json, config files, entry points).",
      "3. Use 'grep' to search for patterns relevant to the task.",
      "4. Based on what you found, write a practical execution plan.",
    );
  }

  lines.push(
    "",
    "Turn the task into a practical execution plan that another agent can follow.",
    "Return concise Markdown with these sections:",
    "## Objective",
    "## Assumptions",
    "## Plan",
    "## Risks",
    "## Execution handoff",
    "",
    `Task: ${draft.task.trim()}`,
  );

  const workspaceContext = buildWorkspaceContext(draft);
  if (workspaceContext) {
    lines.push(workspaceContext);
  }

  return lines.join("\n");
}

function buildExecutionPrompt(
  draft: Pick<WorkflowDraftRecord, "task" | "workspaceName" | "workspacePath">,
  plan: string,
) {
  return [
    "You are the execution agent in a two-stage multi-agent workflow.",
    "Use the supplied plan as the source of truth and execute the task directly.",
    "Return concise Markdown with these sections:",
    "## Result",
    "## What was done",
    "## Follow-up",
    "## Open issues",
    "",
    `Task: ${draft.task.trim()}`,
    buildWorkspaceContext(draft),
    "",
    "Plan:",
    plan.trim(),
  ].join("\n");
}

async function loadWorkflowRuntime(
  ctx: QueryCtx | MutationCtx,
  draftId: WorkflowId,
): Promise<WorkflowRuntime> {
  const draft = await loadWorkflowDraft(ctx, draftId);
  if (!draft) {
    throw new Error("Workflow draft not found");
  }

  const planningSelection = await loadSelection(
    ctx,
    draft.planningSelection
      ? {
          providerId: draft.planningSelection.providerId,
          modelId: draft.planningSelection.modelId,
        }
      : null,
    "Planning",
  );
  if (!planningSelection) {
    throw new Error("Planning agent is not configured");
  }

  const executionSelection = await loadSelection(
    ctx,
    draft.executionSelection
      ? {
          providerId: draft.executionSelection.providerId,
          modelId: draft.executionSelection.modelId,
        }
      : null,
    "Execution",
  );

  return {
    draft,
    planningSelection,
    executionSelection,
  };
}

export const listWorkflowDrafts = query({
  args: {},
  handler: async (ctx): Promise<WorkflowDraftRecord[]> => {
    const drafts = (await getDb(ctx)
      .query("workflowDrafts")
      .withIndex("by_updatedAt", (q: any) => q.gte("updatedAt", 0))
      .order("desc")
      .take(50)) as WorkflowDraftRecord[];

    return drafts;
  },
});

export const getWorkflowDraft = query({
  args: { draftId: v.id("workflowDrafts") },
  handler: async (ctx, { draftId }): Promise<WorkflowDraftRecord | null> => {
    return await loadWorkflowDraft(ctx, draftId);
  },
});

export const listWorkflowRuns = query({
  args: { draftId: v.id("workflowDrafts") },
  handler: async (ctx, { draftId }): Promise<WorkflowRunRecord[]> => {
    const runs = (await getDb(ctx)
      .query("workflowRuns")
      .withIndex("by_workflowDraftId_and_startedAt", (q: any) =>
        q.eq("workflowDraftId", draftId),
      )
      .order("desc")
      .take(50)) as WorkflowRunRecord[];

    return runs;
  },
});

export const getWorkflowRun = query({
  args: { runId: v.id("workflowRuns") },
  handler: async (ctx, { runId }): Promise<WorkflowRunRecord | null> => {
    return (await getDb(ctx).get(runId)) as WorkflowRunRecord | null;
  },
});

export const getPlannerResponseTools = internalQuery({
  args: {},
  handler: async (ctx): Promise<ResponseToolDefinition[]> => {
    const db = getDb(ctx);
    const toolRecords = (await db
      .query("tools")
      .order("asc")
      .take(100)) as ToolRecord[];
    const enabledTools = toolRecords.filter((tool) => tool.enabled);

    if (enabledTools.length === 0) {
      return getDefaultToolCatalog().map(defaultToolToResponseTool);
    }

    const activeWorkflows = ((await db
      .query("workflows")
      .order("asc")
      .take(100)) as ToolingWorkflowRecord[]).filter(
      (workflow) => workflow.active,
    );
    const activeWorkflowIds = new Set(
      activeWorkflows.map((workflow) => workflow._id),
    );

    const assignments = ((await db
      .query("toolAssignments")
      .order("asc")
      .take(200)) as ToolAssignmentRecord[])
      .filter(
        (assignment) =>
          assignment.enabled &&
          assignment.role === "planner" &&
          activeWorkflowIds.has(assignment.workflowId),
      )
      .sort((left, right) => left.priority - right.priority);

    const toolsById = new Map(enabledTools.map((tool) => [tool._id, tool]));
    const assignedTools = assignments
      .map((assignment) => toolsById.get(assignment.toolId))
      .filter((tool): tool is ToolRecord => Boolean(tool));
    const selectedTools = assignedTools.length > 0 ? assignedTools : enabledTools;
    const seen = new Set<string>();
    const responseTools: ResponseToolDefinition[] = [];

    for (const tool of selectedTools) {
      const responseTool = toolRecordToResponseTool(tool);
      if (!responseTool || seen.has(responseTool.name)) {
        continue;
      }

      seen.add(responseTool.name);
      responseTools.push(responseTool);
    }

    return responseTools;
  },
});

export const cleanupWorkflowDraftsByTaskPrefix = internalMutation({
  args: { taskPrefix: v.string() },
  handler: async (
    ctx,
    { taskPrefix },
  ): Promise<{ deletedDrafts: number; deletedRuns: number }> => {
    const normalizedPrefix = taskPrefix.trim();
    if (!normalizedPrefix) {
      throw new Error("taskPrefix is required");
    }

    const drafts = (await getDb(ctx)
      .query("workflowDrafts")
      .order("desc")
      .take(100)) as WorkflowDraftRecord[];

    let deletedDrafts = 0;
    let deletedRuns = 0;

    for (const draft of drafts) {
      if (!draft.task.startsWith(normalizedPrefix)) {
        continue;
      }

      const runs = (await getDb(ctx)
        .query("workflowRuns")
        .withIndex("by_workflowDraftId_and_startedAt", (q: any) =>
          q.eq("workflowDraftId", draft._id),
        )
        .order("desc")
        .take(100)) as WorkflowRunRecord[];

      for (const run of runs) {
        await getDb(ctx).delete(run._id);
        deletedRuns += 1;
      }

      await getDb(ctx).delete(draft._id);
      deletedDrafts += 1;
    }

    return { deletedDrafts, deletedRuns };
  },
});

export const appendWorkflowRunThinking = internalMutation({
  args: {
    draftId: v.id("workflowDrafts"),
    runId: v.id("workflowRuns"),
    phase: workflowPhaseValidator,
    line: v.string(),
  },
  handler: async (ctx, args): Promise<{ runId: WorkflowId }> => {
    const db = getDb(ctx);
    const draft = (await db.get(args.draftId)) as WorkflowDraftRecord | null;
    if (!draft) {
      throw new Error("Workflow draft not found");
    }
    const run = (await db.get(args.runId)) as WorkflowRunRecord | null;
    if (!run) {
      throw new Error("Workflow run not found");
    }
    const nextThinking = appendThinkingLine(run.thinking, args.line);
    const updatedAt = Date.now();
    await db.patch(args.runId, {
      thinking: nextThinking,
      updatedAt,
    });
    if (args.phase === "planning") {
      await db.patch(args.draftId, {
        planningThinking: nextThinking,
        updatedAt,
      });
    } else {
      await db.patch(args.draftId, {
        executionThinking: nextThinking,
        updatedAt,
      });
    }
    return { runId: args.runId };
  },
});

export const createWorkflowDraft = mutation({
  args: {
    task: v.string(),
    workspaceName: v.optional(nullableStringInputValidator),
    workspacePath: v.optional(nullableStringInputValidator),
    planningSelection: v.optional(nullableWorkflowSelectionInputValidator),
    executionSelection: v.optional(nullableWorkflowSelectionInputValidator),
  },
  handler: async (ctx, args): Promise<{ draft: WorkflowDraftRecord; draftId: WorkflowId }> => {
    const draft = await createWorkflowDraftRecord(ctx, {
      task: args.task,
      workspaceName: args.workspaceName ?? null,
      workspacePath: args.workspacePath ?? null,
      planningSelection: args.planningSelection ?? null,
      executionSelection: args.executionSelection ?? null,
    });

    return {
      draft,
      draftId: draft._id,
    };
  },
});

export const updateWorkflowDraft = mutation({
  args: {
    draftId: v.id("workflowDrafts"),
    task: v.optional(v.string()),
    workspaceName: v.optional(nullableStringInputValidator),
    workspacePath: v.optional(nullableStringInputValidator),
    planningSelection: v.optional(nullableWorkflowSelectionInputValidator),
    executionSelection: v.optional(nullableWorkflowSelectionInputValidator),
  },
  handler: async (ctx, args): Promise<{ draft: WorkflowDraftRecord; draftId: WorkflowId }> => {
    const draft = await updateWorkflowDraftRecord(ctx, {
      draftId: args.draftId,
      task: args.task,
      workspaceName: args.workspaceName,
      workspacePath: args.workspacePath,
      planningSelection: args.planningSelection,
      executionSelection: args.executionSelection,
    });

    return {
      draft,
      draftId: draft._id,
    };
  },
});

export const savePlanningOutput = mutation({
  args: {
    draftId: v.id("workflowDrafts"),
    planningOutput: v.string(),
    planningSummary: v.optional(v.string()),
    planningRunId: v.optional(v.id("workflowRuns")),
  },
  handler: async (ctx, args): Promise<{ draft: WorkflowDraftRecord; draftId: WorkflowId }> => {
    await recordWorkflowRunResultPatch(ctx, {
      draftId: args.draftId,
      phase: "planning",
      runId: args.planningRunId,
      output: cleanModelText(args.planningOutput),
      summary: args.planningSummary ?? summarizeModelText(args.planningOutput),
      completedAt: Date.now(),
    });

    const draft = (await getDb(ctx).get(args.draftId)) as WorkflowDraftRecord;
    return {
      draft,
      draftId: draft._id,
    };
  },
});

/**
 * Execute the planning phase with tool support.
 * Handles the tool execution loop: the LLM may request tool calls,
 * which are executed and results fed back until the LLM provides final output.
 */
async function executePlanningWithTools(
  ctx: ActionCtx,
  args: {
    draftId: WorkflowId;
    runId: WorkflowId;
    token: string;
    provider: WorkflowProviderDoc;
    model: WorkflowModelDoc;
    input: string;
    plannerTools: ResponseToolDefinition[];
  },
): Promise<string> {
  const openai = new OpenAI({
    apiKey: args.token,
    baseURL: args.provider.baseUrl,
  });
  const result = await resolvePlanningResponseWithToolCalls({
    initialRequest: {
      model: args.model.modelKey,
      instructions: normalizeOptionalText(args.input)
        ? "You are a planning specialist for a multi-agent workflow. You MUST use the provided tools to explore the workspace before writing your plan. Call glob, read, and grep tools to understand the codebase. Do NOT skip tool calls — the user expects you to actually inspect the project. Be direct, useful, and concise."
        : "You are a planning specialist for a multi-agent workflow. Be direct, useful, and concise.",
      input: [{ role: "user", content: args.input }],
      tools: args.plannerTools.length > 0 ? args.plannerTools : undefined,
    },
    createResponse: async (request) => {
      await ctx.runMutation(workflowInternal.workflows.appendWorkflowRunThinking, {
        draftId: args.draftId,
        runId: args.runId,
        phase: "planning",
        line:
          "previous_response_id" in request
            ? `Continuing ${args.provider.name}/${args.model.modelKey} with tool results.`
            : `Calling ${args.provider.name}/${args.model.modelKey}.`,
      });

      return (await openai.responses.create(request as any)) as ResponseWithToolCalls;
    },
    executeToolCalls: async (calls) => {
      await ctx.runMutation(workflowInternal.workflows.appendWorkflowRunThinking, {
        draftId: args.draftId,
        runId: args.runId,
        phase: "planning",
        line: `Executing ${calls.length} tool call(s): ${calls.map((call) => call.name).join(", ")}.`,
      });

      const toolResults = (await ctx.runAction(
        internal.workflowToolRunner.executeToolCalls,
        { calls },
      )) as ToolCallResult[];

      await ctx.runMutation(workflowInternal.workflows.appendWorkflowRunThinking, {
        draftId: args.draftId,
        runId: args.runId,
        phase: "planning",
        line: `Tool results received for ${toolResults.length} call(s).`,
      });

      return toolResults;
    },
  });

  await ctx.runMutation(workflowInternal.workflows.appendWorkflowRunThinking, {
    draftId: args.draftId,
    runId: args.runId,
    phase: "planning",
    line: `Planning complete after ${result.toolCallsExecuted} tool call(s).`,
  });

  return result.outputText;
}

export const startPlanning = action({
  args: {
    draftId: v.id("workflowDrafts"),
  },
  handler: async (
    ctx,
    { draftId },
  ): Promise<{
    draftId: WorkflowId;
    runId: WorkflowId;
    planningOutput: string;
    planningSummary: string;
  }> => {
    const runtime: WorkflowRuntime = await ctx.runQuery(
      workflowInternal.workflows.getWorkflowRuntime,
      { draftId },
    );

    const now = Date.now();
    const provider = runtime.planningSelection.provider;

    const input = buildPlanningPrompt(runtime.draft);
    const plannerTools: ResponseToolDefinition[] = await ctx.runQuery(
      workflowInternal.workflows.getPlannerResponseTools,
      {},
    );
    const run: WorkflowRunRecord = await ctx.runMutation(
      workflowInternal.workflows.createWorkflowRun,
      {
        draftId,
        phase: "planning",
        provider: {
          _id: runtime.planningSelection.provider._id,
          name: runtime.planningSelection.provider.name,
          slug: runtime.planningSelection.provider.slug,
          baseUrl: runtime.planningSelection.provider.baseUrl,
          apiKey: runtime.planningSelection.provider.apiKey,
        },
        model: {
          _id: runtime.planningSelection.model._id,
          name: runtime.planningSelection.model.name,
          modelKey: runtime.planningSelection.model.modelKey,
          providerId: runtime.planningSelection.model.providerId,
        },
        input,
        startedAt: now,
      },
    );

    await ctx.runMutation(workflowInternal.workflows.beginWorkflowRun, {
      draftId,
      runId: run._id,
      phase: "planning",
      startedAt: now,
    });

    try {
      await ctx.runMutation(workflowInternal.workflows.appendWorkflowRunThinking, {
        draftId,
        runId: run._id,
        phase: "planning",
        line: "Preparing planning prompt.",
      });
      let planningOutput: string;
      if (isMockProvider(provider)) {
        planningOutput = buildMockPlanningResponse({
          providerName: provider.name,
          modelKey: runtime.planningSelection.model.modelKey,
          task: runtime.draft.task,
        });
      } else {
        await ctx.runMutation(
          workflowInternal.workflows.appendWorkflowRunThinking,
          {
            draftId,
            runId: run._id,
            phase: "planning",
            line: `Authenticating with ${provider.name}.`,
          },
        );
        const token = await resolveProviderTokenForWorkflow(
          ctx,
          runtime.planningSelection.provider,
        );
        planningOutput = await executePlanningWithTools(ctx, {
          draftId,
          runId: run._id,
          token,
          provider,
          model: runtime.planningSelection.model,
          input,
          plannerTools,
        });
      }
      planningOutput = cleanModelText(planningOutput);
      await ctx.runMutation(workflowInternal.workflows.appendWorkflowRunThinking, {
        draftId,
        runId: run._id,
        phase: "planning",
        line: `Planning response finalized (${planningOutput.length} chars).`,
      });
      const planningSummary = summarizeModelText(planningOutput);

      await ctx.runMutation(workflowInternal.workflows.recordWorkflowRunResult, {
        draftId,
        phase: "planning",
        runId: run._id,
        output: planningOutput,
        summary: planningSummary,
        completedAt: Date.now(),
      });

      return {
        draftId,
        runId: run._id,
        planningOutput,
        planningSummary,
      };
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Unknown planning error";

      await ctx.runMutation(workflowInternal.workflows.recordWorkflowRunError, {
        draftId,
        phase: "planning",
        runId: run._id,
        error: message,
        completedAt: Date.now(),
      });

      throw error;
    }
  },
});

export const triggerExecution = action({
  args: {
    draftId: v.id("workflowDrafts"),
  },
  handler: async (
    ctx,
    { draftId },
  ): Promise<{
    draftId: WorkflowId;
    runId: WorkflowId;
    executionOutput: string;
    executionSummary: string;
  }> => {
    const runtime: WorkflowRuntime = await ctx.runQuery(
      workflowInternal.workflows.getWorkflowRuntime,
      { draftId },
    );

    if (!runtime.executionSelection) {
      throw new Error("Execution agent is not configured");
    }
    const executionSelection = runtime.executionSelection;

    if (!runtime.draft.planningOutput) {
      throw new Error("Planning output is required before execution can begin");
    }

    const now = Date.now();
    const provider = executionSelection.provider;

    const input = buildExecutionPrompt(runtime.draft, runtime.draft.planningOutput);
    const run: WorkflowRunRecord = await ctx.runMutation(
      workflowInternal.workflows.createWorkflowRun,
      {
        draftId,
        phase: "execution",
        provider: {
          _id: executionSelection.provider._id,
          name: executionSelection.provider.name,
          slug: executionSelection.provider.slug,
          baseUrl: executionSelection.provider.baseUrl,
          apiKey: executionSelection.provider.apiKey,
        },
        model: {
          _id: executionSelection.model._id,
          name: executionSelection.model.name,
          modelKey: executionSelection.model.modelKey,
          providerId: executionSelection.model.providerId,
        },
        input,
        startedAt: now,
      },
    );

    await ctx.runMutation(workflowInternal.workflows.beginWorkflowRun, {
      draftId,
      runId: run._id,
      phase: "execution",
      startedAt: now,
    });

    try {
      await ctx.runMutation(workflowInternal.workflows.appendWorkflowRunThinking, {
        draftId,
        runId: run._id,
        phase: "execution",
        line: "Preparing execution prompt.",
      });
      const executionOutput = cleanModelText(
        isMockProvider(provider)
          ? buildMockExecutionResponse({
              providerName: provider.name,
              modelKey: executionSelection.model.modelKey,
              task: runtime.draft.task,
              planningOutput: runtime.draft.planningOutput,
            })
          : (
              await (async () => {
                await ctx.runMutation(
                  workflowInternal.workflows.appendWorkflowRunThinking,
                  {
                    draftId,
                    runId: run._id,
                    phase: "execution",
                    line: `Authenticating with ${provider.name}.`,
                  },
                );
                const token = await resolveProviderTokenForWorkflow(
                  ctx,
                  executionSelection.provider,
                );
                await ctx.runMutation(
                  workflowInternal.workflows.appendWorkflowRunThinking,
                  {
                    draftId,
                    runId: run._id,
                    phase: "execution",
                    line: `Calling ${provider.name}/${executionSelection.model.modelKey} for execution.`,
                  },
                );
                return new OpenAI({
                  apiKey: token,
                  baseURL: provider.baseUrl,
                }).responses.create({
                  model: executionSelection.model.modelKey,
                  instructions:
                    "You are an execution specialist. Carry out the task using the provided plan and report the result clearly.",
                  input,
                });
              })()
            ).output_text || "",
      );
      await ctx.runMutation(workflowInternal.workflows.appendWorkflowRunThinking, {
        draftId,
        runId: run._id,
        phase: "execution",
        line: `Execution response finalized (${executionOutput.length} chars).`,
      });
      const executionSummary = summarizeModelText(executionOutput);

      await ctx.runMutation(workflowInternal.workflows.recordWorkflowRunResult, {
        draftId,
        phase: "execution",
        runId: run._id,
        output: executionOutput,
        summary: executionSummary,
        completedAt: Date.now(),
      });

      return {
        draftId,
        runId: run._id,
        executionOutput,
        executionSummary,
      };
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Unknown execution error";

      await ctx.runMutation(workflowInternal.workflows.recordWorkflowRunError, {
        draftId,
        phase: "execution",
        runId: run._id,
        error: message,
        completedAt: Date.now(),
      });

      throw error;
    }
  },
});

export const getWorkflowRuntime = internalQuery({
  args: { draftId: v.id("workflowDrafts") },
  handler: async (ctx, { draftId }): Promise<WorkflowRuntime> => {
    return await loadWorkflowRuntime(ctx, draftId);
  },
});

export const createWorkflowRun = internalMutation({
  args: {
    draftId: v.id("workflowDrafts"),
    phase: workflowPhaseValidator,
    provider: v.object({
      _id: v.id("providers"),
      name: v.string(),
      slug: v.string(),
      baseUrl: v.string(),
      apiKey: v.string(),
    }),
    model: v.object({
      _id: v.id("models"),
      name: v.string(),
      modelKey: v.string(),
      providerId: v.id("providers"),
    }),
    input: v.string(),
    startedAt: v.number(),
  },
  handler: async (ctx, args): Promise<WorkflowRunRecord> => {
    return await createWorkflowRunRecord(ctx, {
      draftId: args.draftId,
      phase: args.phase,
      provider: args.provider,
      model: args.model,
      input: args.input,
      startedAt: args.startedAt,
    });
  },
});

export const beginWorkflowRun = internalMutation({
  args: {
    draftId: v.id("workflowDrafts"),
    runId: v.id("workflowRuns"),
    phase: workflowPhaseValidator,
    startedAt: v.number(),
  },
  handler: async (ctx, args): Promise<WorkflowDraftRecord> => {
    await beginWorkflowRunPatch(ctx, args);
    const draft = (await getDb(ctx).get(args.draftId)) as WorkflowDraftRecord;
    return draft;
  },
});

export const recordWorkflowRunResult = internalMutation({
  args: {
    draftId: v.id("workflowDrafts"),
    phase: workflowPhaseValidator,
    runId: v.optional(v.id("workflowRuns")),
    output: v.string(),
    thinking: v.optional(v.union(v.string(), v.null())),
    summary: v.string(),
    completedAt: v.number(),
  },
  handler: async (ctx, args): Promise<WorkflowDraftRecord> => {
    await recordWorkflowRunResultPatch(ctx, {
      draftId: args.draftId,
      phase: args.phase,
      runId: args.runId,
      output: cleanModelText(args.output),
      thinking: args.thinking,
      summary: args.summary,
      completedAt: args.completedAt,
    });
    const draft = (await getDb(ctx).get(args.draftId)) as WorkflowDraftRecord;
    return draft;
  },
});

export const recordWorkflowRunError = internalMutation({
  args: {
    draftId: v.id("workflowDrafts"),
    phase: workflowPhaseValidator,
    runId: v.optional(v.id("workflowRuns")),
    error: v.string(),
    completedAt: v.number(),
  },
  handler: async (ctx, args): Promise<WorkflowDraftRecord> => {
    await recordWorkflowRunErrorPatch(ctx, {
      draftId: args.draftId,
      phase: args.phase,
      runId: args.runId,
      error: args.error,
      completedAt: args.completedAt,
    });
    const draft = (await getDb(ctx).get(args.draftId)) as WorkflowDraftRecord;
    return draft;
  },
});
