import { internalMutation, internalQuery, mutation, query } from "./_generated/server";
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import {
    providerInputValidator,
    type ProviderInput,
} from "./schema";
import { hasConfiguredProviderCredentials } from "./providerCredentials";

type ProviderListItem = {
    _id: Id<"providers">;
    _creationTime: number;
    name: string;
    slug: string;
    baseUrl: string;
    updatedAt: number;
    apiKeyConfigured: boolean;
};

export function resolveProviderSlugConflict(args: {
    requestedProviderId?: string;
    existingProviderId?: string | null;
}) {
    if (!args.existingProviderId) {
        return null;
    }

    if (args.requestedProviderId === args.existingProviderId) {
        return null;
    }

    return "Another provider already uses this slug";
}

function normalizeProviderInput(provider: ProviderInput): ProviderInput {
    const normalizedSlug = (provider.slug || provider.name)
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");

    const normalizedBaseUrl = provider.baseUrl.trim().replace(/\/+$/, "");

    let validatedBaseUrl: string;
    try {
        const url = new URL(normalizedBaseUrl);
        if (!["http:", "https:"].includes(url.protocol)) {
            throw new Error(`Invalid URL scheme: ${url.protocol}`);
        }
        validatedBaseUrl = normalizedBaseUrl;
    } catch {
        throw new Error(
            `Invalid baseUrl: "${normalizedBaseUrl}" must be a valid HTTP/HTTPS URL (e.g., https://api.openai.com/v1)`,
        );
    }

    return {
        name: provider.name.trim(),
        slug: normalizedSlug,
        baseUrl: validatedBaseUrl,
        apiKey: provider.apiKey.trim(),
    };
}

function toProviderListItem(provider: Doc<"providers">): ProviderListItem {
    return {
        _id: provider._id,
        _creationTime: provider._creationTime,
        name: provider.name,
        slug: provider.slug,
        baseUrl: provider.baseUrl,
        updatedAt: provider.updatedAt,
        apiKeyConfigured: hasConfiguredProviderCredentials(provider),
    };
}

export const listProviders = query({
    args: {},
    handler: async (ctx): Promise<ProviderListItem[]> => {
        const providers = await ctx.db.query("providers").order("asc").take(100);
        return providers.map(toProviderListItem);
    },
});

export const getProviderForEdit = query({
    args: { providerId: v.id("providers") },
    handler: async (
        ctx,
        { providerId },
    ): Promise<{
        _id: Id<"providers">;
        name: string;
        slug: string;
        baseUrl: string;
        apiKey: string;
        apiKeyConfigured: boolean;
    }> => {
        const provider = await ctx.db.get(providerId);
        if (!provider) {
            throw new Error("Provider not found");
        }

        return {
            _id: provider._id,
            name: provider.name,
            slug: provider.slug,
            baseUrl: provider.baseUrl,
            apiKey: provider.apiKey,
            apiKeyConfigured: hasConfiguredProviderCredentials(provider),
        };
    },
});

export const getProvider = internalQuery({
    args: { providerId: v.id("providers") },
    handler: async (ctx, { providerId }): Promise<Doc<"providers">> => {
        const provider = await ctx.db.get(providerId);
        if (!provider) {
            throw new Error("Provider not found");
        }

        return provider;
    },
});

export const deleteProvider = mutation({
    args: { providerId: v.id("providers") },
    handler: async (
        ctx,
        { providerId },
    ): Promise<{ deleted: boolean }> => {
        const provider = await ctx.db.get(providerId);
        if (!provider) {
            throw new Error("Provider not found");
        }

        // Delete associated provider agent
        const providerAgent = await ctx.db
            .query("providerAgents")
            .withIndex("by_providerId", (q) => q.eq("providerId", providerId))
            .unique();
        if (providerAgent) {
            await ctx.db.delete(providerAgent._id);
        }

        // Delete associated models
        const models = await ctx.db
            .query("models")
            .withIndex("by_providerId", (q) => q.eq("providerId", providerId))
            .take(500);
        for (const model of models) {
            await ctx.db.delete(model._id);
        }

        // Delete associated favorites
        const favorites = await ctx.db
            .query("modelFavorites")
            .withIndex("by_providerId", (q) => q.eq("providerId", providerId))
            .take(500);
        for (const favorite of favorites) {
            await ctx.db.delete(favorite._id);
        }

        await ctx.db.delete(providerId);
        return { deleted: true };
    },
});

