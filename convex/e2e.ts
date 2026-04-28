import { internal } from "./_generated/api";
import { mutation } from "./_generated/server";

const E2E_PROVIDER_PREFIX = "e2e-provider-";
const E2E_LMS_PREFIX = "e2e-lms-";
const E2E_TOOLING_PREFIX = "e2e-tooling-";
const E2E_TASK_PREFIX = "E2E TASK:";

export const cleanupState = mutation({
  args: {},
  handler: async (
    ctx,
  ): Promise<{
    providers: {
      deletedProviderCount: number;
      deletedModelCount: number;
      deletedAgentCount: number;
      deletedSessionCount: number;
      deletedMessageCount: number;
    };
    tooling: {
      deletedWorkflows: number;
      deletedTools: number;
      deletedAssignments: number;
      deletedWorkspaces: number;
      deletedFolders: number;
    };
    workflows: {
      deletedDrafts: number;
      deletedRuns: number;
    };
  }> => {
    const providers = await ctx.runMutation(
      internal.provider.cleanupProvidersBySlugPrefix,
      {
        slugPrefix: E2E_PROVIDER_PREFIX,
      },
    );
    const lmsProviders = await ctx.runMutation(
      internal.provider.cleanupProvidersBySlugPrefix,
      {
        slugPrefix: E2E_LMS_PREFIX,
      },
    );
    const tooling = await ctx.runMutation(
      internal.tooling.cleanupToolingByKeyPrefix,
      {
        keyPrefix: E2E_TOOLING_PREFIX,
      },
    );
    const workflows = await ctx.runMutation(
      internal.workflows.cleanupWorkflowDraftsByTaskPrefix,
      {
        taskPrefix: E2E_TASK_PREFIX,
      },
    );

    return {
      providers: {
        deletedProviderCount:
          providers.deletedProviderCount + lmsProviders.deletedProviderCount,
        deletedModelCount:
          providers.deletedModelCount + lmsProviders.deletedModelCount,
        deletedAgentCount:
          providers.deletedAgentCount + lmsProviders.deletedAgentCount,
        deletedSessionCount:
          providers.deletedSessionCount + lmsProviders.deletedSessionCount,
        deletedMessageCount:
          providers.deletedMessageCount + lmsProviders.deletedMessageCount,
      },
      tooling,
      workflows,
    };
  },
});
