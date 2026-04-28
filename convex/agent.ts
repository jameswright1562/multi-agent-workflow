import { v } from "convex/values";
import { internal } from "./_generated/api";
import {
    type ActionCtx,
    action,
    internalMutation,
    internalQuery,
    mutation,
    query,
} from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import {
    providerAgentStatusValidator,
    type ProviderAgentStatus,
} from "./schema";
import OpenAI from "openai";
import { getMockModels, isMockProvider } from "./mockProviders";
import { hasConfiguredProviderCredentials } from "./providerCredentials";

type AgentStatePatch = {
    status: ProviderAgentStatus;
    enabled: boolean;
    threadId: string | null;
    lastStartedAt: number | null;
    lastStoppedAt: number | null;
    lastRunAt: number | null;
    lastError: string | null;
    lastMessage: string | null;
};

type ProviderRuntime = {
    provider: Doc<"providers">;
    providerAgent: Doc<"providerAgents">;
};

type ModelSyncResult = {
    modelCount: number;
    sampleModelKeys: string[];
};

type ProviderActionResult = {
    providerId: Id<"providers">;
    threadId: string;
    summary: string;
};

type DashboardCard = {
    providerId: Id<"providers">;
    name: string;
    slug: string;
    baseUrl: string;
    updatedAt: number;
    apiKeyConfigured: boolean;
    agent: {
        status: ProviderAgentStatus;
        enabled: boolean;
        modelCount: number;
        threadId: string | null;
        lastStartedAt: number | null;
        lastStoppedAt: number | null;
        lastRunAt: number | null;
        lastSyncedAt: number | null;
        lastError: string | null;
        lastMessage: string | null;
    };
    modelPreview: string[];
};

function normalizeDiscoveredModels(modelIds: string[]) {
    const seen = new Set<string>();
    const normalizedModels: Array<{ name: string; modelKey: string }> = [];

    for (const rawModelId of modelIds) {
        const modelKey = rawModelId.trim();
        if (!modelKey || seen.has(modelKey)) {
            continue;
        }

        seen.add(modelKey);
        normalizedModels.push({
            name: modelKey,
            modelKey,
        });
    }

    return normalizedModels.sort((left, right) =>
        left.modelKey.localeCompare(right.modelKey),
    );
}

function toPatch(
    now: number,
    patch: Partial<AgentStatePatch> & {
        status: ProviderAgentStatus;
        enabled: boolean;
    },
): AgentStatePatch & { updatedAt: number } {
    return {
        status: patch.status,
        enabled: patch.enabled,
        threadId: patch.threadId ?? null,
        lastStartedAt: patch.lastStartedAt ?? null,
        lastStoppedAt: patch.lastStoppedAt ?? null,
        lastRunAt: patch.lastRunAt ?? null,
        lastError: patch.lastError ?? null,
        lastMessage: patch.lastMessage ?? null,
        updatedAt: now,
    };
}

