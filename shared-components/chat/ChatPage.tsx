import { type FormEvent, useEffect, useRef, useState } from "react";
import { useAction, useMutation, useQuery } from "convex/react";
import type { Id } from "../../convex/_generated/dataModel";
import { chatApi } from "./chatApi";
import type {
  ChatMessage,
  ChatModelSummary,
  ChatSessionDetail,
  ChatSessionSummary,
  ChatWorkspace,
} from "./types";
import "./chat.css";

type ChatPageProps = {
  className?: string;
};

type SessionFormState = {
  providerId: string;
  modelId: string;
  title: string;
};

type SessionCreateResult = {
  sessionId: string;
  session: ChatSessionSummary;
};

type SendMessageResult = {
  sessionId: string;
  assistantMessageId: string;
  assistantPreview: string;
};

const initialSessionForm: SessionFormState = {
  providerId: "",
  modelId: "",
  title: "",
};

function formatTimestamp(timestamp: number | null) {
  if (timestamp === null) {
    return "No messages yet";
  }

  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(timestamp);
}

function shorten(text: string, maxLength = 140) {
  const collapsed = text.replace(/\s+/g, " ").trim();
  if (collapsed.length <= maxLength) {
    return collapsed;
  }

  return `${collapsed.slice(0, maxLength - 1)}…`;
}

function statusLabel(status: ChatSessionSummary["status"]) {
  switch (status) {
    case "sending":
      return "Sending";
    case "error":
      return "Needs attention";
    default:
      return "Ready";
  }
}

function MessageBubble({
  message,
}: {
  message: ChatMessage;
}) {
  return (
    <article className={`message-row message-row-${message.role}`}>
      <div className={`message-bubble message-bubble-${message.role}`}>
        <div className="message-meta">
          <span>{message.role}</span>
          {message.modelKey ? <span>{message.modelKey}</span> : null}
        </div>
        {message.role === "assistant" && message.thinking ? (
          <details className="message-thinking">
            <summary>Thinking</summary>
            <pre>{message.thinking}</pre>
          </details>
        ) : null}
        <p className="message-content">{message.content}</p>
        {message.error ? <p className="message-error">{message.error}</p> : null}
      </div>
    </article>
  );
}

