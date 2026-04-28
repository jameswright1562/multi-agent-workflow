import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQuery } from "convex/react";
import type {
  AgentRole,
  AssignmentFormState,
  McpServerFormState,
  McpServerRecord,
  McpTransport,
  ToolAssignmentRecord,
  ToolFormState,
  ToolRecord,
  ToolingFunctionRefs,
  WorkspaceFolderFormState,
  WorkspaceFolderRecord,
  WorkspaceFormState,
  WorkspaceRecord,
  WorkflowFormState,
  WorkflowRecord,
  WorkflowToolingScope,
} from "./types";
import "./tooling.css";

export type ToolingWorkspaceProps = {
  api: ToolingFunctionRefs;
  className?: string;
  selectedWorkflowId?: string | null;
  onSelectedWorkflowIdChange?: (workflowId: string | null) => void;
};

type AssignmentRowProps = {
  api: ToolingFunctionRefs;
  assignment: ToolAssignmentRecord;
  tool: ToolRecord | undefined;
};

const emptyWorkflowForm: WorkflowFormState = {
  workflowId: null,
  key: "",
  name: "",
  description: "",
  active: true,
};

const emptyToolForm: ToolFormState = {
  toolId: null,
  key: "",
  name: "",
  description: "",
  category: "",
  spec: "",
  enabled: true,
};

const emptyMcpServerForm: McpServerFormState = {
  serverId: null,
  key: "",
  name: "",
  description: "",
  transport: "stdio",
  command: "",
  url: "",
  envJson: "",
  enabled: true,
};

const emptyAssignmentForm: AssignmentFormState = {
  toolId: "",
  role: "planner",
  priority: 0,
  notes: "",
  enabled: true,
};

function createEmptyWorkspaceForm(workflowId = ""): WorkspaceFormState {
  return {
    workspaceId: null,
    workflowId,
    name: "",
    description: "",
    enabled: true,
  };
}

function createEmptyFolderForm(workspaceId = ""): WorkspaceFolderFormState {
  return {
    folderId: null,
    workspaceId,
    path: "",
    label: "",
  };
}

