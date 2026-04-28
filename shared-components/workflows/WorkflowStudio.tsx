import { useAction, useMutation, useQuery } from "convex/react";
import { useEffect, useState } from "react";
import type { ChangeEvent, FormEvent } from "react";
import type { Id } from "../../convex/_generated/dataModel";
import {
  workflowRefs,
  type ModelListItem,
  type ProviderListItem,
  type WorkflowDraftRecord,
  type WorkflowRunRecord,
  type WorkflowSelectionInput,
} from "./api";
import "./workflows.css";

type WorkflowStudioProps = {
  className?: string;
  initialTask?: string;
};

function formatTimestamp(timestamp: number | null) {
  if (timestamp === null) {
    return "Not yet";
  }

  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(timestamp);
}

function selectionFromState(
  providerId: string,
  modelId: string,
): WorkflowSelectionInput | null {
  if (!providerId || !modelId) {
    return null;
  }

  return {
    providerId: providerId as Id<"providers">,
    modelId: modelId as Id<"models">,
  };
}

function renderSelectionLabel(
  selection: WorkflowDraftRecord["planningSelection"],
) {
  if (!selection) {
    return "Not configured";
  }

  return `${selection.providerName} / ${selection.modelName}`;
}

function renderRunLabel(run: WorkflowRunRecord) {
  return `${run.phase} - ${run.modelName}`;
}

function formatDraftLabel(draft: WorkflowDraftRecord) {
  return `${formatTimestamp(draft.updatedAt)} - ${draft.task.slice(0, 72)}`;
}

export function useWorkflowProviders() {
  return useQuery(workflowRefs.listProviders, {}) as
    | ProviderListItem[]
    | undefined;
}

export function useWorkflowModels(providerId: Id<"providers"> | null) {
  return useQuery(
    workflowRefs.getModels,
    providerId ? { providerId } : "skip",
  ) as ModelListItem[] | undefined;
}

export function useWorkflowDraftState(draftId: string | null) {
  const draft = useQuery(
    workflowRefs.getWorkflowDraft,
    draftId ? { draftId } : "skip",
  ) as WorkflowDraftRecord | null | undefined;
  const runs = useQuery(
    workflowRefs.listWorkflowRuns,
    draftId ? { draftId } : "skip",
  ) as WorkflowRunRecord[] | undefined;

  return { draft, runs };
}

