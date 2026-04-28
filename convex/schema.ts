import { defineSchema, defineTable } from "convex/server";
import { v, type Infer } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";

const providerInputFields = {
  name: v.string(),
  slug: v.string(),
  baseUrl: v.string(),
  apiKey: v.string(),
};

const modelInputFields = {
  name: v.string(),
  modelKey: v.string(),
};

const nullableNumber = v.union(v.number(), v.null());
const nullableString = v.union(v.string(), v.null());

const chatSessionStatusValidator = v.union(
  v.literal("idle"),
  v.literal("sending"),
  v.literal("error"),
);

const chatRoleValidator = v.union(v.literal("user"), v.literal("assistant"));

const workflowSelectionSnapshotValidator = v.object({
  providerId: v.id("providers"),
  providerName: v.string(),
  providerSlug: v.string(),
  providerBaseUrl: v.string(),
  modelId: v.id("models"),
  modelName: v.string(),
  modelKey: v.string(),
});

const workflowDraftStatusValidator = v.union(
  v.literal("draft"),
  v.literal("planning"),
  v.literal("planned"),
  v.literal("ready_for_execution"),
  v.literal("executing"),
  v.literal("completed"),
  v.literal("error"),
);

const workflowRunPhaseValidator = v.union(
  v.literal("planning"),
  v.literal("execution"),
);

const workflowRunStatusValidator = v.union(
  v.literal("running"),
  v.literal("completed"),
  v.literal("error"),
);

const toolingRoleValidator = v.union(
  v.literal("planner"),
  v.literal("executor"),
);

const workspaceFolderInputFields = {
  path: v.string(),
  label: nullableString,
};

const mcpTransportValidator = v.union(
  v.literal("stdio"),
  v.literal("http"),
  v.literal("sse"),
);

export const providerInputValidator = v.object(providerInputFields);
export const modelInputValidator = v.object(modelInputFields);
export const providerAgentStatusValidator = v.union(
  v.literal("stopped"),
  v.literal("starting"),
  v.literal("running"),
  v.literal("stopping"),
  v.literal("error"),
);

export type Provider = Doc<"providers">;
export type ProviderId = Id<"providers">;
export type ProviderInput = Infer<typeof providerInputValidator>;

export type Model = Doc<"models">;
export type ModelId = Id<"models">;
export type ModelInput = Infer<typeof modelInputValidator>;

export type ProviderAgent = Doc<"providerAgents">;
export type ProviderAgentId = Id<"providerAgents">;
export type ProviderAgentStatus = Infer<typeof providerAgentStatusValidator>;

