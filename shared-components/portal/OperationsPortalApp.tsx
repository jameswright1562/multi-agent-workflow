import { useEffect, useState, type FormEvent } from "react";
import { useAction, useMutation, useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { ChatPage } from "../chat/ChatPage";
import { ToolingWorkspace } from "../tooling/ToolingWorkspace";
import { WorkflowStudio } from "../workflows/WorkflowStudio";
import "./operationsPortal.css";

type AppSection = "providers" | "chat" | "workflows" | "tooling";

type ProviderFormState = {
  name: string;
  slug: string;
  baseUrl: string;
  apiKey: string;
};

type ProviderPreset = {
  id: string;
  label: string;
  description: string;
  provider: Omit<ProviderFormState, "apiKey">;
};

type DashboardCard = {
  providerId: Id<"providers">;
  name: string;
  slug: string;
  baseUrl: string;
  updatedAt: number;
  apiKeyConfigured: boolean;
  agent: {
    status: "stopped" | "starting" | "running" | "stopping" | "error";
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

const initialFormState: ProviderFormState = {
  name: "",
  slug: "",
  baseUrl: "",
  apiKey: "",
};

const providerPresets: ProviderPreset[] = [
  {
    id: "codex",
    label: "Codex",
    description: "OpenAI-compatible Codex setup using the standard API endpoint.",
    provider: {
      name: "Codex",
      slug: "codex",
      baseUrl: "https://api.openai.com/v1",
    },
  },
];

const sectionMeta: Array<{
  id: AppSection;
  label: string;
  eyebrow: string;
  title: string;
  description: string;
}> = [
    {
      id: "providers",
      label: "Providers",
      eyebrow: "Control Plane",
      title: "Your AI intelligence, centralized.",
      description:
        "Register providers once, keep each agent independently startable, and build a model catalog on demand before any chat begins.",
    },
    {
      id: "chat",
      label: "Chat",
      eyebrow: "Conversation",
      title: "Start chats only when you need them.",
      description:
        "Choose the provider and model at session start, then keep every message and thread in Convex.",
    },
    {
      id: "workflows",
      label: "Workflows",
      eyebrow: "Orchestration",
      title: "Plan with one agent and execute with another.",
      description:
        "Compose multi-step workflows where planning and execution are assigned to separate provider-model pairs.",
    },
    {
      id: "tooling",
      label: "Tooling",
      eyebrow: "Capability Scope",
      title: "Control which tools and MCPs agents can use.",
      description:
        "Assign reusable tools by workflow and keep external MCP servers enabled only when agents should see them.",
    },
  ];

const toolingApi = {
  listWorkflows: api.tooling.listWorkflows,
  listTools: api.tooling.listTools,
  listMcpServers: api.tooling.listMcpServers,
  getWorkflowTooling: api.tooling.getWorkflowTooling,
  upsertWorkflow: api.tooling.upsertWorkflow,
  deleteWorkflow: api.tooling.deleteWorkflow,
  seedDefaultTools: api.tools.seedDefaultTools,
  upsertWorkspace: api.tooling.upsertWorkspace,
  deleteWorkspace: api.tooling.deleteWorkspace,
  upsertWorkspaceFolder: api.tooling.upsertWorkspaceFolder,
  deleteWorkspaceFolder: api.tooling.deleteWorkspaceFolder,
  upsertTool: api.tooling.upsertTool,
  deleteTool: api.tooling.deleteTool,
  upsertMcpServer: api.tooling.upsertMcpServer,
  deleteMcpServer: api.tooling.deleteMcpServer,
  upsertToolAssignment: api.tooling.upsertToolAssignment,
  deleteToolAssignment: api.tooling.deleteToolAssignment,
} as const;

function formatTimestamp(timestamp: number | null) {
  if (timestamp === null) {
    return "Not yet";
  }

  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(timestamp);
}

export type OperationsPortalAppProps = {
  enableProviderManagement?: boolean;
};

export function OperationsPortalApp({
  enableProviderManagement = false,
}: OperationsPortalAppProps) {
  const dashboard = useQuery(api.agent.getDashboard) as DashboardCard[] | undefined;
  const saveProvider = useMutation(api.provider.upsertProvider);
  const removeProvider = useMutation(api.provider.deleteProvider);
  const stopProviderAgent = useMutation(api.agent.stopProviderAgent);
  const startProviderAgent = useAction(api.agent.startProviderAgent);
  const syncProviderAgent = useAction(api.agent.syncProviderAgent);
  const refreshProviderAuth = useAction(api.agent.refreshProviderAuth);

  const [activeSection, setActiveSection] = useState<AppSection>("providers");
  const [form, setForm] = useState<ProviderFormState>(initialFormState);
  const [editingProviderId, setEditingProviderId] = useState<Id<"providers"> | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [busyProviderId, setBusyProviderId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const totalProviders = dashboard?.length ?? 0;
  const runningProviders =
    dashboard?.filter((card: DashboardCard) => card.agent.status === "running")
      .length ?? 0;
  const totalModels =
    dashboard?.reduce(
      (sum: number, card: DashboardCard) => sum + card.agent.modelCount,
      0,
    ) ?? 0;
  const providersWithKeys =
    dashboard?.filter((card: DashboardCard) => card.apiKeyConfigured).length ?? 0;
  const mostRecentSync = dashboard?.reduce<number | null>((latest, card) => {
    if (card.agent.lastSyncedAt === null) {
      return latest;
    }

    if (latest === null || card.agent.lastSyncedAt > latest) {
      return card.agent.lastSyncedAt;
    }

    return latest;
  }, null);

  const activeMeta =
    sectionMeta.find((section) => section.id === activeSection) ?? sectionMeta[0];

  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: "auto" });
  }, [activeSection]);

  function applyProviderPreset(preset: ProviderPreset) {
    setForm((current) => ({
      ...current,
      ...preset.provider,
    }));
    setMessage(
      preset.id === "codex"
        ? "Loaded the Codex preset. It can use your local Codex auth file and refresh access tokens automatically."
        : `Loaded the ${preset.label} provider preset.`,
    );
  }

  const isCodexForm = form.slug.trim().toLowerCase() === "codex";
  const isEditing = enableProviderManagement && editingProviderId !== null;

  function startEditingProvider(card: DashboardCard) {
    if (!enableProviderManagement) {
      return;
    }

    setEditingProviderId(card.providerId);
    setForm({
      name: card.name,
      slug: card.slug,
      baseUrl: card.baseUrl,
      apiKey: "",
    });
    setMessage(
      "Editing provider. Leave API key empty to keep the current key, or enter a new one to update it.",
    );
  }

  function cancelEditing() {
    setEditingProviderId(null);
    setForm(initialFormState);
    setMessage(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSaving(true);
    setMessage(null);

    try {
      if (isEditing && editingProviderId) {
        await saveProvider({
          providerId: editingProviderId,
          provider: form,
        });
        setEditingProviderId(null);
        setForm(initialFormState);
        setMessage("Provider updated successfully.");
      } else {
        await saveProvider({
          provider: form,
        });
        setForm(initialFormState);
        setMessage("Provider saved. You can start its agent as soon as you're ready.");
      }
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Unable to save provider.",
      );
    } finally {
      setIsSaving(false);
    }
  }

  async function handleDeleteProvider(providerId: Id<"providers">, providerName: string) {
    if (!enableProviderManagement) {
      return;
    }

    if (!window.confirm(`Delete provider "${providerName}"? This will also remove its agent, models, and favorites.`)) {
      return;
    }

    setBusyProviderId(providerId);
    setMessage(null);

    try {
      await removeProvider({ providerId });
      setMessage(`Provider "${providerName}" deleted.`);
      if (editingProviderId === providerId) {
        cancelEditing();
      }
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Unable to delete provider.",
      );
    } finally {
      setBusyProviderId(null);
    }
  }

  async function handleProviderAction(
    providerId: Id<"providers">,
    actionKind: "start" | "stop" | "sync" | "refresh",
  ) {
    setBusyProviderId(providerId);
    setMessage(null);

    try {
      if (actionKind === "start") {
        const result = await startProviderAgent({ providerId });
        setMessage(result.summary);
      } else if (actionKind === "sync") {
        const result = await syncProviderAgent({ providerId });
        setMessage(result.summary);
      } else if (actionKind === "refresh") {
        const result = await refreshProviderAuth({ providerId });
        setMessage(result.summary);
      } else {
        await stopProviderAgent({ providerId });
        setMessage("Provider agent stopped.");
      }
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "The provider action failed.",
      );
    } finally {
      setBusyProviderId(null);
    }
  }

  function renderProvidersView() {
    return (
      <>
        <section className="portal-hero">
          <div className="portal-hero-copy">
            <p className="eyebrow">{activeMeta.eyebrow}</p>
            <h1>{activeMeta.title}</h1>
            <p className="lede">{activeMeta.description}</p>

            <div className="portal-hero-actions">
              <button
                className="primary-button"
                onClick={() => setActiveSection("chat")}
                type="button"
              >
                Open chats
              </button>
              <button
                className="secondary-button"
                onClick={() => setActiveSection("workflows")}
                type="button"
              >
                Build workflow
              </button>
            </div>
          </div>

          <div className="hero-stats">
            <article className="stat-card">
              <span className="stat-label">Providers</span>
              <strong>{totalProviders}</strong>
              <p>Connected registries ready for sync and chat.</p>
            </article>
            <article className="stat-card">
              <span className="stat-label">Running Agents</span>
              <strong>{runningProviders}</strong>
              <p>Provider-specific agents currently online.</p>
            </article>
            <article className="stat-card">
              <span className="stat-label">Known Models</span>
              <strong>{totalModels}</strong>
              <p>Discovered from live provider catalogs on demand.</p>
            </article>
          </div>
        </section>

        <section className="portal-grid">
          <aside className="portal-rail">
            <article className="portal-panel portal-rail-card portal-rail-card-accent">
              <div className="section-heading">
                <p className="eyebrow">Workspace Map</p>
                <h2>One shell, four operating modes</h2>
              </div>

              <div className="portal-shortcuts">
                {sectionMeta.map((section) => (
                  <button
                    className={`portal-shortcut ${activeSection === section.id ? "portal-shortcut-active" : ""
                      }`}
                    key={section.id}
                    onClick={() => setActiveSection(section.id)}
                    type="button"
                  >
                    <span>{section.label}</span>
                    <small>{section.eyebrow}</small>
                  </button>
                ))}
              </div>

              <div className="portal-note">
                <p className="portal-note-label">Latest sync</p>
                <strong>{formatTimestamp(mostRecentSync ?? null)}</strong>
                <p>
                  {providersWithKeys} provider
                  {providersWithKeys === 1 ? "" : "s"} currently have credentials
                  configured.
                </p>
              </div>
            </article>

            <article className="portal-panel">
              <div className="section-heading">
                <p className="eyebrow">{isEditing ? "Edit Provider" : "New Provider"}</p>
                <h2>{isEditing ? "Update provider settings" : "Add a provider agent"}</h2>
              </div>

              {!isEditing && (
                <div className="provider-presets">
                  {providerPresets.map((preset) => (
                    <button
                      className="provider-preset"
                      key={preset.id}
                      onClick={() => applyProviderPreset(preset)}
                      type="button"
                    >
                      <strong>{preset.label}</strong>
                      <span>{preset.description}</span>
                    </button>
                  ))}
                </div>
              )}

              <form className="provider-form" onSubmit={handleSubmit}>
                <label>
                  <span>Provider name</span>
                  <input
                    value={form.name}
                    onChange={(event) =>
                      setForm((current) => ({
                        ...current,
                        name: event.target.value,
                      }))
                    }
                    placeholder="OpenAI"
                    required
                  />
                </label>

                <label>
                  <span>Slug</span>
                  <input
                    value={form.slug}
                    onChange={(event) =>
                      setForm((current) => ({
                        ...current,
                        slug: event.target.value,
                      }))
                    }
                    placeholder="openai"
                    required
                  />
                </label>

                <label>
                  <span>Base URL</span>
                  <input
                    type="url"
                    value={form.baseUrl}
                    onChange={(event) =>
                      setForm((current) => ({
                        ...current,
                        baseUrl: event.target.value,
                      }))
                    }
                    placeholder="https://api.openai.com/v1"
                    required
                  />
                </label>

                <label>
                  <span>{isCodexForm ? "Access token override" : "API key"}</span>
                  <input
                    type="password"
                    value={form.apiKey}
                    onChange={(event) =>
                      setForm((current) => ({
                        ...current,
                        apiKey: event.target.value,
                      }))
                    }
                    placeholder={
                      isCodexForm
                        ? "Optional: paste an access token or refresh token"
                        : "OpenAI API key"
                    }
                  />
                </label>

                {isCodexForm ? (
                  <p className="feedback">
                    Codex can use a refresh token (starts with <code>rt_</code>) to
                    automatically obtain access tokens, or you can paste an access token directly.
                  </p>
                ) : null}

                {isEditing ? (
                  <p className="feedback">
                    Leave the API key empty to keep the existing key unchanged.
                  </p>
                ) : null}

                <div className="form-actions">
                  <button className="primary-button" disabled={isSaving} type="submit">
                    {isSaving
                      ? (isEditing ? "Updating..." : "Saving provider...")
                      : (isEditing ? "Update provider" : "Save provider")}
                  </button>
                  {isEditing && (
                    <button
                      className="ghost-button"
                      onClick={cancelEditing}
                      type="button"
                    >
                      Cancel
                    </button>
                  )}
                </div>
              </form>

              {message ? <p className="feedback">{message}</p> : null}
            </article>
          </aside>

          <section className="portal-panel portal-stage">
            <div className="portal-stage-head">
              <div className="section-heading">
                <p className="eyebrow">Providers Overview</p>
                <h2>Provider agent network</h2>
              </div>

              <div className="portal-stage-badges">
                <span className="portal-badge portal-badge-muted">
                  Local Convex
                </span>
                <span className="portal-badge portal-badge-muted">
                  {providersWithKeys} secured
                </span>
              </div>
            </div>

            {dashboard === undefined ? (
              <div className="empty-state">
                <p>Loading provider agents from Convex…</p>
              </div>
            ) : dashboard.length === 0 ? (
              <div className="empty-state">
                <p>No providers yet. Add the first one to bring an agent online.</p>
              </div>
            ) : (
              <div className="agent-grid">
                {dashboard.map((card: DashboardCard) => {
                  const isBusy = busyProviderId === card.providerId;

                  return (
                    <article className="agent-card" key={card.providerId}>
                      <div className="agent-card-top">
                        <div>
                          <div className="agent-title-row">
                            <h3>{card.name}</h3>
                            <span className={`status-pill status-${card.agent.status}`}>
                              {card.agent.status}
                            </span>
                          </div>
                          <p className="agent-slug">@{card.slug}</p>
                        </div>

                        <div className="metric-badge">
                          <span>Models</span>
                          <strong>{card.agent.modelCount}</strong>
                        </div>
                      </div>

                      <dl className="details-grid">
                        <div>
                          <dt>Base URL</dt>
                          <dd>{card.baseUrl}</dd>
                        </div>
                        <div>
                          <dt>Last Sync</dt>
                          <dd>{formatTimestamp(card.agent.lastSyncedAt)}</dd>
                        </div>
                        <div>
                          <dt>Thread</dt>
                          <dd>{card.agent.threadId ?? "Created on first start"}</dd>
                        </div>
                        <div>
                          <dt>Model Selection</dt>
                          <dd>Choose later when a chat starts</dd>
                        </div>
                      </dl>

                      <div className="action-row">
                        <button
                          className="primary-button"
                          disabled={isBusy}
                          onClick={() => handleProviderAction(card.providerId, "start")}
                          type="button"
                        >
                          {isBusy ? "Working..." : "Start"}
                        </button>
                        <button
                          className="secondary-button"
                          disabled={isBusy}
                          onClick={() => handleProviderAction(card.providerId, "sync")}
                          type="button"
                        >
                          Sync models
                        </button>
                        <button
                          className="secondary-button"
                          disabled={isBusy}
                          onClick={() => handleProviderAction(card.providerId, "refresh")}
                          type="button"
                        >
                          Refresh auth
                        </button>
                        {enableProviderManagement ? (
                          <button
                            className="secondary-button"
                            disabled={isBusy}
                            onClick={() => startEditingProvider(card)}
                            type="button"
                          >
                            Edit
                          </button>
                        ) : null}
                        <button
                          className="ghost-button"
                          disabled={isBusy}
                          onClick={() => handleProviderAction(card.providerId, "stop")}
                          type="button"
                        >
                          Stop
                        </button>
                        {enableProviderManagement ? (
                          <button
                            className="ghost-button ghost-button-danger"
                            disabled={isBusy}
                            onClick={() => handleDeleteProvider(card.providerId, card.name)}
                            type="button"
                          >
                            Delete
                          </button>
                        ) : null}
                        <button
                          className="portal-inline-link"
                          onClick={() => setActiveSection("chat")}
                          type="button"
                        >
                          Chat with this provider
                        </button>
                      </div>

                      <div className="card-footer">
                        <div>
                          <p className="footer-label">Model preview</p>
                          <div className="chip-row">
                            {card.modelPreview.length > 0 ? (
                              card.modelPreview.map((modelKey: string) => (
                                <span className="model-chip" key={modelKey}>
                                  {modelKey}
                                </span>
                              ))
                            ) : (
                              <span className="muted-copy">
                                Start or sync this agent to discover models.
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="message-block">
                          <p className="footer-label">Latest agent note</p>
                          <p className="agent-message">
                            {card.agent.lastError ??
                              card.agent.lastMessage ??
                              "No activity yet."}
                          </p>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </section>
      </>
    );
  }

  function renderActiveSection() {
    if (activeSection === "chat") {
      return (
        <section className="portal-embedded-view">
          <ChatPage className="chat-shell-embedded" />
        </section>
      );
    }

    if (activeSection === "workflows") {
      return (
        <section className="portal-embedded-view">
          <WorkflowStudio className="workflow-shell-embedded" />
        </section>
      );
    }

    if (activeSection === "tooling") {
      return (
        <section className="portal-embedded-view">
          <ToolingWorkspace api={toolingApi} className="tooling-shell-embedded" />
        </section>
      );
    }

    return renderProvidersView();
  }

  return (
    <div className="portal-shell">
      <div className="portal-background-orb portal-background-orb-left" />
      <div className="portal-background-orb portal-background-orb-right" />

      <header className="portal-navbar">
        <div className="portal-brand">
          <div className="portal-brand-mark">MW</div>
          <div>
            <p className="portal-brand-overline">Multi-Agent Workspace</p>
            <strong className="portal-brand-title">Operations Portal</strong>
          </div>
        </div>

        <nav className="portal-nav">
          {sectionMeta.map((section) => (
            <button
              className={`portal-nav-link ${activeSection === section.id ? "portal-nav-link-active" : ""
                }`}
              key={section.id}
              onClick={() => setActiveSection(section.id)}
              type="button"
            >
              {section.label}
            </button>
          ))}
        </nav>

        <div className="portal-nav-meta">
          <span className="portal-badge">LOCAL</span>
          <span className="portal-badge portal-badge-muted">
            {totalProviders} providers
          </span>
        </div>
      </header>

      {activeSection === "providers" ? (
        <section className="portal-page-intro">
          <div>
            <p className="eyebrow">{activeMeta.eyebrow}</p>
            <h2>{activeMeta.title}</h2>
          </div>
          <p className="portal-page-copy">{activeMeta.description}</p>
        </section>
      ) : null}

      <div className="portal-content">{renderActiveSection()}</div>
    </div>
  );
}