async function discoverAndPersistModels(
    ctx: ActionCtx,
    providerId: Id<"providers">,
    mode: "start" | "sync",
): Promise<ProviderActionResult> {
    const runtime: ProviderRuntime = await ctx.runQuery(
        internal.agent.getProviderRuntime,
        { providerId },
    );
    const now = Date.now();

    await ctx.runMutation(internal.agent.patchProviderAgent, {
        providerId,
        ...toPatch(now, {
            status: "starting",
            enabled: mode === "start" ? true : runtime.providerAgent.enabled,
            threadId: runtime.providerAgent.threadId,
            lastStartedAt:
                mode === "start" ? now : runtime.providerAgent.lastStartedAt,
            lastStoppedAt: runtime.providerAgent.lastStoppedAt,
            lastRunAt: now,
            lastError: null,
            lastMessage: runtime.providerAgent.lastMessage,
        }),
    });

    let threadId = runtime.providerAgent.threadId;
    if (!threadId) {
        threadId = `${runtime.provider.slug}-${now}`;
    }

    try {
        const normalizedModels = isMockProvider(runtime.provider)
            ? getMockModels(runtime.provider)
            : normalizeDiscoveredModels(
                await (async () => {
                    const auth = await ctx.runAction(
                        internal.providerAuth.resolveProviderAccessToken,
                        { providerId },
                    );
                    const client = new OpenAI({
                        apiKey: auth.token,
                        baseURL: runtime.provider.baseUrl,
                    });
                    const response = await client.models.list();
                    const modelIds: string[] = [];

                    for await (const model of response) {
                        modelIds.push(model.id);
                    }

                    return modelIds;
                })(),
            );
        const result: ModelSyncResult = await ctx.runMutation(
            internal.models.replaceForProvider,
            {
                providerId,
                models: normalizedModels,
            },
        );

        const finalStatus: ProviderAgentStatus =
            mode === "start" || runtime.providerAgent.enabled ? "running" : "stopped";
        const summary: string =
            result.modelCount === 0
                ? `No models were returned by ${runtime.provider.name}.`
                : `Discovered ${result.modelCount} models for ${runtime.provider.name}. Sample: ${result.sampleModelKeys.join(", ")}.`;

        await ctx.runMutation(internal.agent.patchProviderAgent, {
            providerId,
            ...toPatch(Date.now(), {
                status: finalStatus,
                enabled: mode === "start" ? true : runtime.providerAgent.enabled,
                threadId,
                lastStartedAt:
                    mode === "start" ? now : runtime.providerAgent.lastStartedAt,
                lastStoppedAt: runtime.providerAgent.lastStoppedAt,
                lastRunAt: now,
                lastError: null,
                lastMessage: summary,
            }),
        });

        return {
            providerId,
            threadId,
            summary,
        };
    } catch (error) {
        const message =
            error instanceof Error ? error.message : "Unknown provider agent error";

        await ctx.runMutation(internal.agent.patchProviderAgent, {
            providerId,
            ...toPatch(Date.now(), {
                status: "error",
                enabled: false,
                threadId,
                lastStartedAt: runtime.providerAgent.lastStartedAt,
                lastStoppedAt: runtime.providerAgent.lastStoppedAt,
                lastRunAt: now,
                lastError: message,
                lastMessage: runtime.providerAgent.lastMessage,
            }),
        });

        throw error;
    }
}

export const getDashboard = query({
    args: {},
    handler: async (ctx): Promise<DashboardCard[]> => {
        const providerAgents = await ctx.db
            .query("providerAgents")
            .order("asc")
            .take(50);

        const cards: DashboardCard[] = [];
        for (const providerAgent of providerAgents) {
            const provider = await ctx.db.get(providerAgent.providerId);
            if (!provider) {
                continue;
            }

            const modelPreview = await ctx.db
                .query("models")
                .withIndex("by_providerId", (q) =>
                    q.eq("providerId", provider._id),
                )
                .order("asc")
                .take(8);

            cards.push({
                providerId: provider._id,
                name: provider.name,
                slug: provider.slug,
                baseUrl: provider.baseUrl,
                updatedAt: provider.updatedAt,
                apiKeyConfigured: hasConfiguredProviderCredentials(provider),
                agent: {
                    status: providerAgent.status,
                    enabled: providerAgent.enabled,
                    modelCount: providerAgent.modelCount,
                    threadId: providerAgent.threadId,
                    lastStartedAt: providerAgent.lastStartedAt,
                    lastStoppedAt: providerAgent.lastStoppedAt,
                    lastRunAt: providerAgent.lastRunAt,
                    lastSyncedAt: providerAgent.lastSyncedAt,
                    lastError: providerAgent.lastError,
                    lastMessage: providerAgent.lastMessage,
                },
                modelPreview: modelPreview.map((model) => model.modelKey),
            });
        }

        return cards.sort((left, right) => left.name.localeCompare(right.name));
    },
});

