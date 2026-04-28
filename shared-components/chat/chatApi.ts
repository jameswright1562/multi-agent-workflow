import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import type { DefaultFunctionArgs, FunctionReference } from "convex/server";
import type {
  ChatSessionDetail,
  ChatSessionSummary,
  ChatWorkspace,
} from "./types";

type ChatQueryRef<Args extends DefaultFunctionArgs, Return> = FunctionReference<
  "query",
  "public",
  Args,
  Return
>;
type ChatMutationRef<Args extends DefaultFunctionArgs, Return> = FunctionReference<
  "mutation",
  "public",
  Args,
  Return
>;
type ChatActionRef<Args extends DefaultFunctionArgs, Return> = FunctionReference<
  "action",
  "public",
  Args,
  Return
>;

type ChatApi = {
  chat: {
    getWorkspace: ChatQueryRef<{}, ChatWorkspace>;
    listSessions: ChatQueryRef<{}, ChatSessionSummary[]>;
    getSession: ChatQueryRef<{ sessionId: string }, ChatSessionDetail>;
    createSession: ChatMutationRef<
      {
        providerId: Id<"providers">;
        modelId: Id<"models">;
        title?: string;
      },
      { sessionId: string; session: ChatSessionSummary }
    >;
    sendMessage: ChatActionRef<
      { sessionId: string; content: string },
      {
        sessionId: string;
        assistantMessageId: string;
        assistantPreview: string;
      }
    >;
  };
  models: {
    setFavoriteModel: ChatMutationRef<
      {
        providerId: Id<"providers">;
        modelId: Id<"models">;
        favorite: boolean;
      },
      { modelId: Id<"models">; favorite: boolean }
    >;
  };
};

export const chatApi = api as unknown as ChatApi;
