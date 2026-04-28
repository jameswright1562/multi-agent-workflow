export type ChatRole = "user" | "assistant";
export type ChatSessionStatus = "idle" | "sending" | "error";

export type ChatModelSummary = {
  modelId: string;
  providerId: string;
  name: string;
  modelKey: string;
  discoveredAt: number;
  favorite: boolean;
};

export type ChatProviderSummary = {
  providerId: string;
  name: string;
  slug: string;
  baseUrl: string;
  updatedAt: number;
  apiKeyConfigured: boolean;
  models: ChatModelSummary[];
};

export type ChatSessionSummary = {
  sessionId: string;
  providerId: string;
  providerName: string;
  providerSlug: string;
  modelId: string;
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

export type ChatMessage = {
  _id: string;
  _creationTime: number;
  sessionId: string;
  role: ChatRole;
  content: string;
  thinking: string | null;
  modelKey: string | null;
  error: string | null;
  createdAt: number;
};

export type ChatWorkspace = {
  providers: ChatProviderSummary[];
  sessions: ChatSessionSummary[];
};

export type ChatSessionDetail = ChatSessionSummary & {
  provider: ChatProviderSummary;
  model: ChatModelSummary;
  messages: ChatMessage[];
};
