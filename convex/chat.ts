import OpenAI from "openai";
import { internal as generatedInternal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import type { FunctionReference } from "convex/server";
import {
  type ActionCtx,
  action,
  internalMutation,
  internalQuery,
  mutation,
  query,
  type QueryCtx,
} from "./_generated/server";
import { v } from "convex/values";
import { buildMockChatResponse, isMockProvider } from "./mockProviders";
import { hasConfiguredProviderCredentials } from "./providerCredentials";

type ChatSessionId = string;
type ChatMessageId = string;
type ChatRole = "user" | "assistant";
type ChatSessionStatus = "idle" | "sending" | "error";

type ChatProviderSummary = {
  providerId: Id<"providers">;
  name: string;
  slug: string;
  baseUrl: string;
  updatedAt: number;
  apiKeyConfigured: boolean;
  models: ChatModelSummary[];
};

type ChatModelSummary = {
  modelId: Id<"models">;
  providerId: Id<"providers">;
  name: string;
  modelKey: string;
  discoveredAt: number;
  favorite: boolean;
};

type ChatSessionRecord = {
  _id: ChatSessionId;
  _creationTime: number;
  providerId: Id<"providers">;
  providerName: string;
  providerSlug: string;
  modelId: Id<"models">;
  modelName: string;
  modelKey: string;
  title: string;
  status: ChatSessionStatus;
  messageCount: number;
  lastMessageAt: number | null;
  lastMessagePreview: string | null;
  lastError: string | null;
  createdAt: number;
  updatedAt: number;
};

type ChatMessageRecord = {
  _id: ChatMessageId;
  _creationTime: number;
  sessionId: ChatSessionId;
  role: ChatRole;
  content: string;
  thinking: string | null;
  modelKey: string | null;
  error: string | null;
  createdAt: number;
};

type ChatSessionSummary = {
  sessionId: ChatSessionId;
  providerId: Id<"providers">;
  providerName: string;
  providerSlug: string;
  modelId: Id<"models">;
  modelName: string;
  modelKey: string;
  title: string;
  status: ChatSessionStatus;
  messageCount: number;
  lastMessageAt: number | null;
  lastMessagePreview: string | null;
  lastError: string | null;
  createdAt: number;
  updatedAt: number;
};

type ChatMessagePatch = {
  content?: string;
  thinking?: string | null;
  error?: string | null;
};

type ChatWorkspace = {
  providers: ChatProviderSummary[];
  sessions: ChatSessionSummary[];
};

type ChatSessionDetail = ChatSessionSummary & {
  provider: ChatProviderSummary;
  model: ChatModelSummary;
  messages: ChatMessageRecord[];
};

type ChatSendRuntime = {
  session: ChatSessionRecord;
  provider: Doc<"providers">;
  model: Doc<"models">;
  messages: ChatMessageRecord[];
};

type GetSendRuntimeRef = FunctionReference<
  "query",
  "internal",
  { sessionId: string },
  ChatSendRuntime
>;

type AppendMessageRef = FunctionReference<
  "mutation",
  "internal",
  {
    sessionId: string;
    role: ChatRole;
    content: string;
    thinking: string | null;
    modelKey: string | null;
    error: string | null;
  },
  { messageId: ChatMessageId; sessionId: ChatSessionId }
>;

type AppendAssistantPlaceholderRef = FunctionReference<
  "mutation",
  "internal",
  {
    sessionId: string;
    thinking: string | null;
    modelKey: string | null;
  },
  { messageId: ChatMessageId; sessionId: ChatSessionId }
>;

type PatchMessageRef = FunctionReference<
  "mutation",
  "internal",
  {
    messageId: ChatMessageId;
    content?: string;
    thinking?: string | null;
    error?: string | null;
  },
  { messageId: ChatMessageId }
>;

type PatchSessionStateRef = FunctionReference<
  "mutation",
  "internal",
  {
    sessionId: string;
    status: ChatSessionStatus;
    lastError: string | null;
  },
  { sessionId: ChatSessionId }
>;

type ChatDb = {
  get(
    id: string,
  ): Promise<ChatSessionRecord | ChatMessageRecord | Doc<"providers"> | Doc<"models"> | null>;
  query(table: "chatSessions" | "chatMessages"): {
    withIndex(
      indexName: string,
      callback: (q: {
        eq(field: string, value: string): unknown;
        gte(field: string, value: number): unknown;
      }) => unknown,
    ): {
      order(direction: "asc" | "desc"): {
        take(count: number): Promise<unknown[]>;
      };
    };
  };
  insert(table: "chatSessions" | "chatMessages", document: unknown): Promise<string>;
  patch(id: string, patch: unknown): Promise<void>;
};

const chatInternal = generatedInternal as unknown as {
  chat: {
    getSendRuntime: GetSendRuntimeRef;
    appendMessage: AppendMessageRef;
    appendAssistantPlaceholder: AppendAssistantPlaceholderRef;
    patchMessage: PatchMessageRef;
    patchSessionState: PatchSessionStateRef;
  };
  providerAuth: {
    resolveProviderAccessToken: any;
  };
};

const DEFAULT_SYSTEM_PROMPT =
  "You are a helpful assistant. Keep replies focused, accurate, and concise.";
const MAX_SESSION_LIST = 50;
const MAX_MESSAGE_HISTORY = 60;
const MAX_ASSISTANT_PREVIEW = 180;

function trimText(text: string, maxLength = MAX_ASSISTANT_PREVIEW) {
  const collapsed = text.replace(/\s+/g, " ").trim();
  if (collapsed.length <= maxLength) {
    return collapsed;
  }

  return `${collapsed.slice(0, maxLength - 1)}…`;
}

export function buildSessionPatchForPatchedMessage(
  message: Pick<ChatMessageRecord, "content" | "error" | "createdAt">,
  patch: ChatMessagePatch,
) {
  const nextContent = patch.content ?? message.content;
  const nextError = patch.error ?? message.error;
  const sessionPatch: {
    lastMessageAt?: number;
    lastMessagePreview?: string;
    lastError: string | null;
    updatedAt: number;
  } = {
    lastError: nextError,
    updatedAt: Date.now(),
  };

  if (patch.content !== undefined || nextContent.trim().length > 0) {
    sessionPatch.lastMessageAt = message.createdAt;
    sessionPatch.lastMessagePreview = trimText(
      nextContent,
      MAX_ASSISTANT_PREVIEW,
    );
  }

  return sessionPatch;
}

function normalizeSessionTitle(providerName: string, modelName: string, title?: string) {
  const trimmedTitle = title?.trim();
  if (trimmedTitle) {
    return trimmedTitle;
  }

  return `${providerName} · ${modelName}`;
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

function toSessionSummary(session: ChatSessionRecord): ChatSessionSummary {
  return {
    sessionId: session._id,
    providerId: session.providerId,
    providerName: session.providerName,
    providerSlug: session.providerSlug,
    modelId: session.modelId,
    modelName: session.modelName,
    modelKey: session.modelKey,
    title: session.title,
    status: session.status,
    messageCount: session.messageCount,
    lastMessageAt: session.lastMessageAt,
    lastMessagePreview: session.lastMessagePreview,
    lastError: session.lastError,
    createdAt: session.createdAt,
    updatedAt: session.updatedAt,
  };
}

function toProviderSummary(
  provider: Doc<"providers">,
  models: ChatModelSummary[] = [],
): ChatProviderSummary {
  return {
    providerId: provider._id,
    name: provider.name,
    slug: provider.slug,
    baseUrl: provider.baseUrl,
    updatedAt: provider.updatedAt,
    apiKeyConfigured: hasConfiguredProviderCredentials(provider),
    models,
  };
}

function toModelSummary(
  model: Doc<"models">,
  favoriteModelKeys: Set<string> = new Set(),
): ChatModelSummary {
  return {
    modelId: model._id,
    providerId: model.providerId,
    name: model.name,
    modelKey: model.modelKey,
    discoveredAt: model.discoveredAt,
    favorite: favoriteModelKeys.has(model.modelKey),
  };
}

function sortChatModels(left: ChatModelSummary, right: ChatModelSummary) {
  if (left.favorite !== right.favorite) {
    return left.favorite ? -1 : 1;
  }

  return left.modelKey.localeCompare(right.modelKey);
}

async function getChatSessionRecord(
  ctx: QueryCtx,
  sessionId: ChatSessionId,
): Promise<ChatSessionRecord> {
  const chatDb = ctx.db as unknown as ChatDb;
  const session = (await chatDb.get(sessionId)) as ChatSessionRecord | null;
  if (!session) {
    throw new Error("Chat session not found");
  }

  return session;
}

async function getLatestChatMessages(
  ctx: QueryCtx,
  sessionId: ChatSessionId,
): Promise<ChatMessageRecord[]> {
  const chatDb = ctx.db as unknown as ChatDb;
  const messages = (await chatDb
    .query("chatMessages")
    .withIndex("by_sessionId_and_createdAt", (q) =>
      q.eq("sessionId", sessionId),
    )
    .order("desc")
    .take(MAX_MESSAGE_HISTORY)) as ChatMessageRecord[];

  return messages.reverse();
}

async function getChatRuntime(ctx: ActionCtx, sessionId: ChatSessionId) {
  const session = (await ctx.runQuery(chatInternal.chat.getSendRuntime, {
    sessionId,
  })) as ChatSendRuntime;

  return session;
}

async function getSessionRuntimeForQuery(
  ctx: QueryCtx,
  sessionId: ChatSessionId,
): Promise<ChatSessionDetail> {
  const session = await getChatSessionRecord(ctx, sessionId);
  const provider = (await ctx.db.get(session.providerId)) as Doc<"providers"> | null;
  if (!provider) {
    throw new Error("Provider not found");
  }

  const model = (await ctx.db.get(session.modelId)) as Doc<"models"> | null;
  if (!model) {
    throw new Error("Model not found");
  }

  const messages = await getLatestChatMessages(ctx, sessionId);

  return {
    ...toSessionSummary(session),
    provider: toProviderSummary(provider),
    model: toModelSummary(model),
    messages,
  };
}

export const getWorkspace = query({
  args: {},
  handler: async (ctx): Promise<ChatWorkspace> => {
    const chatDb = ctx.db as unknown as ChatDb;
    const providers = (await ctx.db.query("providers").order("asc").take(100)) as Doc<"providers">[];
    const models = (await ctx.db.query("models").order("asc").take(500)) as Doc<"models">[];
    const favorites = await ctx.db.query("modelFavorites").order("asc").take(500);
    const sessions = (await chatDb
      .query("chatSessions")
      .withIndex("by_updatedAt", (q) => q.gte("updatedAt", 0))
      .order("desc")
      .take(MAX_SESSION_LIST)) as ChatSessionRecord[];

    const modelsByProvider = new Map<Id<"providers">, ChatModelSummary[]>();
    const favoritesByProvider = new Map<Id<"providers">, Set<string>>();
    for (const favorite of favorites) {
      if (!favorite.favorite) {
        continue;
      }

      const current =
        favoritesByProvider.get(favorite.providerId) ?? new Set<string>();
      current.add(favorite.modelKey);
      favoritesByProvider.set(favorite.providerId, current);
    }

    for (const model of models) {
      const current = modelsByProvider.get(model.providerId) ?? [];
      current.push(toModelSummary(model, favoritesByProvider.get(model.providerId)));
      modelsByProvider.set(model.providerId, current);
    }

    return {
      providers: providers.map((provider) =>
        toProviderSummary(
          provider,
          (modelsByProvider.get(provider._id) ?? []).sort(sortChatModels),
        ),
      ),
      sessions: sessions.map(toSessionSummary),
    };
  },
});

export const listSessions = query({
  args: {},
  handler: async (ctx): Promise<ChatSessionSummary[]> => {
    const chatDb = ctx.db as unknown as ChatDb;
    const sessions = (await chatDb
      .query("chatSessions")
      .withIndex("by_updatedAt", (q) => q.gte("updatedAt", 0))
      .order("desc")
      .take(MAX_SESSION_LIST)) as ChatSessionRecord[];

    return sessions.map(toSessionSummary);
  },
});

export const getSession = query({
  args: { sessionId: v.string() },
  handler: async (ctx, { sessionId }): Promise<ChatSessionDetail> => {
    return await getSessionRuntimeForQuery(ctx, sessionId);
  },
});

export const createSession = mutation({
  args: {
    providerId: v.id("providers"),
    modelId: v.id("models"),
    title: v.optional(v.string()),
  },
  handler: async (
    ctx,
    { providerId, modelId, title },
  ): Promise<{ sessionId: ChatSessionId; session: ChatSessionSummary }> => {
    const chatDb = ctx.db as unknown as ChatDb;
    const provider = await ctx.db.get(providerId);
    if (!provider) {
      throw new Error("Provider not found");
    }

    const model = await ctx.db.get(modelId);
    if (!model) {
      throw new Error("Model not found");
    }

    if (model.providerId !== providerId) {
      throw new Error("That model does not belong to the selected provider");
    }

    const now = Date.now();
    const sessionId = (await chatDb.insert("chatSessions", {
      providerId: provider._id,
      providerName: provider.name,
      providerSlug: provider.slug,
      modelId: model._id,
      modelName: model.name,
      modelKey: model.modelKey,
      title: normalizeSessionTitle(provider.name, model.name, title),
      status: "idle",
      messageCount: 0,
      lastMessageAt: null,
      lastMessagePreview: null,
      lastError: null,
      createdAt: now,
      updatedAt: now,
    })) as ChatSessionId;

    const session = (await chatDb.get(sessionId)) as ChatSessionRecord | null;
    if (!session) {
      throw new Error("Session was not created");
    }

    return {
      sessionId,
      session: toSessionSummary(session),
    };
  },
});

export const sendMessage = action({
  args: {
    sessionId: v.string(),
    content: v.string(),
  },
  handler: async (
    ctx,
    { sessionId, content },
  ): Promise<{
    sessionId: ChatSessionId;
    assistantMessageId: ChatMessageId;
    assistantPreview: string;
  }> => {
    const trimmedContent = content.trim();
    if (!trimmedContent) {
      throw new Error("Message content cannot be empty");
    }

    const runtime = await getChatRuntime(ctx, sessionId);
    if (runtime.session.status === "sending") {
      throw new Error("This chat is already sending a message");
    }

    try {
      await ctx.runMutation(chatInternal.chat.patchSessionState, {
        sessionId,
        status: "sending",
        lastError: null,
      });

      await ctx.runMutation(chatInternal.chat.appendMessage, {
        sessionId,
        role: "user",
        content: trimmedContent,
        thinking: null,
        modelKey: null,
        error: null,
      });

      const refreshedRuntime = await getChatRuntime(ctx, sessionId);
      const conversation = refreshedRuntime.messages
        .slice(-MAX_MESSAGE_HISTORY)
        .map((message) => ({
          role: message.role,
          content: message.content,
        }));

      const assistantMessage = await ctx.runMutation(chatInternal.chat.appendAssistantPlaceholder, {
        sessionId,
        thinking: appendThinkingLine(
          null,
          `Preparing response with ${refreshedRuntime.provider.name}/${refreshedRuntime.model.modelKey}.`,
        ),
        modelKey: refreshedRuntime.model.modelKey,
      });

      let assistantThinking = appendThinkingLine(
        null,
        `Preparing response with ${refreshedRuntime.provider.name}/${refreshedRuntime.model.modelKey}.`,
      );
      let assistantContent = "";

      if (isMockProvider(refreshedRuntime.provider)) {
        assistantThinking = appendThinkingLine(
          assistantThinking,
          "Using mock provider response path.",
        );
        assistantContent = buildMockChatResponse({
          providerName: refreshedRuntime.provider.name,
          modelKey: refreshedRuntime.model.modelKey,
          prompt: trimmedContent,
        });
        assistantThinking = appendThinkingLine(
          assistantThinking,
          `Completed response (${assistantContent.length} chars).`,
        );
        await ctx.runMutation(chatInternal.chat.patchMessage, {
          messageId: assistantMessage.messageId,
          content: assistantContent,
          thinking: assistantThinking,
          error: null,
        });
      } else {
        const auth = await ctx.runAction(
          chatInternal.providerAuth.resolveProviderAccessToken,
          { providerId: refreshedRuntime.provider._id },
        );
        assistantThinking = appendThinkingLine(
          assistantThinking,
          "Connected to provider. Streaming assistant output...",
        );
        await ctx.runMutation(chatInternal.chat.patchMessage, {
          messageId: assistantMessage.messageId,
          thinking: assistantThinking,
        });
        const stream = await new OpenAI({
          apiKey: auth.token,
          baseURL: refreshedRuntime.provider.baseUrl,
        }).chat.completions.create({
          model: refreshedRuntime.model.modelKey,
          messages: [{ role: "system", content: DEFAULT_SYSTEM_PROMPT }, ...conversation],
          stream: true,
        });
        let lastFlushedAt = Date.now();
        for await (const chunk of stream) {
          const delta = chunk.choices[0]?.delta?.content ?? "";
          if (!delta) {
            continue;
          }
          assistantContent += delta;
          if (Date.now() - lastFlushedAt > 300) {
            assistantThinking = appendThinkingLine(
              assistantThinking,
              `Streaming... ${assistantContent.length} chars received.`,
            );
            await ctx.runMutation(chatInternal.chat.patchMessage, {
              messageId: assistantMessage.messageId,
              content: assistantContent,
              thinking: assistantThinking,
            });
            lastFlushedAt = Date.now();
          }
        }
      }
      assistantContent = assistantContent.trim();
      if (!assistantContent) {
        throw new Error("The selected provider returned an empty assistant response");
      }
      assistantThinking = appendThinkingLine(
        assistantThinking,
        `Completed response (${assistantContent.length} chars).`,
      );
      await ctx.runMutation(chatInternal.chat.patchMessage, {
        messageId: assistantMessage.messageId,
        content: assistantContent,
        thinking: assistantThinking,
        error: null,
      });

      await ctx.runMutation(chatInternal.chat.patchSessionState, {
        sessionId,
        status: "idle",
        lastError: null,
      });

      return {
        sessionId,
        assistantMessageId: assistantMessage.messageId,
        assistantPreview: trimText(assistantContent),
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown chat error";
      await ctx.runMutation(chatInternal.chat.patchSessionState, {
        sessionId,
        status: "error",
        lastError: message,
      });

      throw error;
    }
  },
});

export const getSessionRuntime = internalQuery({
  args: { sessionId: v.string() },
  handler: async (ctx, { sessionId }): Promise<ChatSessionDetail> => {
    return await getSessionRuntimeForQuery(ctx, sessionId);
  },
});

export const getSendRuntime = internalQuery({
  args: { sessionId: v.string() },
  handler: async (ctx, { sessionId }): Promise<ChatSendRuntime> => {
    const chatDb = ctx.db as unknown as ChatDb;
    const session = (await chatDb.get(sessionId)) as ChatSessionRecord | null;
    if (!session) {
      throw new Error("Chat session not found");
    }

    const provider = (await ctx.db.get(session.providerId)) as Doc<"providers"> | null;
    if (!provider) {
      throw new Error("Provider not found");
    }

    const model = (await ctx.db.get(session.modelId)) as Doc<"models"> | null;
    if (!model) {
      throw new Error("Model not found");
    }

    const messages = await getLatestChatMessages(ctx, sessionId);

    return {
      session,
      provider,
      model,
      messages,
    };
  },
});

export const appendMessage = internalMutation({
  args: {
    sessionId: v.string(),
    role: v.union(v.literal("user"), v.literal("assistant")),
    content: v.string(),
    thinking: v.union(v.string(), v.null()),
    modelKey: v.union(v.string(), v.null()),
    error: v.union(v.string(), v.null()),
  },
  handler: async (
    ctx,
    { sessionId, role, content, thinking, modelKey, error },
  ): Promise<{ messageId: ChatMessageId; sessionId: ChatSessionId }> => {
    const chatDb = ctx.db as unknown as ChatDb;
    const session = (await chatDb.get(sessionId)) as ChatSessionRecord | null;
    if (!session) {
      throw new Error("Chat session not found");
    }

    const now = Date.now();
    const messageId = (await chatDb.insert("chatMessages", {
      sessionId,
      role,
      content: content.trim(),
      thinking,
      modelKey,
      error,
      createdAt: now,
    })) as ChatMessageId;

    await chatDb.patch(sessionId, {
      messageCount: session.messageCount + 1,
      lastMessageAt: now,
      lastMessagePreview: trimText(content, MAX_ASSISTANT_PREVIEW),
      lastError: error,
      updatedAt: now,
    });

    return {
      messageId,
      sessionId,
    };
  },
});

export const appendAssistantPlaceholder = internalMutation({
  args: {
    sessionId: v.string(),
    thinking: v.union(v.string(), v.null()),
    modelKey: v.union(v.string(), v.null()),
  },
  handler: async (
    ctx,
    { sessionId, thinking, modelKey },
  ): Promise<{ messageId: ChatMessageId; sessionId: ChatSessionId }> => {
    const chatDb = ctx.db as unknown as ChatDb;
    const session = (await chatDb.get(sessionId)) as ChatSessionRecord | null;
    if (!session) {
      throw new Error("Chat session not found");
    }

    const now = Date.now();
    const messageId = (await chatDb.insert("chatMessages", {
      sessionId,
      role: "assistant",
      content: "",
      thinking,
      modelKey,
      error: null,
      createdAt: now,
    })) as ChatMessageId;

    // Don't update lastMessagePreview for placeholder - keeps previous user message visible
    await chatDb.patch(sessionId, {
      messageCount: session.messageCount + 1,
      lastMessageAt: now,
      lastError: null,
      updatedAt: now,
    });

    return {
      messageId,
      sessionId,
    };
  },
});

export const patchMessage = internalMutation({
  args: {
    messageId: v.string(),
    content: v.optional(v.string()),
    thinking: v.optional(v.union(v.string(), v.null())),
    error: v.optional(v.union(v.string(), v.null())),
  },
  handler: async (
    ctx,
    { messageId, content, thinking, error },
  ): Promise<{ messageId: ChatMessageId }> => {
    const chatDb = ctx.db as unknown as ChatDb;
    const existing = (await chatDb.get(messageId)) as ChatMessageRecord | null;
    if (!existing) {
      throw new Error("Chat message not found");
    }

    const patch: Partial<ChatMessageRecord> = {};
    if (content !== undefined) {
      patch.content = content;
    }
    if (thinking !== undefined) {
      patch.thinking = thinking;
    }
    if (error !== undefined) {
      patch.error = error;
    }
    await chatDb.patch(messageId, patch);

    if (existing.role === "assistant") {
      await chatDb.patch(
        existing.sessionId,
        buildSessionPatchForPatchedMessage(existing, {
          content,
          thinking,
          error,
        }),
      );
    }

    return { messageId };
  },
});

export const patchSessionState = internalMutation({
  args: {
    sessionId: v.string(),
    status: v.union(v.literal("idle"), v.literal("sending"), v.literal("error")),
    lastError: v.union(v.string(), v.null()),
  },
  handler: async (
    ctx,
    { sessionId, status, lastError },
  ): Promise<{ sessionId: ChatSessionId }> => {
    const chatDb = ctx.db as unknown as ChatDb;
    const session = (await chatDb.get(sessionId)) as ChatSessionRecord | null;
    if (!session) {
      throw new Error("Chat session not found");
    }

    const now = Date.now();
    await chatDb.patch(sessionId, {
      status,
      lastError,
      updatedAt: now,
    });

    return { sessionId };
  },
});