function normalizeKey(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function formatTimestamp(timestamp: number | null | undefined) {
  if (timestamp === null || timestamp === undefined) {
    return "Not yet";
  }

  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(timestamp);
}

function toWorkflowFormState(workflow: WorkflowRecord): WorkflowFormState {
  return {
    workflowId: workflow._id,
    key: workflow.key,
    name: workflow.name,
    description: workflow.description ?? "",
    active: workflow.active,
  };
}

function toToolFormState(tool: ToolRecord): ToolFormState {
  return {
    toolId: tool._id,
    key: tool.key,
    name: tool.name,
    description: tool.description ?? "",
    category: tool.category ?? "",
    spec: tool.spec ?? "",
    enabled: tool.enabled,
  };
}

function toMcpServerFormState(server: McpServerRecord): McpServerFormState {
  return {
    serverId: server._id,
    key: server.key,
    name: server.name,
    description: server.description ?? "",
    transport: server.transport,
    command: server.command ?? "",
    url: server.url ?? "",
    envJson: server.envJson ?? "",
    enabled: server.enabled,
  };
}

function toAssignmentFormState(
  assignment: ToolAssignmentRecord,
): AssignmentFormState {
  return {
    toolId: assignment.toolId,
    role: assignment.role,
    priority: assignment.priority,
    notes: assignment.notes ?? "",
    enabled: assignment.enabled,
  };
}

function toWorkspaceFormState(workspace: WorkspaceRecord): WorkspaceFormState {
  return {
    workspaceId: workspace._id,
    workflowId: workspace.workflowId,
    name: workspace.name,
    description: workspace.description ?? "",
    enabled: workspace.enabled,
  };
}

function useWorkflowSelection(
  selectedWorkflowId: string | null | undefined,
  onSelectedWorkflowIdChange: ((workflowId: string | null) => void) | undefined,
  workflows: WorkflowRecord[] | undefined,
) {
  const [internalWorkflowId, setInternalWorkflowId] = useState<string | null>(null);
  const controlled = selectedWorkflowId !== undefined;
  const workflowId = controlled ? selectedWorkflowId : internalWorkflowId;

  useEffect(() => {
    if (controlled) {
      return;
    }

    if (workflowId === null && workflows !== undefined && workflows.length > 0) {
      setInternalWorkflowId(workflows[0]._id);
    }
  }, [controlled, workflowId, workflows]);

  const setWorkflowId = (nextWorkflowId: string | null) => {
    if (controlled) {
      onSelectedWorkflowIdChange?.(nextWorkflowId);
      return;
    }

    setInternalWorkflowId(nextWorkflowId);
  };

  return [workflowId, setWorkflowId] as const;
}

function AssignmentRow({ api, assignment, tool }: AssignmentRowProps) {
  const updateAssignment = useMutation(api.upsertToolAssignment);
  const deleteAssignment = useMutation(api.deleteToolAssignment);
  const [draft, setDraft] = useState(() => toAssignmentFormState(assignment));
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setDraft(toAssignmentFormState(assignment));
    setStatus(null);
  }, [assignment]);

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setStatus(null);

    try {
      const result = await updateAssignment({
        assignment: {
          workflowId: assignment.workflowId,
          toolId: draft.toolId,
          role: draft.role,
          enabled: draft.enabled,
          priority: draft.priority,
          notes: draft.notes,
        },
      });
      setStatus(`Saved assignment ${result.assignmentId}.`);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Unable to update assignment.");
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete() {
    setBusy(true);
    setStatus(null);

    try {
      await deleteAssignment({ assignmentId: assignment._id });
      setStatus("Assignment removed.");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Unable to delete assignment.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="assignment-row" onSubmit={handleSave}>
      <div className="assignment-row-header">
        <div>
          <p className="assignment-title">{tool?.name ?? assignment.toolId}</p>
          <p className="assignment-meta">
            {tool?.key ?? assignment.toolId} · updated {formatTimestamp(assignment.updatedAt)}
          </p>
        </div>

        <span className={`status-pill status-${assignment.role}`}>
          {assignment.role}
        </span>
      </div>

      <div className="assignment-grid">
        <label>
          <span>Tool</span>
          <input value={draft.toolId} readOnly disabled />
        </label>

        <label>
          <span>Priority</span>
          <input
            type="number"
            value={draft.priority}
            onChange={(event) =>
              setDraft((current) => ({
                ...current,
                priority: Number(event.target.value),
              }))
            }
          />
        </label>

        <label className="wide-field">
          <span>Notes</span>
          <input
            value={draft.notes}
            onChange={(event) =>
              setDraft((current) => ({
                ...current,
                notes: event.target.value,
              }))
            }
            placeholder="Why this tool is attached to this workflow"
          />
        </label>

        <label className="toggle-field">
          <span>Enabled</span>
          <input
            type="checkbox"
            checked={draft.enabled}
            onChange={(event) =>
              setDraft((current) => ({
                ...current,
                enabled: event.target.checked,
              }))
            }
          />
        </label>
      </div>

      <div className="assignment-actions">
        <button className="primary-button" disabled={busy} type="submit">
          {busy ? "Saving..." : "Save"}
        </button>
        <button
          className="ghost-button"
          disabled={busy}
          onClick={handleDelete}
          type="button"
        >
          Remove
        </button>
      </div>

      {status ? <p className="feedback">{status}</p> : null}
    </form>
  );
}

export function useToolingWorkspace(
  api: ToolingFunctionRefs,
  selectedWorkflowId?: string | null,
  onSelectedWorkflowIdChange?: (workflowId: string | null) => void,
) {
  const workflows = useQuery(api.listWorkflows) as WorkflowRecord[] | undefined;
  const [activeWorkflowId, setActiveWorkflowId] = useWorkflowSelection(
    selectedWorkflowId,
    onSelectedWorkflowIdChange,
    workflows,
  );
  const tools = useQuery(api.listTools) as ToolRecord[] | undefined;
  const mcpServers = useQuery(api.listMcpServers) as
    | McpServerRecord[]
    | undefined;
  const scope = useQuery(api.getWorkflowTooling, {
    workflowId: activeWorkflowId ?? "",
  }) as WorkflowToolingScope | undefined;

  return {
    workflows,
    tools,
    mcpServers,
    scope,
    activeWorkflowId,
    setActiveWorkflowId,
  };
}

export function ToolingWorkspace({
  api,
  className,
  selectedWorkflowId,
  onSelectedWorkflowIdChange,
}: ToolingWorkspaceProps) {
  const { workflows, tools, mcpServers, scope, activeWorkflowId, setActiveWorkflowId } =
    useToolingWorkspace(api, selectedWorkflowId, onSelectedWorkflowIdChange);

  const upsertWorkflow = useMutation(api.upsertWorkflow);
  const deleteWorkflow = useMutation(api.deleteWorkflow);
  const seedDefaultTools = useMutation(api.seedDefaultTools);
  const upsertWorkspace = useMutation(api.upsertWorkspace);
  const deleteWorkspace = useMutation(api.deleteWorkspace);
  const upsertWorkspaceFolder = useMutation(api.upsertWorkspaceFolder);
  const deleteWorkspaceFolder = useMutation(api.deleteWorkspaceFolder);
  const upsertTool = useMutation(api.upsertTool);
  const deleteTool = useMutation(api.deleteTool);
  const upsertMcpServer = useMutation(api.upsertMcpServer);
  const deleteMcpServer = useMutation(api.deleteMcpServer);
  const upsertAssignment = useMutation(api.upsertToolAssignment);

  const [workflowForm, setWorkflowForm] =
    useState<WorkflowFormState>(emptyWorkflowForm);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string | null>(null);
  const [workspaceForm, setWorkspaceForm] = useState<WorkspaceFormState>(
    createEmptyWorkspaceForm(),
  );
  const [folderForm, setFolderForm] = useState<WorkspaceFolderFormState>(
    createEmptyFolderForm(),
  );
  const [toolForm, setToolForm] = useState<ToolFormState>(emptyToolForm);
  const [mcpServerForm, setMcpServerForm] =
    useState<McpServerFormState>(emptyMcpServerForm);
  const [assignmentForm, setAssignmentForm] =
    useState<AssignmentFormState>(emptyAssignmentForm);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [hasSeededDefaults, setHasSeededDefaults] = useState(false);

  useEffect(() => {
    if (scope?.workflow && !assignmentForm.toolId && tools && tools.length > 0) {
      setAssignmentForm((current) => ({
        ...current,
        toolId: tools[0]._id,
      }));
    }
  }, [scope?.workflow, tools, assignmentForm.toolId]);

  useEffect(() => {
    if (hasSeededDefaults || tools === undefined || tools.length > 0) {
      return;
    }

    setHasSeededDefaults(true);
    void seedDefaultTools()
      .then((result) => {
        if (result.inserted > 0) {
          setMessage(`Seeded ${result.inserted} Bun-powered default tools.`);
        }
      })
      .catch((error) => {
        setMessage(
          error instanceof Error ? error.message : "Unable to seed default tools.",
        );
      });
  }, [hasSeededDefaults, seedDefaultTools, tools]);

  useEffect(() => {
    const workflowId = activeWorkflowId ?? "";
    setWorkspaceForm((current) =>
      current.workflowId === workflowId
        ? current
        : {
            ...createEmptyWorkspaceForm(workflowId),
          },
    );
  }, [activeWorkflowId]);

  const workspaces = scope?.workspaces ?? [];

  useEffect(() => {
    if (workspaces.length === 0) {
      setActiveWorkspaceId(null);
      setFolderForm(createEmptyFolderForm());
      return;
    }

    setActiveWorkspaceId((current) => {
      if (current && workspaces.some((workspace) => workspace._id === current)) {
        return current;
      }
      return workspaces[0]?._id ?? null;
    });
  }, [workspaces]);

  useEffect(() => {
    setFolderForm(createEmptyFolderForm(activeWorkspaceId ?? ""));
  }, [activeWorkspaceId]);

  function selectWorkflow(workflow: WorkflowRecord) {
    setActiveWorkflowId(workflow._id);
    setWorkflowForm(toWorkflowFormState(workflow));
  }

  function selectTool(tool: ToolRecord) {
    setToolForm(toToolFormState(tool));
  }

  function selectMcpServer(server: McpServerRecord) {
    setMcpServerForm(toMcpServerFormState(server));
  }

  function selectWorkspace(workspace: WorkspaceRecord) {
    setActiveWorkspaceId(workspace._id);
    setWorkspaceForm(toWorkspaceFormState(workspace));
    setFolderForm(createEmptyFolderForm(workspace._id));
  }

  async function handleWorkflowSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy("workflow");
    setMessage(null);

    try {
      const result = await upsertWorkflow({
        workflowId: workflowForm.workflowId ?? undefined,
        workflow: {
          key: workflowForm.key || workflowForm.name,
          name: workflowForm.name,
          description: workflowForm.description,
          active: workflowForm.active,
        },
      });
      const isNewWorkflow = workflowForm.workflowId === null;

      setWorkflowForm(toWorkflowFormState(result.workflow));
      setActiveWorkflowId(result.workflowId);
      if (isNewWorkflow) {
        setHasSeededDefaults(true);
      }

      setMessage(
        isNewWorkflow && result.defaultAssignmentCount > 0
          ? `Workflow saved with ${result.defaultAssignmentCount} default tool assignments.`
          : "Workflow saved.",
      );
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Unable to save workflow.");
    } finally {
      setBusy(null);
    }
  }

  async function handleWorkflowDelete() {
    if (!workflowForm.workflowId) {
      return;
    }

    setBusy("workflow");
    setMessage(null);

    try {
      await deleteWorkflow({ workflowId: workflowForm.workflowId });
      setWorkflowForm(emptyWorkflowForm);
      if (activeWorkflowId === workflowForm.workflowId) {
        setActiveWorkflowId(workflows?.[0]?._id ?? null);
      }
      setMessage("Workflow removed.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Unable to delete workflow.");
    } finally {
      setBusy(null);
    }
  }

  async function handleToolSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy("tool");
    setMessage(null);

    try {
      await upsertTool({
        toolId: toolForm.toolId ?? undefined,
        tool: {
          key: toolForm.key || toolForm.name,
          name: toolForm.name,
          description: toolForm.description,
          category: toolForm.category,
          spec: toolForm.spec,
          enabled: toolForm.enabled,
        },
      });
      setMessage("Tool saved.");
      setToolForm(emptyToolForm);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Unable to save tool.");
    } finally {
      setBusy(null);
    }
  }

  async function handleToolDelete() {
    if (!toolForm.toolId) {
      return;
    }

    setBusy("tool");
    setMessage(null);

    try {
      await deleteTool({ toolId: toolForm.toolId });
      setToolForm(emptyToolForm);
      setMessage("Tool removed.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Unable to delete tool.");
    } finally {
      setBusy(null);
    }
  }

  async function handleMcpServerSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy("mcp");
    setMessage(null);

    try {
      await upsertMcpServer({
        serverId: mcpServerForm.serverId ?? undefined,
        server: {
          key: mcpServerForm.key || mcpServerForm.name,
          name: mcpServerForm.name,
          description: mcpServerForm.description,
          transport: mcpServerForm.transport,
          command: mcpServerForm.command,
          url: mcpServerForm.url,
          envJson: mcpServerForm.envJson,
          enabled: mcpServerForm.enabled,
        },
      });
      setMessage("MCP server saved.");
      setMcpServerForm(emptyMcpServerForm);
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Unable to save MCP server.",
      );
    } finally {
      setBusy(null);
    }
  }

  async function handleMcpServerDelete() {
    if (!mcpServerForm.serverId) {
      return;
    }

    setBusy("mcp");
    setMessage(null);

    try {
      await deleteMcpServer({ serverId: mcpServerForm.serverId });
      setMcpServerForm(emptyMcpServerForm);
      setMessage("MCP server removed.");
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Unable to delete MCP server.",
      );
    } finally {
      setBusy(null);
    }
  }

  async function handleSeedDefaultTools() {
    setBusy("tool-seed");
    setMessage(null);

    try {
      const result = await seedDefaultTools();
      setHasSeededDefaults(true);
      setMessage(
        result.inserted > 0
          ? `Seeded ${result.inserted} default Bun tools.`
          : `Default tools already available (${result.existing} existing).`,
      );
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Unable to seed default tools.",
      );
    } finally {
      setBusy(null);
    }
  }

  async function handleWorkspaceSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeWorkflowId) {
      setMessage("Select a workflow before creating a workspace.");
      return;
    }

    setBusy("workspace");
    setMessage(null);

    try {
      const result = await upsertWorkspace({
        workspaceId: workspaceForm.workspaceId ?? undefined,
        workspace: {
          workflowId: activeWorkflowId,
          name: workspaceForm.name,
          description: workspaceForm.description,
          enabled: workspaceForm.enabled,
        },
      });
      setMessage("Workspace saved.");
      setWorkspaceForm(createEmptyWorkspaceForm(activeWorkflowId));
      setActiveWorkspaceId(result.workspaceId);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Unable to save workspace.");
    } finally {
      setBusy(null);
    }
  }

  async function handleWorkspaceDelete() {
    if (!workspaceForm.workspaceId) {
      return;
    }

    setBusy("workspace");
    setMessage(null);

    try {
      await deleteWorkspace({ workspaceId: workspaceForm.workspaceId });
      setWorkspaceForm(createEmptyWorkspaceForm(activeWorkflowId ?? ""));
      setActiveWorkspaceId(
        workspaces.find((workspace) => workspace._id !== workspaceForm.workspaceId)?._id ??
          null,
      );
      setMessage("Workspace removed.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Unable to delete workspace.");
    } finally {
      setBusy(null);
    }
  }

  async function handleFolderSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeWorkspaceId) {
      setMessage("Select a workspace before adding folders.");
      return;
    }

    setBusy("folder");
    setMessage(null);

    try {
      await upsertWorkspaceFolder({
        folderId: folderForm.folderId ?? undefined,
        folder: {
          workspaceId: activeWorkspaceId,
          path: folderForm.path,
          label: folderForm.label,
        },
      });
      setFolderForm(createEmptyFolderForm(activeWorkspaceId));
      setMessage("Folder access saved.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Unable to save folder.");
    } finally {
      setBusy(null);
    }
  }

  async function handleFolderDelete(folderId: string) {
    setBusy("folder");
    setMessage(null);

    try {
      await deleteWorkspaceFolder({ folderId });
      setMessage("Folder removed.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Unable to remove folder.");
    } finally {
      setBusy(null);
    }
  }

  async function handleAssignmentSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeWorkflowId) {
      setMessage("Select a workflow before assigning tools.");
      return;
    }

    setBusy("assignment");
    setMessage(null);

    try {
      await upsertAssignment({
        assignment: {
          workflowId: activeWorkflowId,
          toolId: assignmentForm.toolId,
          role: assignmentForm.role,
          enabled: assignmentForm.enabled,
          priority: assignmentForm.priority,
          notes: assignmentForm.notes,
        },
      });
      setMessage("Assignment saved.");
      setAssignmentForm((current) => ({
        ...emptyAssignmentForm,
        toolId: current.toolId,
        role: current.role,
      }));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Unable to save assignment.");
    } finally {
      setBusy(null);
    }
  }

  const toolsById = new Map((tools ?? []).map((tool) => [tool._id, tool]));
  const assignments = scope?.assignments ?? [];
  const plannerAssignments = assignments.filter((assignment) => assignment.role === "planner");
  const executorAssignments = assignments.filter((assignment) => assignment.role === "executor");
  const enabledMcpCount =
    mcpServers?.filter((server) => server.enabled).length ?? 0;
  const activeWorkspace =
    workspaces.find((workspace) => workspace._id === activeWorkspaceId) ?? null;
  const activeWorkspaceFolders: WorkspaceFolderRecord[] =
    (activeWorkspaceId ? scope?.foldersByWorkspace?.[activeWorkspaceId] : undefined) ?? [];
  const hasWorkflowScope = Boolean(scope?.workflow);

  return (
    <main className={`tooling-shell ${className ?? ""}`.trim()}>
      <section className="tooling-hero">
        <div>
          <p className="eyebrow">Tool Customization</p>
          <h1>Shape which tools each workflow gives to planners and executors.</h1>
          <p className="lede">
            Define reusable tools once, scope them to a workflow, and decide whether the
            planner, the executor, or both should be allowed to use each one.
          </p>
        </div>

        <div className="hero-stats">
          <article className="stat-card">
            <span className="stat-label">Workflows</span>
            <strong>{workflows?.length ?? 0}</strong>
          </article>
          <article className="stat-card">
            <span className="stat-label">Tools</span>
            <strong>{tools?.length ?? 0}</strong>
          </article>
          <article className="stat-card">
            <span className="stat-label">MCPs</span>
            <strong>{enabledMcpCount}</strong>
          </article>
          <article className="stat-card">
            <span className="stat-label">Workspaces</span>
            <strong>{workspaces.length}</strong>
          </article>
          <article className="stat-card">
            <span className="stat-label">Assignments</span>
            <strong>{assignments.length}</strong>
          </article>
        </div>
      </section>

      <section
        className={[
          "tooling-grid",
          hasWorkflowScope ? "" : "tooling-grid-empty",
        ]
          .filter(Boolean)
          .join(" ")}
      >
        <div className="tooling-column">
          <section className="panel">
            <div className="section-heading">
              <p className="eyebrow">Workflow Library</p>
              <h2>Define the workflow scope</h2>
            </div>

            <div className="record-list">
              {(workflows ?? []).length === 0 ? (
                <div className="empty-state">
                  <p>No workflows yet. Create the first one below.</p>
                </div>
              ) : (
                (workflows ?? []).map((workflow) => (
                  <button
                    className={`record-card ${activeWorkflowId === workflow._id ? "is-active" : ""}`}
                    key={workflow._id}
                    onClick={() => selectWorkflow(workflow)}
                    type="button"
                  >
                    <div>
                      <div className="record-title-row">
                        <strong>{workflow.name}</strong>
                        <span
                          className={`status-pill status-${workflow.active ? "running" : "stopped"}`}
                        >
                          {workflow.active ? "active" : "paused"}
                        </span>
                      </div>
                      <p className="muted-copy">@{workflow.key}</p>
                      <p className="record-description">
                        {workflow.description ?? "No workflow description yet."}
                      </p>
                    </div>
                  </button>
                ))
              )}
            </div>

            <form className="panel-form" onSubmit={handleWorkflowSubmit}>
              <label>
                <span>Workflow name</span>
                <input
                  value={workflowForm.name}
                  onChange={(event) =>
                    setWorkflowForm((current) => ({
                      ...current,
                      name: event.target.value,
                      key: current.key || normalizeKey(event.target.value),
                    }))
                  }
                  placeholder="Customer Support"
                  required
                />
              </label>

              <label>
                <span>Key</span>
                <input
                  value={workflowForm.key}
                  onChange={(event) =>
                    setWorkflowForm((current) => ({
                      ...current,
                      key: event.target.value,
                    }))
                  }
                  placeholder="customer-support"
                  required
                />
              </label>

              <label>
                <span>Description</span>
                <textarea
                  value={workflowForm.description}
                  onChange={(event) =>
                    setWorkflowForm((current) => ({
                      ...current,
                      description: event.target.value,
                    }))
                  }
                  rows={3}
                  placeholder="When this workflow should be used"
                />
              </label>

              <label className="toggle-field">
                <span>Active</span>
                <input
                  checked={workflowForm.active}
                  onChange={(event) =>
                    setWorkflowForm((current) => ({
                      ...current,
                      active: event.target.checked,
                    }))
                  }
                  type="checkbox"
                />
              </label>

              <div className="action-row">
                <button className="primary-button" disabled={busy === "workflow"} type="submit">
                  {busy === "workflow"
                    ? "Saving..."
                    : workflowForm.workflowId
                      ? "Update workflow"
                      : "Create workflow"}
                </button>
                <button
                  className="ghost-button"
                  disabled={busy === "workflow" || workflowForm.workflowId === null}
                  onClick={handleWorkflowDelete}
                  type="button"
                >
                  Delete
                </button>
                <button
                  className="secondary-button"
                  onClick={() => setWorkflowForm(emptyWorkflowForm)}
                  type="button"
                >
                  New
                </button>
              </div>
            </form>
          </section>

          <section className="panel">
            <div className="section-heading">
              <p className="eyebrow">Tool Catalog</p>
              <h2>Define reusable tools</h2>
            </div>

            <div className="action-row">
              <button
                className="secondary-button"
                disabled={busy === "tool-seed"}
                onClick={handleSeedDefaultTools}
                type="button"
              >
                {busy === "tool-seed" ? "Seeding..." : "Seed default tools"}
              </button>
            </div>

            <div className="record-list">
              {(tools ?? []).length === 0 ? (
                <div className="empty-state">
                  <p>No tools yet. Add one with the form below.</p>
                </div>
              ) : (
                (tools ?? []).map((tool) => (
                  <button
                    className={`record-card ${toolForm.toolId === tool._id ? "is-active" : ""}`}
                    key={tool._id}
                    onClick={() => selectTool(tool)}
                    type="button"
                  >
                    <div>
                      <div className="record-title-row">
                        <strong>{tool.name}</strong>
                        <span className={`status-pill status-${tool.enabled ? "running" : "stopped"}`}>
                          {tool.enabled ? "enabled" : "disabled"}
                        </span>
                      </div>
                      <p className="muted-copy">
                        {tool.category ?? "uncategorized"} · @{tool.key}
                      </p>
                      <p className="record-description">
                        {tool.description ?? "No tool description yet."}
                      </p>
                    </div>
                  </button>
                ))
              )}
            </div>

            <form className="panel-form" onSubmit={handleToolSubmit}>
              <label>
                <span>Tool name</span>
                <input
                  value={toolForm.name}
                  onChange={(event) =>
                    setToolForm((current) => ({
                      ...current,
                      name: event.target.value,
                      key: current.key || normalizeKey(event.target.value),
                    }))
                  }
                  placeholder="Search docs"
                  required
                />
              </label>

              <label>
                <span>Key</span>
                <input
                  value={toolForm.key}
                  onChange={(event) =>
                    setToolForm((current) => ({
                      ...current,
                      key: event.target.value,
                    }))
                  }
                  placeholder="search-docs"
                  required
                />
              </label>

              <label>
                <span>Category</span>
                <input
                  value={toolForm.category}
                  onChange={(event) =>
                    setToolForm((current) => ({
                      ...current,
                      category: event.target.value,
                    }))
                  }
                  placeholder="research"
                />
              </label>

              <label>
                <span>Description</span>
                <textarea
                  value={toolForm.description}
                  onChange={(event) =>
                    setToolForm((current) => ({
                      ...current,
                      description: event.target.value,
                    }))
                  }
                  rows={3}
                  placeholder="What the tool does"
                />
              </label>

              <label>
                <span>Spec</span>
                <textarea
                  value={toolForm.spec}
                  onChange={(event) =>
                    setToolForm((current) => ({
                      ...current,
                      spec: event.target.value,
                    }))
                  }
                  rows={4}
                  placeholder="Optional tool configuration or usage notes"
                />
              </label>

              <label className="toggle-field">
                <span>Enabled</span>
                <input
                  checked={toolForm.enabled}
                  onChange={(event) =>
                    setToolForm((current) => ({
                      ...current,
                      enabled: event.target.checked,
                    }))
                  }
                  type="checkbox"
                />
              </label>

              <div className="action-row">
                <button className="primary-button" disabled={busy === "tool"} type="submit">
                  {busy === "tool"
                    ? "Saving..."
                    : toolForm.toolId
                      ? "Update tool"
                      : "Create tool"}
                </button>
                <button
                  className="ghost-button"
                  disabled={busy === "tool" || toolForm.toolId === null}
                  onClick={handleToolDelete}
                  type="button"
                >
                  Delete
                </button>
                <button
                  className="secondary-button"
                  onClick={() => setToolForm(emptyToolForm)}
                  type="button"
                >
                  New
                </button>
              </div>
            </form>
          </section>

          <section className="panel">
            <div className="section-heading">
              <p className="eyebrow">MCP Servers</p>
              <h2>Add and toggle external MCPs</h2>
            </div>

            <div className="record-list">
              {(mcpServers ?? []).length === 0 ? (
                <div className="empty-state">
                  <p>No MCP servers yet. Add one with the form below.</p>
                </div>
              ) : (
                (mcpServers ?? []).map((server) => (
                  <button
                    className={`record-card ${
                      mcpServerForm.serverId === server._id ? "is-active" : ""
                    }`}
                    key={server._id}
                    onClick={() => selectMcpServer(server)}
                    type="button"
                  >
                    <div>
                      <div className="record-title-row">
                        <strong>{server.name}</strong>
                        <span
                          className={`status-pill status-${
                            server.enabled ? "running" : "stopped"
                          }`}
                        >
                          {server.enabled ? "enabled" : "disabled"}
                        </span>
                      </div>
                      <p className="muted-copy">
                        {server.transport} · @{server.key}
                      </p>
                      <p className="record-description">
                        {server.description ??
                          server.command ??
                          server.url ??
                          "No MCP description yet."}
                      </p>
                    </div>
                  </button>
                ))
              )}
            </div>

            <form className="panel-form" onSubmit={handleMcpServerSubmit}>
              <label>
                <span>MCP name</span>
                <input
                  value={mcpServerForm.name}
                  onChange={(event) =>
                    setMcpServerForm((current) => ({
                      ...current,
                      name: event.target.value,
                      key: current.key || normalizeKey(event.target.value),
                    }))
                  }
                  placeholder="Filesystem"
                  required
                />
              </label>

              <label>
                <span>Key</span>
                <input
                  value={mcpServerForm.key}
                  onChange={(event) =>
                    setMcpServerForm((current) => ({
                      ...current,
                      key: event.target.value,
                    }))
                  }
                  placeholder="filesystem"
                  required
                />
              </label>

              <label>
                <span>Transport</span>
                <select
                  value={mcpServerForm.transport}
                  onChange={(event) =>
                    setMcpServerForm((current) => ({
                      ...current,
                      transport: event.target.value as McpTransport,
                    }))
                  }
                >
                  <option value="stdio">stdio</option>
                  <option value="http">http</option>
                  <option value="sse">sse</option>
                </select>
              </label>

              <label>
                <span>Command</span>
                <input
                  value={mcpServerForm.command}
                  onChange={(event) =>
                    setMcpServerForm((current) => ({
                      ...current,
                      command: event.target.value,
                    }))
                  }
                  placeholder="npx -y @modelcontextprotocol/server-filesystem C:\\repo"
                />
              </label>

              <label>
                <span>URL</span>
                <input
                  value={mcpServerForm.url}
                  onChange={(event) =>
                    setMcpServerForm((current) => ({
                      ...current,
                      url: event.target.value,
                    }))
                  }
                  placeholder="https://example.com/mcp"
                  type="url"
                />
              </label>

              <label>
                <span>Description</span>
                <textarea
                  value={mcpServerForm.description}
                  onChange={(event) =>
                    setMcpServerForm((current) => ({
                      ...current,
                      description: event.target.value,
                    }))
                  }
                  placeholder="What this MCP exposes"
                  rows={3}
                />
              </label>

              <label>
                <span>Env / config JSON</span>
                <textarea
                  value={mcpServerForm.envJson}
                  onChange={(event) =>
                    setMcpServerForm((current) => ({
                      ...current,
                      envJson: event.target.value,
                    }))
                  }
                  placeholder='{"API_KEY":"..."}'
                  rows={4}
                />
              </label>

              <label className="toggle-field">
                <span>Enabled</span>
                <input
                  checked={mcpServerForm.enabled}
                  onChange={(event) =>
                    setMcpServerForm((current) => ({
                      ...current,
                      enabled: event.target.checked,
                    }))
                  }
                  type="checkbox"
                />
              </label>

              <div className="action-row">
                <button className="primary-button" disabled={busy === "mcp"} type="submit">
                  {busy === "mcp"
                    ? "Saving..."
                    : mcpServerForm.serverId
                      ? "Update MCP"
                      : "Create MCP"}
                </button>
                <button
                  className="ghost-button"
                  disabled={busy === "mcp" || mcpServerForm.serverId === null}
                  onClick={handleMcpServerDelete}
                  type="button"
                >
                  Delete
                </button>
                <button
                  className="secondary-button"
                  onClick={() => setMcpServerForm(emptyMcpServerForm)}
                  type="button"
                >
                  New
                </button>
              </div>
            </form>
          </section>
        </div>

        <section className="panel workflow-scope-panel">
          <div className="section-heading">
            <p className="eyebrow">Selected Workflow</p>
            <h2>Assign tools to planner and executor roles</h2>
          </div>

          <label className="workflow-picker">
            <span>Workflow</span>
            <select
              value={activeWorkflowId ?? ""}
              onChange={(event) => setActiveWorkflowId(event.target.value || null)}
            >
              <option value="">Select a workflow</option>
              {(workflows ?? []).map((workflow) => (
                <option key={workflow._id} value={workflow._id}>
                  {workflow.name}
                </option>
              ))}
            </select>
          </label>

          {scope?.workflow ? (
            <>
              <div className="scope-summary">
                <article className="scope-card">
                  <span className="stat-label">Workflow</span>
                  <strong>{scope.workflow.name}</strong>
                  <p>{scope.workflow.description ?? "No description yet."}</p>
                </article>
                <article className="scope-card">
                  <span className="stat-label">Planner assignments</span>
                  <strong>{plannerAssignments.length}</strong>
                  <p>Tools available to the planner agent.</p>
                </article>
                <article className="scope-card">
                  <span className="stat-label">Executor assignments</span>
                  <strong>{executorAssignments.length}</strong>
                  <p>Tools available to the executor agent.</p>
                </article>
                <article className="scope-card">
                  <span className="stat-label">Workspace folders</span>
                  <strong>
                    {Object.values(scope.foldersByWorkspace).reduce(
                      (sum, folders) => sum + folders.length,
                      0,
                    )}
                  </strong>
                  <p>Folders currently exposed through workflow workspaces.</p>
                </article>
              </div>

              <section className="workspace-section">
                <div className="section-heading">
                  <p className="eyebrow">Workspace Access</p>
                  <h3>Attach folders through a workspace menu</h3>
                </div>

                <label className="workflow-picker">
                  <span>Workspace</span>
                  <select
                    value={activeWorkspaceId ?? ""}
                    onChange={(event) => {
                      const nextWorkspaceId = event.target.value || null;
                      setActiveWorkspaceId(nextWorkspaceId);
                      const nextWorkspace = workspaces.find(
                        (workspace) => workspace._id === nextWorkspaceId,
                      );
                      setWorkspaceForm(
                        nextWorkspace
                          ? toWorkspaceFormState(nextWorkspace)
                          : createEmptyWorkspaceForm(activeWorkflowId ?? ""),
                      );
                    }}
                  >
                    <option value="">Create or select a workspace</option>
                    {workspaces.map((workspace) => (
                      <option key={workspace._id} value={workspace._id}>
                        {workspace.name}
                      </option>
                    ))}
                  </select>
                </label>

                <div className="record-list workspace-list">
                  {workspaces.length > 0 ? (
                    workspaces.map((workspace) => (
                      <button
                        className={`record-card ${activeWorkspaceId === workspace._id ? "is-active" : ""}`}
                        key={workspace._id}
                        onClick={() => selectWorkspace(workspace)}
                        type="button"
                      >
                        <div>
                          <div className="record-title-row">
                            <strong>{workspace.name}</strong>
                            <span
                              className={`status-pill status-${workspace.enabled ? "running" : "stopped"}`}
                            >
                              {workspace.enabled ? "enabled" : "disabled"}
                            </span>
                          </div>
                          <p className="record-description">
                            {workspace.description ?? "No workspace description yet."}
                          </p>
                        </div>
                      </button>
                    ))
                  ) : (
                    <div className="empty-state">
                      <p>No workspaces yet. Add one for this workflow below.</p>
                    </div>
                  )}
                </div>

                <form className="panel-form workspace-form" onSubmit={handleWorkspaceSubmit}>
                  <label>
                    <span>Workspace name</span>
                    <input
                      value={workspaceForm.name}
                      onChange={(event) =>
                        setWorkspaceForm((current) => ({
                          ...current,
                          workflowId: activeWorkflowId ?? current.workflowId,
                          name: event.target.value,
                        }))
                      }
                      placeholder="Primary repo"
                      required
                    />
                  </label>

                  <label>
                    <span>Description</span>
                    <textarea
                      value={workspaceForm.description}
                      onChange={(event) =>
                        setWorkspaceForm((current) => ({
                          ...current,
                          description: event.target.value,
                        }))
                      }
                      placeholder="What this workspace gives the agent access to"
                      rows={3}
                    />
                  </label>

                  <label className="toggle-field">
                    <span>Enabled</span>
                    <input
                      checked={workspaceForm.enabled}
                      onChange={(event) =>
                        setWorkspaceForm((current) => ({
                          ...current,
                          enabled: event.target.checked,
                        }))
                      }
                      type="checkbox"
                    />
                  </label>

                  <div className="action-row">
                    <button className="primary-button" disabled={busy === "workspace"} type="submit">
                      {busy === "workspace"
                        ? "Saving..."
                        : workspaceForm.workspaceId
                          ? "Update workspace"
                          : "Create workspace"}
                    </button>
                    <button
                      className="ghost-button"
                      disabled={busy === "workspace" || workspaceForm.workspaceId === null}
                      onClick={handleWorkspaceDelete}
                      type="button"
                    >
                      Delete
                    </button>
                    <button
                      className="secondary-button"
                      onClick={() => setWorkspaceForm(createEmptyWorkspaceForm(activeWorkflowId ?? ""))}
                      type="button"
                    >
                      New
                    </button>
                  </div>
                </form>

                <div className="workspace-folders">
                  <div className="section-heading">
                    <p className="eyebrow">Folders</p>
                    <h3>{activeWorkspace ? `Folders in ${activeWorkspace.name}` : "Add folder access"}</h3>
                  </div>

                  {activeWorkspace ? (
                    <>
                      <form className="panel-form folder-form" onSubmit={handleFolderSubmit}>
                        <label>
                          <span>Folder path</span>
                          <input
                            value={folderForm.path}
                            onChange={(event) =>
                              setFolderForm((current) => ({
                                ...current,
                                workspaceId: activeWorkspace._id,
                                path: event.target.value,
                              }))
                            }
                            placeholder="C:\\Users\\James\\projects\\app"
                            required
                          />
                        </label>

                        <label>
                          <span>Label</span>
                          <input
                            value={folderForm.label}
                            onChange={(event) =>
                              setFolderForm((current) => ({
                                ...current,
                                label: event.target.value,
                              }))
                            }
                            placeholder="App source"
                          />
                        </label>

                        <div className="action-row">
                          <button className="primary-button" disabled={busy === "folder"} type="submit">
                            {busy === "folder" ? "Adding..." : "Add folder"}
                          </button>
                        </div>
                      </form>

                      <div className="folder-list">
                        {activeWorkspaceFolders.length > 0 ? (
                          activeWorkspaceFolders.map((folder) => (
                            <article className="folder-card" key={folder._id}>
                              <div>
                                <strong>{folder.label ?? folder.path}</strong>
                                <p className="muted-copy">{folder.path}</p>
                              </div>
                              <button
                                className="ghost-button"
                                onClick={() => handleFolderDelete(folder._id)}
                                type="button"
                              >
                                Remove
                              </button>
                            </article>
                          ))
                        ) : (
                          <div className="empty-state">
                            <p>No folders attached yet. Add the first path above.</p>
                          </div>
                        )}
                      </div>
                    </>
                  ) : (
                    <div className="empty-state">
                      <p>Select a workspace from the menu to manage folders.</p>
                    </div>
                  )}
                </div>
              </section>

              <form className="panel-form assignment-form" onSubmit={handleAssignmentSubmit}>
                <label>
                  <span>Tool</span>
                  <select
                    value={assignmentForm.toolId}
                    onChange={(event) =>
                      setAssignmentForm((current) => ({
                        ...current,
                        toolId: event.target.value,
                      }))
                    }
                    required
                  >
                    <option value="">Choose a tool</option>
                    {(tools ?? []).map((tool) => (
                      <option key={tool._id} value={tool._id}>
                        {tool.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label>
                  <span>Role</span>
                  <select
                    value={assignmentForm.role}
                    onChange={(event) =>
                      setAssignmentForm((current) => ({
                        ...current,
                        role: event.target.value as AgentRole,
                      }))
                    }
                  >
                    <option value="planner">Planner</option>
                    <option value="executor">Executor</option>
                  </select>
                </label>

                <label>
                  <span>Priority</span>
                  <input
                    type="number"
                    value={assignmentForm.priority}
                    onChange={(event) =>
                      setAssignmentForm((current) => ({
                        ...current,
                        priority: Number(event.target.value),
                      }))
                    }
                  />
                </label>

                <label>
                  <span>Notes</span>
                  <input
                    value={assignmentForm.notes}
                    onChange={(event) =>
                      setAssignmentForm((current) => ({
                        ...current,
                        notes: event.target.value,
                      }))
                    }
                    placeholder="Why this tool is scoped here"
                  />
                </label>

                <label className="toggle-field">
                  <span>Enabled</span>
                  <input
                    checked={assignmentForm.enabled}
                    onChange={(event) =>
                      setAssignmentForm((current) => ({
                        ...current,
                        enabled: event.target.checked,
                      }))
                    }
                    type="checkbox"
                  />
                </label>

                <div className="action-row">
                  <button className="primary-button" disabled={busy === "assignment"} type="submit">
                    {busy === "assignment" ? "Saving..." : "Save assignment"}
                  </button>
                </div>
              </form>

              <div className="assignment-sections">
                <section>
                  <div className="section-heading">
                    <p className="eyebrow">Planner</p>
                    <h3>Tools available to the planner</h3>
                  </div>
                  <div className="assignment-list">
                    {plannerAssignments.length > 0 ? (
                      plannerAssignments.map((assignment) => (
                        <AssignmentRow
                          api={api}
                          assignment={assignment}
                          key={assignment._id}
                          tool={toolsById.get(assignment.toolId)}
                        />
                      ))
                    ) : (
                      <div className="empty-state">
                        <p>No planner tools assigned yet.</p>
                      </div>
                    )}
                  </div>
                </section>

                <section>
                  <div className="section-heading">
                    <p className="eyebrow">Executor</p>
                    <h3>Tools available to the executor</h3>
                  </div>
                  <div className="assignment-list">
                    {executorAssignments.length > 0 ? (
                      executorAssignments.map((assignment) => (
                        <AssignmentRow
                          api={api}
                          assignment={assignment}
                          key={assignment._id}
                          tool={toolsById.get(assignment.toolId)}
                        />
                      ))
                    ) : (
                      <div className="empty-state">
                        <p>No executor tools assigned yet.</p>
                      </div>
                    )}
                  </div>
                </section>
              </div>
            </>
          ) : (
            <div className="empty-state">
              <p>Select a workflow to scope tool availability.</p>
            </div>
          )}
        </section>
      </section>

      {message ? <p className="feedback tooling-message">{message}</p> : null}
    </main>
  );
}
