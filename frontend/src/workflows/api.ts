import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";

type WorkflowFunctionRefs = {
  listWorkflowDrafts: any;
  getWorkflowDraft: any;
  listWorkflowRuns: any;
  getWorkflowRun: any;
  createWorkflowDraft: any;
  updateWorkflowDraft: any;
  savePlanningOutput: any;
  startPlanning: any;
  triggerExecution: any;
  setFavoriteModel: any;
};

export const workflowApi = api as typeof api & {
  workflows: WorkflowFunctionRefs;
};

export const workflowRefs = {
  listWorkflowDrafts: workflowApi.workflows.listWorkflowDrafts as any,
  getWorkflowDraft: workflowApi.workflows.getWorkflowDraft as any,
  listWorkflowRuns: workflowApi.workflows.listWorkflowRuns as any,
  getWorkflowRun: workflowApi.workflows.getWorkflowRun as any,
  createWorkflowDraft: workflowApi.workflows.createWorkflowDraft as any,
  updateWorkflowDraft: workflowApi.workflows.updateWorkflowDraft as any,
  savePlanningOutput: workflowApi.workflows.savePlanningOutput as any,
  startPlanning: workflowApi.workflows.startPlanning as any,
  triggerExecution: workflowApi.workflows.triggerExecution as any,
  listProviders: api.provider.listProviders,
  getModels: api.models.getModels,
  setFavoriteModel: (api.models as any).setFavoriteModel,
} as const;

export type ProviderListItem = {
  _id: Id<"providers">;
  _creationTime: number;
  name: string;
  slug: string;
  baseUrl: string;
  updatedAt: number;
  apiKeyConfigured: boolean;
};

export type ModelListItem = {
  _id: Id<"models">;
  _creationTime: number;
  name: string;
  modelKey: string;
  providerId: Id<"providers">;
  discoveredAt: number;
  favorite: boolean;
};

export type WorkflowSelectionInput = {
  providerId: Id<"providers">;
  modelId: Id<"models">;
};

export type WorkflowSelectionSnapshot = {
  providerId: string;
  providerName: string;
  providerSlug: string;
  providerBaseUrl: string;
  modelId: string;
  modelName: string;
  modelKey: string;
};

export type WorkflowDraftStatus =
  | "draft"
  | "planning"
  | "planned"
  | "ready_for_execution"
  | "executing"
  | "completed"
  | "error";

export type WorkflowRunStatus = "running" | "completed" | "error";

export type WorkflowDraftRecord = {
  _id: string;
  _creationTime: number;
  task: string;
  workspaceName?: string | null;
  workspacePath?: string | null;
  status: WorkflowDraftStatus;
  planningSelection: WorkflowSelectionSnapshot | null;
  executionSelection: WorkflowSelectionSnapshot | null;
  planningRunId: string | null;
  executionRunId: string | null;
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

export type WorkflowRunRecord = {
  _id: string;
  _creationTime: number;
  workflowDraftId: string;
  phase: "planning" | "execution";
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