export function ChatPage({ className }: ChatPageProps) {
  const workspace = useQuery(chatApi.chat.getWorkspace, {}) as
    | ChatWorkspace
    | undefined;
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [isConversationOpen, setIsConversationOpen] = useState(false);
  const [sessionForm, setSessionForm] =
    useState<SessionFormState>(initialSessionForm);
  const [draftPrompt, setDraftPrompt] = useState("");
  const [feedback, setFeedback] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const sessionDetail = useQuery(
    chatApi.chat.getSession,
    activeSessionId && isConversationOpen
      ? { sessionId: activeSessionId }
      : "skip",
  ) as ChatSessionDetail | undefined;

  const createSession = useMutation(chatApi.chat.createSession) as (
    args: {
      providerId: Id<"providers">;
      modelId: Id<"models">;
      title?: string;
    },
  ) => Promise<SessionCreateResult>;
  const setFavoriteModel = useMutation(chatApi.models.setFavoriteModel) as (
    args: {
      providerId: Id<"providers">;
      modelId: Id<"models">;
      favorite: boolean;
    },
  ) => Promise<{ modelId: Id<"models">; favorite: boolean }>;

  const sendMessage = useAction(chatApi.chat.sendMessage) as (
    args: {
      sessionId: string;
      content: string;
    },
  ) => Promise<SendMessageResult>;

  const providers = workspace?.providers ?? [];
  const sessions = workspace?.sessions ?? [];
  const messageCount = sessionDetail?.messages.length ?? 0;
  const hasActiveConversation = Boolean(sessionDetail);

  const selectedProvider =
    providers.find((provider) => provider.providerId === sessionForm.providerId) ??
    providers[0] ??
    null;
  const availableModels = selectedProvider?.models ?? [];
  const hasSessionComposerChoices = providers.length > 0 && availableModels.length > 0;

  useEffect(() => {
    if (!workspace) {
      return;
    }

    const firstSession = workspace.sessions[0];
    if (firstSession && !activeSessionId) {
      setActiveSessionId(firstSession.sessionId);
      setIsConversationOpen(true);
    }
  }, [workspace, activeSessionId, setActiveSessionId, setIsConversationOpen]);

  useEffect(() => {
    if (!workspace || workspace.providers.length === 0) {
      return;
    }

    setSessionForm((current) => {
      const provider =
        workspace.providers.find((item) => item.providerId === current.providerId) ??
        workspace.providers[0];
      if (!provider) {
        return current;
      }

      const model =
        provider.models.find((item) => item.modelId === current.modelId) ??
        provider.models[0] ??
        null;

      if (
        provider.providerId === current.providerId &&
        (model?.modelId ?? "") === current.modelId
      ) {
        return current;
      }

      return {
        providerId: provider.providerId,
        modelId: model?.modelId ?? "",
        title: current.title,
      };
    });
  }, [workspace]);

  useEffect(() => {
    if (!sessionDetail) {
      return;
    }

    messagesEndRef.current?.scrollIntoView?.({ behavior: "smooth", block: "end" });
  }, [messageCount, activeSessionId]);

  async function handleCreateSession(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!sessionForm.providerId || !sessionForm.modelId) {
      setFeedback("Pick a provider and model before starting a session.");
      return;
    }

    setIsCreating(true);
    setFeedback(null);

    try {
      const payload: {
        providerId: Id<"providers">;
        modelId: Id<"models">;
        title?: string;
      } = {
        providerId: sessionForm.providerId as Id<"providers">,
        modelId: sessionForm.modelId as Id<"models">,
      };

      const trimmedTitle = sessionForm.title.trim();
      if (trimmedTitle) {
        payload.title = trimmedTitle;
      }

      const result = await createSession(payload);
      setActiveSessionId(result.sessionId);
      setIsConversationOpen(true);
      setSessionForm((current) => ({ ...current, title: "" }));
      setFeedback(`Started ${result.session.title}.`);
    } catch (error) {
      setFeedback(
        error instanceof Error ? error.message : "Unable to start the session.",
      );
    } finally {
      setIsCreating(false);
    }
  }

  async function handleSendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!activeSessionId) {
      setFeedback("Start a session before sending a message.");
      return;
    }

    const trimmedPrompt = draftPrompt.trim();
    if (!trimmedPrompt) {
      setFeedback("Type a prompt before sending.");
      return;
    }

    setIsSending(true);
    setFeedback(null);

    try {
      await sendMessage({
        sessionId: activeSessionId,
        content: trimmedPrompt,
      });
      setDraftPrompt("");
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : "Message send failed.");
    } finally {
      setIsSending(false);
    }
  }

  function handleProviderChange(providerId: string) {
    const provider =
      providers.find((item) => item.providerId === providerId) ?? providers[0] ?? null;
    const modelId = provider?.models[0]?.modelId ?? "";

    setSessionForm((current) => ({
      ...current,
      providerId: provider?.providerId ?? "",
      modelId,
    }));
  }

  function handleModelChange(modelId: string) {
    setSessionForm((current) => ({
      ...current,
      modelId,
    }));
  }

  async function handleFavoriteModel(model: ChatModelSummary) {
    setFeedback(null);

    try {
      await setFavoriteModel({
        providerId: model.providerId as Id<"providers">,
        modelId: model.modelId as Id<"models">,
        favorite: !model.favorite,
      });
      setFeedback(
        !model.favorite
          ? `${model.name} is now a favorite model.`
          : `${model.name} is no longer a favorite model.`,
      );
    } catch (error) {
      setFeedback(
        error instanceof Error ? error.message : "Unable to update favorite model.",
      );
    }
  }

  return (
    <main className={["chat-shell", className].filter(Boolean).join(" ")}>
      <section className="chat-hero">
        <div className="chat-hero-copy">
          <p className="chat-eyebrow">Provider-backed chat</p>
          <h1>Pick a provider, choose a model, and keep the conversation state in Convex.</h1>
          <p className="chat-lede">
            Sessions are persisted separately from providers, so model selection happens
            exactly when a chat starts. The chat UI keeps the session list, thread, and
            message composer in sync without assuming any auth wiring.
          </p>
        </div>

        <div className="chat-stats">
          <article className="chat-stat-card">
            <span>Providers</span>
            <strong>{providers.length}</strong>
          </article>
          <article className="chat-stat-card">
            <span>Sessions</span>
            <strong>{sessions.length}</strong>
          </article>
          <article className="chat-stat-card">
            <span>Models</span>
            <strong>
              {providers.reduce(
                (sum, provider) => sum + provider.models.length,
                0,
              )}
            </strong>
          </article>
        </div>
      </section>

      <section
        className={[
          "chat-grid",
          hasActiveConversation ? "" : "chat-grid-empty",
        ]
          .filter(Boolean)
          .join(" ")}
      >
        <aside className="chat-sidebar">
          <section className="chat-panel">
            <div className="panel-heading">
              <p className="chat-eyebrow">Start Session</p>
              <h2>Choose provider and model</h2>
            </div>

            <form className="chat-form" onSubmit={handleCreateSession}>
              <label>
                <span>Provider</span>
                <select
                  value={sessionForm.providerId}
                  onChange={(event) => {
                    const nextProviderId = event.currentTarget.value;
                    handleProviderChange(nextProviderId);
                  }}
                  disabled={providers.length === 0}
                >
                  {providers.length > 0 ? <option value="">Choose a provider</option> : null}
                  {providers.length === 0 ? (
                    <option value="">No providers available</option>
                  ) : (
                    providers.map((provider) => (
                      <option key={provider.providerId} value={provider.providerId}>
                        {provider.name}
                      </option>
                    ))
                  )}
                </select>
              </label>

              <label>
                <span>Model</span>
                <select
                  value={sessionForm.modelId}
                  onChange={(event) => {
                    const nextModelId = event.currentTarget.value;
                    handleModelChange(nextModelId);
                  }}
                  disabled={availableModels.length === 0}
                >
                  {availableModels.length > 0 ? <option value="">Choose a model</option> : null}
                  {availableModels.length === 0 ? (
                    <option value="">Sync models for this provider first</option>
                  ) : (
                    availableModels.map((model) => (
                      <option key={model.modelId} value={model.modelId}>
                        {model.favorite ? "★ " : ""}
                        {model.name} ({model.modelKey})
                      </option>
                    ))
                  )}
                </select>
                {availableModels.length > 0 ? (
                  <div className="chat-model-favorites">
                    {availableModels.slice(0, 8).map((model) => (
                      <button
                        className={`chat-favorite-button ${
                          model.favorite ? "is-favorite" : ""
                        }`}
                        key={model.modelId}
                        onClick={() => handleFavoriteModel(model)}
                        type="button"
                      >
                        {model.favorite ? "★" : "☆"} {model.name}
                      </button>
                    ))}
                  </div>
                ) : null}
              </label>

              <label>
                <span>Session title</span>
                <input
                  value={sessionForm.title}
                  onChange={(event) => {
                    const nextTitle = event.currentTarget.value;
                    setSessionForm((current) => ({
                      ...current,
                      title: nextTitle,
                    }));
                  }}
                  placeholder="Support triage"
                />
              </label>

              <button
                className="chat-primary-button"
                type="submit"
                disabled={isCreating || !hasSessionComposerChoices}
              >
                {isCreating ? "Starting..." : "Start session"}
              </button>
            </form>

            {!hasSessionComposerChoices ? (
              <p className="chat-note">
                You need at least one provider with synced models before a session can
                start.
              </p>
            ) : null}
          </section>

          <section className="chat-panel chat-session-list-panel">
            <div className="panel-heading">
              <p className="chat-eyebrow">Sessions</p>
              <h2>Recent threads</h2>
            </div>

            <div className="chat-session-list">
              {workspace === undefined ? (
                <div className="chat-empty-state">Loading sessions…</div>
              ) : sessions.length === 0 ? (
                <div className="chat-empty-state">
                  No chat sessions yet. Start one from the form above.
                </div>
              ) : (
                sessions.map((session) => (
                  <button
                    key={session.sessionId}
                    type="button"
                    className={`chat-session-item ${
                      isConversationOpen && session.sessionId === activeSessionId
                        ? "chat-session-item-active"
                        : ""
                    }`}
                    onClick={() => {
                      setActiveSessionId(session.sessionId);
                      setIsConversationOpen(true);
                    }}
                  >
                    <div className="chat-session-item-top">
                      <div>
                        <h3>{session.title}</h3>
                        <p>
                          {session.providerName} · {session.modelKey}
                        </p>
                      </div>
                      <span className={`chat-status-pill chat-status-${session.status}`}>
                        {statusLabel(session.status)}
                      </span>
                    </div>
                    <p className="chat-session-preview">
                      {shorten(session.lastMessagePreview ?? "No messages yet.")}
                    </p>
                    <div className="chat-session-meta">
                      <span>{session.messageCount} messages</span>
                      <span>{formatTimestamp(session.lastMessageAt)}</span>
                    </div>
                    {session.lastError ? (
                      <p className="chat-session-error">{session.lastError}</p>
                    ) : null}
                  </button>
                ))
              )}
            </div>
          </section>
        </aside>

        <section
          className={[
            "chat-panel",
            "chat-thread-panel",
            hasActiveConversation ? "" : "chat-thread-panel-empty",
          ]
            .filter(Boolean)
            .join(" ")}
        >
          <div className="panel-heading chat-thread-heading">
            <div>
              <p className="chat-eyebrow">Conversation</p>
              <h2>
                {sessionDetail?.title ??
                  "Select a session to read or continue the thread"}
              </h2>
              {sessionDetail ? (
                <p className="chat-thread-subtitle">
                  {sessionDetail.providerName} · {sessionDetail.modelName}
                </p>
              ) : null}
            </div>
            {sessionDetail ? (
              <div className="chat-thread-actions">
                <div className="chat-thread-meta">
                  <span className={`chat-status-pill chat-status-${sessionDetail.status}`}>
                    {statusLabel(sessionDetail.status)}
                  </span>
                  <span>{sessionDetail.messageCount} messages</span>
                </div>
                <button
                  aria-label="Close conversation"
                  className="chat-close-button"
                  onClick={() => setIsConversationOpen(false)}
                  title="Close conversation"
                  type="button"
                >
                  ×
                </button>
              </div>
            ) : null}
          </div>

          {sessionDetail ? (
            <>
              <div className="chat-message-list">
                {sessionDetail.messages.length === 0 ? (
                  <div className="chat-empty-state">
                    This thread is ready. Send the first prompt below.
                  </div>
                ) : (
                  sessionDetail.messages.map((message) => (
                    <MessageBubble key={message._id} message={message} />
                  ))
                )}
                <div ref={messagesEndRef} />
              </div>

              <form className="chat-composer" onSubmit={handleSendMessage}>
                <label>
                  <span>Send a prompt</span>
                  <textarea
                    value={draftPrompt}
                    onChange={(event) => {
                      setDraftPrompt(event.currentTarget.value);
                    }}
                    placeholder="Ask the selected provider/model something useful..."
                    rows={4}
                    disabled={isSending || sessionDetail.status === "sending"}
                  />
                </label>

                <div className="chat-composer-footer">
                  <p className="chat-note">
                    {sessionDetail.status === "sending"
                      ? "Waiting for the provider response..."
                      : "The message history stays in Convex, so refreshes do not lose context."}
                  </p>
                  <button
                    className="chat-primary-button"
                    type="submit"
                    disabled={isSending || sessionDetail.status === "sending"}
                  >
                    {isSending ? "Sending..." : "Send prompt"}
                  </button>
                </div>
              </form>
            </>
          ) : (
            <div className="chat-empty-state chat-thread-empty">
              Pick a session on the left or start a new one to begin chatting.
            </div>
          )}

          {feedback ? <p className="chat-feedback">{feedback}</p> : null}
        </section>
      </section>
    </main>
  );
}