export default defineSchema({
  providers: defineTable({
    ...providerInputFields,
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index("by_slug", ["slug"]),

  providerAgents: defineTable({
    providerId: v.id("providers"),
    status: providerAgentStatusValidator,
    enabled: v.boolean(),
    threadId: nullableString,
    modelCount: v.number(),
    lastStartedAt: nullableNumber,
    lastStoppedAt: nullableNumber,
    lastRunAt: nullableNumber,
    lastSyncedAt: nullableNumber,
    lastError: nullableString,
    lastMessage: nullableString,
    updatedAt: v.number(),
  })
    .index("by_providerId", ["providerId"])
    .index("by_status", ["status"]),

  models: defineTable({
    ...modelInputFields,
    providerId: v.id("providers"),
    discoveredAt: v.number(),
  })
    .index("by_providerId", ["providerId"])
    .index("by_providerId_and_modelKey", ["providerId", "modelKey"]),

  modelFavorites: defineTable({
    providerId: v.id("providers"),
    modelKey: v.string(),
    favorite: v.boolean(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_providerId", ["providerId"])
    .index("by_providerId_and_modelKey", ["providerId", "modelKey"]),

  chatSessions: defineTable({
    providerId: v.id("providers"),
    providerName: v.string(),
    providerSlug: v.string(),
    modelId: v.id("models"),
    modelName: v.string(),
    modelKey: v.string(),
    title: v.string(),
    status: chatSessionStatusValidator,
    messageCount: v.number(),
    lastMessageAt: nullableNumber,
    lastMessagePreview: nullableString,
    lastError: nullableString,
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index("by_updatedAt", ["updatedAt"]),

  chatMessages: defineTable({
    sessionId: v.id("chatSessions"),
    role: chatRoleValidator,
    content: v.string(),
    thinking: v.optional(nullableString),
    modelKey: nullableString,
    error: nullableString,
    createdAt: v.number(),
  }).index("by_sessionId_and_createdAt", ["sessionId", "createdAt"]),

  workflowDrafts: defineTable({
    task: v.string(),
    workspaceName: v.optional(nullableString),
    workspacePath: v.optional(nullableString),
    status: workflowDraftStatusValidator,
    planningSelection: v.union(v.null(), workflowSelectionSnapshotValidator),
    executionSelection: v.union(v.null(), workflowSelectionSnapshotValidator),
    planningRunId: v.union(v.id("workflowRuns"), v.null()),
    executionRunId: v.union(v.id("workflowRuns"), v.null()),
    planningOutput: nullableString,
    planningThinking: v.optional(nullableString),
    planningSummary: nullableString,
    executionOutput: nullableString,
    executionThinking: v.optional(nullableString),
    executionSummary: nullableString,
    planRequestedAt: nullableNumber,
    planCompletedAt: nullableNumber,
    executionRequestedAt: nullableNumber,
    executionCompletedAt: nullableNumber,
    lastError: nullableString,
    updatedAt: v.number(),
  }).index("by_updatedAt", ["updatedAt"]),

  workflowRuns: defineTable({
    workflowDraftId: v.id("workflowDrafts"),
    phase: workflowRunPhaseValidator,
    status: workflowRunStatusValidator,
    providerId: v.id("providers"),
    providerName: v.string(),
    providerSlug: v.string(),
    providerBaseUrl: v.string(),
    modelId: v.id("models"),
    modelName: v.string(),
    modelKey: v.string(),
    input: v.string(),
    output: nullableString,
    thinking: v.optional(nullableString),
    summary: v.optional(nullableString),
    lastError: nullableString,
    startedAt: v.number(),
    completedAt: nullableNumber,
    updatedAt: v.number(),
  }).index("by_workflowDraftId_and_startedAt", ["workflowDraftId", "startedAt"]),

  workflows: defineTable({
    key: v.string(),
    name: v.string(),
    description: nullableString,
    active: v.boolean(),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index("by_key", ["key"]),

  workspaces: defineTable({
    workflowId: v.id("workflows"),
    name: v.string(),
    description: nullableString,
    enabled: v.boolean(),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index("by_workflowId", ["workflowId"]),

  workspaceFolders: defineTable({
    workspaceId: v.id("workspaces"),
    ...workspaceFolderInputFields,
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_workspaceId", ["workspaceId"])
    .index("by_workspaceId_and_path", ["workspaceId", "path"]),

  tools: defineTable({
    key: v.string(),
    name: v.string(),
    description: nullableString,
    category: nullableString,
    spec: nullableString,
    enabled: v.boolean(),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index("by_key", ["key"]),

  mcpServers: defineTable({
    key: v.string(),
    name: v.string(),
    description: nullableString,
    transport: mcpTransportValidator,
    command: nullableString,
    url: nullableString,
    envJson: nullableString,
    enabled: v.boolean(),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index("by_key", ["key"]),

  toolAssignments: defineTable({
    workflowId: v.string(),
    toolId: v.string(),
    role: toolingRoleValidator,
    enabled: v.boolean(),
    priority: v.number(),
    notes: nullableString,
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_workflowId", ["workflowId"])
    .index("by_toolId", ["toolId"])
    .index("by_workflowId_and_toolId_and_role", [
      "workflowId",
      "toolId",
      "role",
    ]),
});