export function WorkflowStudio({
  className,
  initialTask = "",
}: WorkflowStudioProps) {
  const providers = useWorkflowProviders();
  const drafts = useQuery(workflowRefs.listWorkflowDrafts, {}) as
    | WorkflowDraftRecord[]
    | undefined;
  const [draftId, setDraftId] = useState<string | null>(null);
  const { draft, runs } = useWorkflowDraftState(draftId);
  const [task, setTask] = useState(initialTask);
  const [workspaceName, setWorkspaceName] = useState("");
  const [workspacePath, setWorkspacePath] = useState("");
  const [planningProviderId, setPlanningProviderId] = useState<string>("");
  const [planningModelId, setPlanningModelId] = useState<string>("");
  const [executionProviderId, setExecutionProviderId] = useState<string>("");
  const [executionModelId, setExecutionModelId] = useState<string>("");
  const [busy, setBusy] = useState<"draft" | "planning" | "execution" | null>(
    null,
  );
  const [message, setMessage] = useState<string | null>(null);

  const planningModels = useWorkflowModels(
    planningProviderId ? (planningProviderId as Id<"providers">) : null,
  );
  const executionModels = useWorkflowModels(
    executionProviderId ? (executionProviderId as Id<"providers">) : null,
  );

  const createWorkflowDraft = useMutation(workflowRefs.createWorkflowDraft);
  const updateWorkflowDraft = useMutation(workflowRefs.updateWorkflowDraft);
  const setFavoriteModel = useMutation(workflowRefs.setFavoriteModel);
  const startPlanning = useAction(workflowRefs.startPlanning);
  const triggerExecution = useAction(workflowRefs.triggerExecution);

  const selectedPlanning = selectionFromState(
    planningProviderId,
    planningModelId,
  );
  const selectedExecution = selectionFromState(
    executionProviderId,
    executionModelId,
  );

  const latestRun = runs?.[0] ?? null;
  const hasDraft = Boolean(draft);

  useEffect(() => {
    if (!draft) {
      return;
    }

    setTask(draft.task);
    setWorkspaceName(draft.workspaceName ?? "");
    setWorkspacePath(draft.workspacePath ?? "");
    setPlanningProviderId(draft.planningSelection?.providerId ?? "");
    setPlanningModelId(draft.planningSelection?.modelId ?? "");
    setExecutionProviderId(draft.executionSelection?.providerId ?? "");
    setExecutionModelId(draft.executionSelection?.modelId ?? "");
  }, [draft]);

  async function persistDraft() {
    const trimmedTask = task.trim();
    if (!trimmedTask) {
      throw new Error("Add a task before saving the workflow.");
    }

    const payload = {
      task: trimmedTask,
      workspaceName: workspaceName.trim() || null,
      workspacePath: workspacePath.trim() || null,
      planningSelection: selectedPlanning,
      executionSelection: selectedExecution,
    };

    if (draftId) {
      const result = await updateWorkflowDraft({
        draftId,
        ...payload,
      });
      setDraftId(result.draftId);
      return result.draftId;
    }

    const result = await createWorkflowDraft(payload);
    setDraftId(result.draftId);
    return result.draftId;
  }

  async function handleSaveDraft(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy("draft");
    setMessage(null);

    try {
      await persistDraft();
      setMessage("Workflow draft saved.");
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Unable to save the workflow.",
      );
    } finally {
      setBusy(null);
    }
  }

  async function handlePlan() {
    if (!selectedPlanning) {
      setMessage("Choose a planning provider and model first.");
      return;
    }

    setBusy("planning");
    setMessage(null);

    try {
      const savedDraftId = await persistDraft();

      const result = await startPlanning({
        draftId: savedDraftId,
      });
      setMessage(result.planningSummary);
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Planning failed unexpectedly.",
      );
    } finally {
      setBusy(null);
    }
  }

  async function handleExecution() {
    if (!selectedExecution) {
      setMessage("Choose an execution provider and model first.");
      return;
    }

    setBusy("execution");
    setMessage(null);

    try {
      const savedDraftId = await persistDraft();
      const result = await triggerExecution({
        draftId: savedDraftId,
      });
      setMessage(result.executionSummary);
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Execution failed unexpectedly.",
      );
    } finally {
      setBusy(null);
    }
  }

  function handleReset() {
    setDraftId(null);
    setTask(initialTask);
    setWorkspaceName("");
    setWorkspacePath("");
    setPlanningProviderId("");
    setPlanningModelId("");
    setExecutionProviderId("");
    setExecutionModelId("");
    setBusy(null);
    setMessage(null);
  }

  function handleFolderSelection(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.currentTarget.files ?? []);
    const firstFile = files[0];
    if (!firstFile) {
      return;
    }

    const relativePath = firstFile.webkitRelativePath;
    const rootFolder = relativePath.split("/")[0] || firstFile.name;
    setWorkspaceName(rootFolder);
    setWorkspacePath(rootFolder);
    setMessage(`Selected workspace folder "${rootFolder}".`);
  }

  async function handleFavoriteModel(
    providerId: string,
    model: ModelListItem,
  ) {
    setMessage(null);

    try {
      await setFavoriteModel({
        providerId: providerId as Id<"providers">,
        modelId: model._id,
        favorite: !model.favorite,
      });
      setMessage(
        !model.favorite
          ? `${model.name} is now a favorite model.`
          : `${model.name} is no longer a favorite model.`,
      );
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Unable to update favorite model.",
      );
    }
  }

  return (
    <main className={["workflow-shell", className].filter(Boolean).join(" ")}>
      <section className="workflow-hero">
        <div className="workflow-hero-copy">
          <p className="workflow-eyebrow">Multi-agent workflow studio</p>
          <h1>Plan with one agent, then execute with another.</h1>
          <p className="workflow-lede">
            Build a draft, let your planning agent turn the task into an
            execution-ready plan, then hand that plan to a separate execution
            agent chosen at runtime.
          </p>
        </div>

        <div className="workflow-metrics">
          <article className="workflow-metric">
            <span>Draft</span>
            <strong>{draft?.status ?? "idle"}</strong>
          </article>
          <article className="workflow-metric">
            <span>Plan</span>
            <strong>{draft?.planningOutput ? "ready" : "pending"}</strong>
          </article>
          <article className="workflow-metric">
            <span>Execution</span>
            <strong>{draft?.executionOutput ? "done" : "waiting"}</strong>
          </article>
        </div>
      </section>

      <section
        className={[
          "workflow-grid",
          hasDraft ? "" : "workflow-grid-empty",
        ]
          .filter(Boolean)
          .join(" ")}
      >
        <article className="workflow-card workflow-composer">
          <div className="workflow-card-head">
            <div>
              <p className="workflow-eyebrow">Composer</p>
              <h2>Define the task and agent pairings</h2>
            </div>

            <div className="workflow-pill-row">
              <span className="workflow-pill">Providers: {providers?.length ?? 0}</span>
              <span className="workflow-pill">Drafts: {drafts?.length ?? 0}</span>
              <span className="workflow-pill">
                Runs: {runs?.length ?? 0}
              </span>
            </div>
          </div>

          <form className="workflow-form" onSubmit={handleSaveDraft}>
            <label className="workflow-field">
              <span>Saved draft</span>
              <select
                value={draftId ?? ""}
                onChange={(event) => setDraftId(event.currentTarget.value || null)}
              >
                <option value="">Start a new draft</option>
                {drafts?.map((savedDraft) => (
                  <option key={savedDraft._id} value={savedDraft._id}>
                    {formatDraftLabel(savedDraft)}
                  </option>
                ))}
              </select>
            </label>

            <label className="workflow-field">
              <span>Task</span>
              <textarea
                value={task}
                onChange={(event) => setTask(event.currentTarget.value)}
                placeholder="Describe the work you want the workflow to plan and execute."
                rows={6}
                required
              />
            </label>

            <div className="workflow-workspace-picker">
              <label className="workflow-field">
                <span>Workspace folder</span>
                <input
                  type="file"
                  multiple
                  onChange={handleFolderSelection}
                  {...{ webkitdirectory: "", directory: "" }}
                />
              </label>
              <label className="workflow-field">
                <span>Workspace name</span>
                <input
                  value={workspaceName}
                  onChange={(event) => setWorkspaceName(event.currentTarget.value)}
                  placeholder="Selected folder name"
                />
              </label>
              <label className="workflow-field">
                <span>Workspace path</span>
                <input
                  value={workspacePath}
                  onChange={(event) => setWorkspacePath(event.currentTarget.value)}
                  placeholder="Folder path or browser-selected folder name"
                />
              </label>
            </div>

            <div className="workflow-pair">
              <div className="workflow-subcard">
                <div className="workflow-subhead">
                  <div>
                    <p className="workflow-eyebrow">Planning agent</p>
                    <h3>Choose the planner</h3>
                  </div>
                  <span className="workflow-mini-copy">
                    Generates the plan you will review.
                  </span>
                </div>

                <div className="workflow-inline-fields">
                  <label className="workflow-field">
                    <span>Provider</span>
                    <select
                      value={planningProviderId}
                      onChange={(event) => {
                        setPlanningProviderId(event.currentTarget.value);
                        setPlanningModelId("");
                      }}
                    >
                      <option value="">Select a provider</option>
                      {providers?.map((provider) => (
                        <option key={provider._id} value={provider._id}>
                          {provider.name}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="workflow-field">
                    <span>Model</span>
                    <select
                      value={planningModelId}
                      onChange={(event) =>
                        setPlanningModelId(event.currentTarget.value)
                      }
                      disabled={!planningProviderId}
                    >
                      <option value="">
                        {planningProviderId
                          ? "Select a model"
                          : "Choose a provider first"}
                      </option>
                      {planningModels?.map((model) => (
                        <option key={model._id} value={model._id}>
                          {model.favorite ? "★ " : ""}
                          {model.name}
                        </option>
                      ))}
                    </select>
                    {planningModels && planningModels.length > 0 ? (
                      <div className="workflow-model-favorites">
                        {planningModels.slice(0, 8).map((model) => (
                          <button
                            className={`workflow-favorite-button ${
                              model.favorite ? "is-favorite" : ""
                            }`}
                            key={model._id}
                            onClick={() =>
                              handleFavoriteModel(planningProviderId, model)
                            }
                            type="button"
                          >
                            {model.favorite ? "★" : "☆"} {model.name}
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </label>
                </div>
              </div>

              <div className="workflow-subcard">
                <div className="workflow-subhead">
                  <div>
                    <p className="workflow-eyebrow">Execution agent</p>
                    <h3>Choose the executor</h3>
                  </div>
                  <span className="workflow-mini-copy">
                    Runs after the plan is approved.
                  </span>
                </div>

                <div className="workflow-inline-fields">
                  <label className="workflow-field">
                    <span>Provider</span>
                    <select
                      value={executionProviderId}
                      onChange={(event) => {
                        setExecutionProviderId(event.currentTarget.value);
                        setExecutionModelId("");
                      }}
                    >
                      <option value="">Select a provider</option>
                      {providers?.map((provider) => (
                        <option key={provider._id} value={provider._id}>
                          {provider.name}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="workflow-field">
                    <span>Model</span>
                    <select
                      value={executionModelId}
                      onChange={(event) =>
                        setExecutionModelId(event.currentTarget.value)
                      }
                      disabled={!executionProviderId}
                    >
                      <option value="">
                        {executionProviderId
                          ? "Select a model"
                          : "Choose a provider first"}
                      </option>
                      {executionModels?.map((model) => (
                        <option key={model._id} value={model._id}>
                          {model.favorite ? "★ " : ""}
                          {model.name}
                        </option>
                      ))}
                    </select>
                    {executionModels && executionModels.length > 0 ? (
                      <div className="workflow-model-favorites">
                        {executionModels.slice(0, 8).map((model) => (
                          <button
                            className={`workflow-favorite-button ${
                              model.favorite ? "is-favorite" : ""
                            }`}
                            key={model._id}
                            onClick={() =>
                              handleFavoriteModel(executionProviderId, model)
                            }
                            type="button"
                          >
                            {model.favorite ? "★" : "☆"} {model.name}
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </label>
                </div>
              </div>
            </div>

            <div className="workflow-actions">
              <button className="workflow-secondary" disabled={busy !== null} type="submit">
                {busy === "draft" ? "Saving..." : "Save draft"}
              </button>
              <button
                className="workflow-primary"
                disabled={busy !== null || !selectedPlanning || !task.trim()}
                onClick={handlePlan}
                type="button"
              >
                {busy === "planning" ? "Planning..." : "Start planning"}
              </button>
              <button
                className="workflow-ghost"
                disabled={busy !== null || !selectedExecution || !draft?.planningOutput}
                onClick={handleExecution}
                type="button"
              >
                {busy === "execution" ? "Executing..." : "Run execution"}
              </button>
              <button
                className="workflow-ghost workflow-reset"
                disabled={busy !== null}
                onClick={handleReset}
                type="button"
              >
                Reset
              </button>
            </div>
          </form>

          {message ? (
            <p className="workflow-message" aria-live="polite">
              {message}
            </p>
          ) : null}
        </article>

        <article className="workflow-card workflow-review">
          <div className="workflow-card-head">
            <div>
              <p className="workflow-eyebrow">Review</p>
              <h2>Plan, handoff, and run history</h2>
            </div>

            <span className={`workflow-status workflow-status-${draft?.status ?? "draft"}`}>
              {draft?.status ?? "draft"}
            </span>
          </div>

          {!draft ? (
            drafts && drafts.length > 0 ? (
              <div className="workflow-review-stack">
                <section className="workflow-stage">
                  <div className="workflow-stage-head">
                    <h3>All workflows</h3>
                    <span>{drafts.length} drafts</span>
                  </div>
                  <div className="workflow-run-list">
                    {drafts.map((savedDraft) => (
                      <article 
                        className="workflow-run" 
                        key={savedDraft._id}
                        onClick={() => setDraftId(savedDraft._id)}
                        style={{ cursor: "pointer" }}
                      >
                        <div className="workflow-run-head">
                          <div>
                            <p className="workflow-run-title">
                              {formatDraftLabel(savedDraft)}
                            </p>
                            <p className="workflow-run-subtitle">
                              {savedDraft.task.length > 120 ? savedDraft.task.substring(0, 120) + "..." : savedDraft.task}
                            </p>
                          </div>
                          <span className={`workflow-status workflow-status-${savedDraft.status}`}>
                            {savedDraft.status}
                          </span>
                        </div>
                        <p className="workflow-run-meta">
                          {savedDraft.workspaceName ? `Workspace: ${savedDraft.workspaceName} • ` : ""}
                          Created {formatTimestamp(savedDraft._creationTime)}
                        </p>
                      </article>
                    ))}
                  </div>
                </section>
              </div>
            ) : (
              <div className="workflow-empty">
                <p>Save a draft and plan the task to see the live workflow state.</p>
              </div>
            )
          ) : (
            <div className="workflow-review-stack">
              <section className="workflow-stage">
                <div className="workflow-stage-head">
                  <h3>Planning output</h3>
                  <span>{renderSelectionLabel(draft.planningSelection)}</span>
                </div>

                <dl className="workflow-details">
                  <div>
                    <dt>Requested</dt>
                    <dd>{formatTimestamp(draft.planRequestedAt)}</dd>
                  </div>
                  <div>
                    <dt>Completed</dt>
                    <dd>{formatTimestamp(draft.planCompletedAt)}</dd>
                  </div>
                  <div>
                    <dt>Last error</dt>
                    <dd>{draft.lastError ?? "None"}</dd>
                  </div>
                  <div>
                    <dt>Execution config</dt>
                    <dd>{renderSelectionLabel(draft.executionSelection)}</dd>
                  </div>
                </dl>

                <pre className="workflow-output">
                  {draft.planningOutput ?? "No planning output yet."}
                </pre>
              </section>

              <section className="workflow-stage">
                <div className="workflow-stage-head">
                  <h3>Execution output</h3>
                  <span>{renderSelectionLabel(draft.executionSelection)}</span>
                </div>

                <dl className="workflow-details">
                  <div>
                    <dt>Requested</dt>
                    <dd>{formatTimestamp(draft.executionRequestedAt)}</dd>
                  </div>
                  <div>
                    <dt>Completed</dt>
                    <dd>{formatTimestamp(draft.executionCompletedAt)}</dd>
                  </div>
                  <div>
                    <dt>Latest run</dt>
                    <dd>{latestRun ? renderRunLabel(latestRun) : "No runs yet"}</dd>
                  </div>
                  <div>
                    <dt>Status</dt>
                    <dd>{draft.status}</dd>
                  </div>
                </dl>

                <pre className="workflow-output">
                  {draft.executionOutput ?? "No execution output yet."}
                </pre>
              </section>

              <section className="workflow-stage">
                <div className="workflow-stage-head">
                  <h3>Run history</h3>
                  <span>{runs?.length ?? 0} entries</span>
                </div>

                {runs && runs.length > 0 ? (
                  <div className="workflow-run-list">
                    {runs.map((run) => (
                      <article className="workflow-run" key={run._id}>
                        <div className="workflow-run-head">
                          <div>
                            <p className="workflow-run-title">
                              {run.phase} - {run.modelName}
                            </p>
                            <p className="workflow-run-subtitle">
                              {run.providerName} / {run.providerSlug}
                            </p>
                          </div>
                          <span className={`workflow-status workflow-status-${run.status}`}>
                            {run.status}
                          </span>
                        </div>

                        <p className="workflow-run-meta">
                          Started {formatTimestamp(run.startedAt)} - Completed{" "}
                          {formatTimestamp(run.completedAt)}
                        </p>
                        <p className="workflow-run-summary">
                          {run.summary ?? run.lastError ?? "No summary yet."}
                        </p>
                      </article>
                    ))}
                  </div>
                ) : (
                  <div className="workflow-empty workflow-empty-small">
                    <p>No runs have been recorded yet.</p>
                  </div>
                )}
              </section>
            </div>
          )}
        </article>
      </section>
    </main>
  );
}

export default WorkflowStudio;