export const upsertProvider = mutation({
    args: {
        providerId: v.optional(v.id("providers")),
        provider: providerInputValidator,
    },
    handler: async (
        ctx,
        { providerId, provider },
    ): Promise<{ providerId: Id<"providers"> }> => {
        const now = Date.now();
        const normalizedProvider = normalizeProviderInput(provider);

        const providerWithSlug = await ctx.db
            .query("providers")
            .withIndex("by_slug", (q) => q.eq("slug", normalizedProvider.slug))
            .unique();

        const slugConflict = resolveProviderSlugConflict({
            requestedProviderId: providerId,
            existingProviderId: providerWithSlug?._id ?? null,
        });
        if (slugConflict) {
            throw new Error(slugConflict);
        }

        let savedProviderId: Id<"providers">;
        if (providerId !== undefined) {
            const existingProvider = await ctx.db.get(providerId);
            if (!existingProvider) {
                throw new Error("Provider not found");
            }

            // When updating, preserve the existing API key if the new one is empty
            const patchData = {
                ...normalizedProvider,
                apiKey: normalizedProvider.apiKey || existingProvider.apiKey,
                updatedAt: now,
            };

            savedProviderId = providerId;
            await ctx.db.patch(providerId, patchData);
        } else if (providerWithSlug) {
            throw new Error("Another provider already uses this slug");
        } else {
            savedProviderId = await ctx.db.insert("providers", {
                ...normalizedProvider,
                createdAt: now,
                updatedAt: now,
            });
        }

        const existingAgent = await ctx.db
            .query("providerAgents")
            .withIndex("by_providerId", (q) => q.eq("providerId", savedProviderId))
            .unique();

        if (!existingAgent) {
            await ctx.db.insert("providerAgents", {
                providerId: savedProviderId,
                status: "stopped",
                enabled: false,
                threadId: null,
                modelCount: 0,
                lastStartedAt: null,
                lastStoppedAt: null,
                lastRunAt: null,
                lastSyncedAt: null,
                lastError: null,
                lastMessage: null,
                updatedAt: now,
            });
        }

        return { providerId: savedProviderId };
    },
});

export const cleanupProvidersBySlugPrefix = internalMutation({
    args: {
        slugPrefix: v.string(),
    },
    handler: async (
        ctx,
        { slugPrefix },
    ): Promise<{
        deletedProviderIds: Id<"providers">[];
        deletedProviderCount: number;
        deletedModelCount: number;
        deletedAgentCount: number;
        deletedSessionCount: number;
        deletedMessageCount: number;
    }> => {
        const normalizedPrefix = slugPrefix.trim().toLowerCase();
        if (!normalizedPrefix) {
            throw new Error("slugPrefix is required");
        }

        const providers = await ctx.db.query("providers").order("asc").take(500);
        const matchingProviders = providers.filter((provider) =>
            provider.slug.startsWith(normalizedPrefix),
        );

        const deletedProviderIds: Id<"providers">[] = [];
        let deletedModelCount = 0;
        let deletedAgentCount = 0;
        let deletedSessionCount = 0;
        let deletedMessageCount = 0;

        for (const provider of matchingProviders) {
            deletedProviderIds.push(provider._id);

            const providerAgent = await ctx.db
                .query("providerAgents")
                .withIndex("by_providerId", (q) => q.eq("providerId", provider._id))
                .unique();

            if (providerAgent) {
                await ctx.db.delete(providerAgent._id);
                deletedAgentCount += 1;
            }

            const models = await ctx.db
                .query("models")
                .withIndex("by_providerId", (q) => q.eq("providerId", provider._id))
                .take(500);

            for (const model of models) {
                await ctx.db.delete(model._id);
                deletedModelCount += 1;
            }

            const favoriteModels = await ctx.db
                .query("modelFavorites")
                .withIndex("by_providerId", (q) => q.eq("providerId", provider._id))
                .take(500);

            for (const favoriteModel of favoriteModels) {
                await ctx.db.delete(favoriteModel._id);
            }

            const sessions = (await ctx.db
                .query("chatSessions")
                .order("asc")
                .take(500))
                .filter((session) => session.providerId === provider._id);

            for (const session of sessions) {
                const messages = await ctx.db
                    .query("chatMessages")
                    .withIndex("by_sessionId_and_createdAt", (q) =>
                        q.eq("sessionId", session._id),
                    )
                    .take(500);

                for (const message of messages) {
                    await ctx.db.delete(message._id);
                    deletedMessageCount += 1;
                }

                await ctx.db.delete(session._id);
                deletedSessionCount += 1;
            }

            await ctx.db.delete(provider._id);
        }

        return {
            deletedProviderIds,
            deletedProviderCount: deletedProviderIds.length,
            deletedModelCount,
            deletedAgentCount,
            deletedSessionCount,
            deletedMessageCount,
        };
    },
});
