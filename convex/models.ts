import { internalMutation, mutation, query } from "./_generated/server";
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import {
    modelInputValidator,
    type ModelInput,
    type ProviderId,
} from "./schema";

type ModelListItem = {
    _id: Id<"models">;
    _creationTime: number;
    name: string;
    modelKey: string;
    providerId: Id<"providers">;
    discoveredAt: number;
    favorite: boolean;
};

function normalizeModels(models: ModelInput[]): ModelInput[] {
    const seen = new Set<string>();
    const normalizedModels: ModelInput[] = [];

    for (const model of models) {
        const modelKey = model.modelKey.trim();
        const name = model.name.trim() || modelKey;
        if (!modelKey || seen.has(modelKey)) {
            continue;
        }

        seen.add(modelKey);
        normalizedModels.push({ name, modelKey });
    }

    return normalizedModels.sort((left, right) =>
        left.modelKey.localeCompare(right.modelKey),
    );
}

function toModelListItem(
    model: Doc<"models">,
    favoriteModelKeys: Set<string>,
): ModelListItem {
    return {
        _id: model._id,
        _creationTime: model._creationTime,
        name: model.name,
        modelKey: model.modelKey,
        providerId: model.providerId,
        discoveredAt: model.discoveredAt,
        favorite: favoriteModelKeys.has(model.modelKey),
    };
}

function sortModelsByFavorite(left: ModelListItem, right: ModelListItem) {
    if (left.favorite !== right.favorite) {
        return left.favorite ? -1 : 1;
    }

    return left.modelKey.localeCompare(right.modelKey);
}

export const getModels = query({
    args: { providerId: v.id("providers") },
    handler: async (ctx, { providerId }): Promise<ModelListItem[]> => {
        const models = await ctx.db
            .query("models")
            .withIndex("by_providerId", (q) => q.eq("providerId", providerId))
            .order("asc")
            .take(200);
        const favorites = await ctx.db
            .query("modelFavorites")
            .withIndex("by_providerId", (q) => q.eq("providerId", providerId))
            .take(200);
        const favoriteModelKeys = new Set(
            favorites
                .filter((favorite) => favorite.favorite)
                .map((favorite) => favorite.modelKey),
        );

        return models
            .map((model) => toModelListItem(model, favoriteModelKeys))
            .sort(sortModelsByFavorite);
    },
});

export const setFavoriteModel = mutation({
    args: {
        providerId: v.id("providers"),
        modelId: v.id("models"),
        favorite: v.boolean(),
    },
    handler: async (
        ctx,
        { providerId, modelId, favorite },
    ): Promise<{ modelId: Id<"models">; favorite: boolean }> => {
        const model = await ctx.db.get(modelId);
        if (!model) {
            throw new Error("Model not found");
        }

        if (model.providerId !== providerId) {
            throw new Error("Model must belong to the selected provider");
        }

        const now = Date.now();
        const existing = await ctx.db
            .query("modelFavorites")
            .withIndex("by_providerId_and_modelKey", (q) =>
                q.eq("providerId", providerId).eq("modelKey", model.modelKey),
            )
            .unique();

        if (existing) {
            await ctx.db.patch(existing._id, {
                favorite,
                updatedAt: now,
            });
        } else {
            await ctx.db.insert("modelFavorites", {
                providerId,
                modelKey: model.modelKey,
                favorite,
                createdAt: now,
                updatedAt: now,
            });
        }

        return { modelId, favorite };
    },
});

export const replaceForProvider = internalMutation({
    args: {
        providerId: v.id("providers"),
        models: v.array(modelInputValidator),
    },
    handler: async (
        ctx,
        { providerId, models }: { providerId: ProviderId; models: ModelInput[] },
    ): Promise<{ modelCount: number; sampleModelKeys: string[] }> => {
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

        while (true) {
            const existingModels = await ctx.db
                .query("models")
                .withIndex("by_providerId", (q) => q.eq("providerId", providerId))
                .take(128);

            if (existingModels.length === 0) {
                break;
            }

            for (const existingModel of existingModels) {
                await ctx.db.delete(existingModel._id);
            }
        }

        const normalizedModels = normalizeModels(models);
        const now = Date.now();

        for (const model of normalizedModels) {
            await ctx.db.insert("models", {
                ...model,
                providerId,
                discoveredAt: now,
            });
        }

        await ctx.db.patch(providerAgent._id, {
            modelCount: normalizedModels.length,
            lastSyncedAt: now,
            lastError: null,
            updatedAt: now,
        });

        return {
            modelCount: normalizedModels.length,
            sampleModelKeys: normalizedModels
                .slice(0, 5)
                .map((model) => model.modelKey),
        };
    },
});