export const getProviderRuntime = internalQuery({
    args: { providerId: v.id("providers") },
    handler: async (ctx, { providerId }): Promise<ProviderRuntime> => {
        const provider = await ctx.db.get(providerId);
        if (!provider) {
            throw new Error("Provider not found");
        }

        const providerAgent = await ctx.db
            .query("providerAgents")
            .withIndex("by_providerId", (q) => q.eq("providerId", providerId))
            .unique();
        if (!providerAgent) {
            throw new Error("Provider agent not found");
        }

        return { provider, providerAgent };
    },
});

export const patchProviderAgent = internalMutation({
    args: {
        providerId: v.id("providers"),
        status: providerAgentStatusValidator,
        enabled: v.boolean(),
        threadId: v.union(v.string(), v.null()),
        lastStartedAt: v.union(v.number(), v.null()),
        lastStoppedAt: v.union(v.number(), v.null()),
        lastRunAt: v.union(v.number(), v.null()),
        lastError: v.union(v.string(), v.null()),
        lastMessage: v.union(v.string(), v.null()),
        updatedAt: v.number(),
    },
    handler: async (ctx, args): Promise<Doc<"providerAgents">> => {
        const providerAgent = await ctx.db
            .query("providerAgents")
            .withIndex("by_providerId", (q) => q.eq("providerId", args.providerId))
            .unique();
        if (!providerAgent) {
            throw new Error("Provider agent not found");
        }

        await ctx.db.patch(providerAgent._id, {
            status: args.status,
            enabled: args.enabled,
            threadId: args.threadId,
            lastStartedAt: args.lastStartedAt,
            lastStoppedAt: args.lastStoppedAt,
            lastRunAt: args.lastRunAt,
            lastError: args.lastError,
            lastMessage: args.lastMessage,
            updatedAt: args.updatedAt,
        });

        const updatedProviderAgent = await ctx.db.get(providerAgent._id);
        if (!updatedProviderAgent) {
            throw new Error("Provider agent was not updated");
        }

        return updatedProviderAgent;
    },
});

export const startProviderAgent = action({
    args: { providerId: v.id("providers") },
    handler: async (
        ctx,
        { providerId },
    ): Promise<ProviderActionResult> => {
        return await discoverAndPersistModels(ctx, providerId, "start");
    },
});

export const syncProviderAgent = action({
    args: { providerId: v.id("providers") },
    handler: async (
        ctx,
        { providerId },
    ): Promise<ProviderActionResult> => {
        return await discoverAndPersistModels(ctx, providerId, "sync");
    },
});

export const refreshProviderAuth = action({
    args: { providerId: v.id("providers") },
    handler: async (
        ctx,
        { providerId },
    ): Promise<{ providerId: Id<"providers">; summary: string }> => {
        const provider: Doc<"providers"> = await ctx.runQuery(internal.provider.getProvider, {
            providerId,
        });
        const result: {
            refreshed: boolean;
            canRefresh: boolean;
        } = await ctx.runAction(
            internal.providerAuth.resolveProviderAccessToken,
            {
                providerId,
                forceRefresh: true,
            },
        );

        return {
            providerId,
            summary:
                result.refreshed || result.canRefresh
                    ? `${provider.name} credentials refreshed.`
                    : `${provider.name} is using a static access token, so there is nothing to refresh.`,
        };
    },
});

export const stopProviderAgent = mutation({
    args: { providerId: v.id("providers") },
    handler: async (
        ctx,
        { providerId },
    ): Promise<{ providerId: Id<"providers"> }> => {
        const providerAgent = await ctx.db
            .query("providerAgents")
            .withIndex("by_providerId", (q) => q.eq("providerId", providerId))
            .unique();
        if (!providerAgent) {
            throw new Error("Provider agent not found");
        }

        const now = Date.now();
        await ctx.db.patch(providerAgent._id, {
            status: "stopped",
            enabled: false,
            lastStoppedAt: now,
            lastError: null,
            lastMessage: "Stopped by user.",
            updatedAt: now,
        });

        return { providerId };
    },
});
