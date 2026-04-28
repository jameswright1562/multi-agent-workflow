import { expect, test, type Locator, type Page } from "@playwright/test";
import { ConvexHttpClient } from "convex/browser";
import { randomUUID } from "node:crypto";
import { api } from "../../convex/_generated/api";

// -- Config ----------------------------------------------------------------

type ProviderSeed = {
  name: string;
  slug: string;
  baseUrl: string;
  apiKey: string;
};

const convexUrl = process.env.VITE_CONVEX_URL ?? "http://127.0.0.1:3210";
const convex = new ConvexHttpClient(convexUrl);
const LMS_BASE_URL = process.env.LMS_BASE_URL ?? "http://localhost:1234/v1";
const LMS_API_KEY = process.env.LMS_API_KEY ?? "lm-studio";
const LMS_MODEL_HINT = process.env.LMS_MODEL ?? "qwen";
const E2E_LMS_PREFIX = "e2e-lms-";
const E2E_PROVIDER_PREFIX = "e2e-provider-";
const E2E_TOOLING_PREFIX = "e2e-tooling-";
const E2E_TASK_PREFIX = "E2E TASK:";

// -- Helpers ---------------------------------------------------------------

function makeLmsProviderSeed(): ProviderSeed {
  const suffix = randomUUID().slice(0, 8);
  return {
    name: `LM Studio E2E ${suffix}`,
    slug: `${E2E_LMS_PREFIX}${suffix}`,
    baseUrl: LMS_BASE_URL,
    apiKey: LMS_API_KEY,
  };
}

function makeMockProviderSeed(): ProviderSeed {
  const suffix = randomUUID().slice(0, 8);
  return {
    name: `E2E Provider ${suffix}`,
    slug: `${E2E_PROVIDER_PREFIX}${suffix}`,
    baseUrl: "https://example.com/v1",
    apiKey: `sk-test-${suffix}`,
  };
}

function makeToolingKey() {
  return `${E2E_TOOLING_PREFIX}${randomUUID().slice(0, 8)}`;
}

function makeTask() {
  return `${E2E_TASK_PREFIX} ${randomUUID().slice(0, 8)} verify multi-agent execution`;
}

function getWorkflowSubcard(page: Page, heading: string) {
  return page
    .locator(".workflow-subcard")
    .filter({ has: page.getByRole("heading", { name: heading }) });
}

function getScopedSelect(container: Locator, index: number) {
  return container.locator("select").nth(index);
}

async function openApp(page: Page) {
  await page.goto("/");
  await expect(page.getByText("Operations Portal")).toBeVisible();
}

async function cleanupE2EState() {
  let lastError: unknown;
  for (let attempt = 0; attempt < 30; attempt += 1) {
    try {
      await convex.mutation(api.e2e.cleanupState, {});
      return;
    } catch (error) {
      lastError = error;
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }
  throw lastError;
}

async function createProvider(page: Page, seed: ProviderSeed) {
  await openApp(page);
  await page.getByLabel("Provider name").fill(seed.name);
  await page.getByLabel("Slug").fill(seed.slug);
  await page.getByLabel("Base URL").fill(seed.baseUrl);
  await page.getByLabel("API key").fill(seed.apiKey);
  await page.getByRole("button", { name: "Save provider" }).click();
  await expect(page.getByText("Provider saved.")).toBeVisible();

  const card = page
    .locator("article.agent-card")
    .filter({ has: page.getByRole("heading", { name: seed.name }) });
  await expect(card).toBeVisible();
  return { seed, card };
}

async function syncMockModels(card: Locator, seed: ProviderSeed) {
  await card.getByRole("button", { name: "Sync models" }).click();
  await expect(card.locator(".model-chip")).toHaveCount(2);
  await expect(card.getByText(/Discovered 2 models/)).toBeVisible();
}

async function syncLmsModels(card: Locator) {
  await card.getByRole("button", { name: "Sync models" }).click();
  await expect(card.locator(".model-chip").first()).toBeVisible({
    timeout: 30_000,
  });
}

async function goToSection(
  page: Page,
  name: "Providers" | "Chat" | "Workflows" | "Tooling",
) {
  const navbar = page.locator("header.portal-navbar");
  await navbar.getByRole("button", { name, exact: true }).click();
}

async function isLmsAvailable(): Promise<boolean> {
  try {
    const response = await fetch(`${LMS_BASE_URL}/models`, {
      signal: AbortSignal.timeout(5000),
    });
    return response.ok;
  } catch {
    return false;
  }
}

// -- Setup / Teardown ------------------------------------------------------

test.beforeEach(async () => {
  await cleanupE2EState();
});

test.afterEach(async ({ page }) => {
  try {
    await page.goto("about:blank");
  } catch {
    // noop
  }
  await cleanupE2EState();
});

// ==========================================================================
// Portal Navigation
// ==========================================================================

test("portal navigation renders all four sections and switches between them", async ({
  page,
}) => {
  await openApp(page);

  const navbar = page.locator("header.portal-navbar");
  for (const section of ["Providers", "Chat", "Workflows", "Tooling"]) {
    await expect(
      navbar.getByRole("button", { name: section, exact: true }),
    ).toBeVisible();
  }

  await goToSection(page, "Chat");
  await expect(page.getByText("Provider-backed chat")).toBeVisible();

  await goToSection(page, "Workflows");
  await expect(
    page.getByText("Plan with one agent, then execute with another."),
  ).toBeVisible();

  await goToSection(page, "Tooling");
  await expect(
    page.getByText("Assign tools to planner and executor roles"),
  ).toBeVisible();

  await goToSection(page, "Providers");
  await expect(page.getByLabel("Provider name")).toBeVisible();
  await expect(page.getByText("Provider agent network")).toBeVisible();
});

test("portal hero stats show provider, agent, and model counts", async ({
  page,
}) => {
  const seed = makeMockProviderSeed();
  await createProvider(page, seed);

  await expect(page.locator(".stat-card").first()).toContainText("Providers");
  await expect(page.locator(".stat-card").first()).toContainText("1");
});

// ==========================================================================
// Provider Management
// ==========================================================================

test("provider edit pre-fills the form and updates on save", async ({
  page,
}) => {
  const seed = makeMockProviderSeed();
  const { card } = await createProvider(page, seed);

  await card.getByRole("button", { name: "Edit" }).click();
  await expect(page.getByText("Editing provider.")).toBeVisible();
  await expect(page.getByLabel("Provider name")).toHaveValue(seed.name);
  await expect(page.getByLabel("Slug")).toHaveValue(seed.slug);
  await expect(page.getByLabel("Base URL")).toHaveValue(seed.baseUrl);
  await expect(
    page.getByRole("button", { name: "Update provider" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Cancel" })).toBeVisible();

  const newName = `Updated ${seed.name}`;
  await page.getByLabel("Provider name").fill(newName);
  await page.getByRole("button", { name: "Update provider" }).click();
  await expect(page.getByText("Provider updated successfully.")).toBeVisible();

  const updatedCard = page
    .locator("article.agent-card")
    .filter({ has: page.getByRole("heading", { name: newName }) });
  await expect(updatedCard).toBeVisible();
});

test("provider edit cancel restores the form", async ({ page }) => {
  const seed = makeMockProviderSeed();
  const { card } = await createProvider(page, seed);

  await card.getByRole("button", { name: "Edit" }).click();
  await expect(page.getByLabel("Provider name")).toHaveValue(seed.name);
  await page.getByRole("button", { name: "Cancel" }).click();

  await expect(page.getByLabel("Provider name")).toHaveValue("");
  await expect(page.getByLabel("Slug")).toHaveValue("");
});

test("provider deletion removes the card after confirmation", async ({
  page,
}) => {
  const seed = makeMockProviderSeed();
  const { card } = await createProvider(page, seed);

  page.on("dialog", (dialog) => dialog.accept());
  await card.getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText(`Provider "${seed.name}" deleted.`)).toBeVisible();
  await expect(
    page
      .locator("article.agent-card")
      .filter({ has: page.getByRole("heading", { name: seed.name }) }),
  ).toHaveCount(0);
});

test("provider deletion can be cancelled", async ({ page }) => {
  const seed = makeMockProviderSeed();
  const { card } = await createProvider(page, seed);

  page.on("dialog", (dialog) => dialog.dismiss());
  await card.getByRole("button", { name: "Delete" }).click();

  await expect(card).toBeVisible();
});

test("provider refresh auth button works for mock provider", async ({
  page,
}) => {
  const seed = makeMockProviderSeed();
  const { card } = await createProvider(page, seed);

  await card.getByRole("button", { name: "Refresh auth" }).click();
  await expect(
    page.getByText(/static access token|credentials refreshed/),
  ).toBeVisible();
});

// ==========================================================================
// LM Studio Provider Integration (requires LM Studio running locally)
// ==========================================================================

test("LM Studio provider registers and discovers real models", async ({
  page,
}) => {
  const available = await isLmsAvailable();
  test.skip(!available, "LM Studio is not running at " + LMS_BASE_URL);

  const seed = makeLmsProviderSeed();
  const { card } = await createProvider(page, seed);

  await syncLmsModels(card);
  const modelChips = card.locator(".model-chip");
  const chipCount = await modelChips.count();
  expect(chipCount).toBeGreaterThan(0);

  const chipTexts: string[] = [];
  for (let i = 0; i < chipCount; i++) {
    chipTexts.push((await modelChips.nth(i).textContent()) ?? "");
  }
  const hasQwen = chipTexts.some((text) =>
    text.toLowerCase().includes(LMS_MODEL_HINT.toLowerCase()),
  );
  expect(hasQwen).toBe(true);
});

test("LM Studio provider start sets agent to running", async ({ page }) => {
  const available = await isLmsAvailable();
  test.skip(!available, "LM Studio is not running at " + LMS_BASE_URL);
  test.setTimeout(60_000);

  const seed = makeLmsProviderSeed();
  const { card } = await createProvider(page, seed);

  await card.getByRole("button", { name: "Start" }).click();
  await expect(card.locator(".status-pill")).toContainText("running", {
    timeout: 30_000,
  });
  await expect(card.locator(".model-chip").first()).toBeVisible();

  await card.getByRole("button", { name: "Stop" }).click();
  await expect(card.locator(".status-pill")).toContainText("stopped");
});

// ==========================================================================
// Chat with LM Studio
// ==========================================================================

test("chat with LM Studio sends a prompt and receives a real response", async ({
  page,
}) => {
  const available = await isLmsAvailable();
  test.skip(!available, "LM Studio is not running at " + LMS_BASE_URL);
  test.setTimeout(120_000);

  const seed = makeLmsProviderSeed();
  const { card } = await createProvider(page, seed);
  await syncLmsModels(card);

  await card.getByRole("button", { name: "Chat with this provider" }).click();

  const chatForm = page.locator(".chat-form");
  await expect(chatForm).toBeVisible();
  const chatProviderSelect = getScopedSelect(chatForm, 0);
  const chatModelSelect = getScopedSelect(chatForm, 1);
  await expect(chatProviderSelect).toBeEnabled();
  await chatProviderSelect.selectOption({ label: seed.name });
  await expect(chatModelSelect).toBeEnabled();

  const modelOptions = chatModelSelect.locator("option");
  const optionCount = await modelOptions.count();
  let targetModelLabel: string | null = null;
  for (let i = 0; i < optionCount; i++) {
    const text = (await modelOptions.nth(i).textContent()) ?? "";
    if (text.toLowerCase().includes(LMS_MODEL_HINT.toLowerCase())) {
      targetModelLabel = text.trim();
      break;
    }
  }
  expect(targetModelLabel).not.toBeNull();
  await chatModelSelect.selectOption({ label: targetModelLabel! });

  await chatForm.getByLabel("Session title").fill("LM Studio E2E Session");
  await page
    .getByRole("button", { name: "Start session", exact: true })
    .click();
  await expect(page.locator(".chat-thread-heading h2")).toHaveText(
    "LM Studio E2E Session",
  );

  await page.getByLabel("Send a prompt").fill("Reply with exactly: hello e2e");
  await page
    .getByRole("button", { name: "Send prompt", exact: true })
    .click();

  await expect(
    page.locator(".message-content").filter({ hasText: /.{4,}/ }),
  ).toHaveCount(2, { timeout: 90_000 });
});

test("chat creates multiple sessions and allows switching between them", async ({
  page,
}) => {
  const seed = makeMockProviderSeed();
  const { card } = await createProvider(page, seed);
  await syncMockModels(card, seed);

  await card.getByRole("button", { name: "Chat with this provider" }).click();

  const chatForm = page.locator(".chat-form");
  const chatProviderSelect = getScopedSelect(chatForm, 0);
  const chatModelSelect = getScopedSelect(chatForm, 1);

  await chatProviderSelect.selectOption({ label: seed.name });
  await chatModelSelect.selectOption({
    label: `${seed.name} Planner (${seed.slug}-planner)`,
  });
  await chatForm.getByLabel("Session title").fill("Session Alpha");
  await page
    .getByRole("button", { name: "Start session", exact: true })
    .click();
  await expect(page.locator(".chat-thread-heading h2")).toHaveText(
    "Session Alpha",
  );

  await chatProviderSelect.selectOption({ label: seed.name });
  await chatModelSelect.selectOption({
    label: `${seed.name} Executor (${seed.slug}-executor)`,
  });
  await chatForm.getByLabel("Session title").fill("Session Beta");
  await page
    .getByRole("button", { name: "Start session", exact: true })
    .click();
  await expect(page.locator(".chat-thread-heading h2")).toHaveText(
    "Session Beta",
  );

  await expect(page.locator(".chat-session-item")).toHaveCount(2);

  await page.locator(".chat-session-item").filter({ hasText: "Session Alpha" }).click();
  await expect(page.locator(".chat-thread-heading h2")).toHaveText(
    "Session Alpha",
  );
});

test("chat model favorites can be toggled", async ({ page }) => {
  const seed = makeMockProviderSeed();
  const { card } = await createProvider(page, seed);
  await syncMockModels(card, seed);

  await card.getByRole("button", { name: "Chat with this provider" }).click();

  const chatForm = page.locator(".chat-form");
  const chatProviderSelect = getScopedSelect(chatForm, 0);
  await chatProviderSelect.selectOption({ label: seed.name });

  const favoriteButton = page
    .locator(".chat-favorite-button")
    .filter({ hasText: `${seed.name} Planner` });
  await expect(favoriteButton).toBeVisible();
  await favoriteButton.click();
  await expect(
    page.getByText(`${seed.name} Planner is now a favorite model.`),
  ).toBeVisible();

  await favoriteButton.click();
  await expect(
    page.getByText(`${seed.name} Planner is no longer a favorite model.`),
  ).toBeVisible();
});

test("chat close conversation button hides the thread", async ({ page }) => {
  const seed = makeMockProviderSeed();
  const { card } = await createProvider(page, seed);
  await syncMockModels(card, seed);

  await card.getByRole("button", { name: "Chat with this provider" }).click();

  const chatForm = page.locator(".chat-form");
  const chatProviderSelect = getScopedSelect(chatForm, 0);
  const chatModelSelect = getScopedSelect(chatForm, 1);
  await chatProviderSelect.selectOption({ label: seed.name });
  await chatModelSelect.selectOption({
    label: `${seed.name} Planner (${seed.slug}-planner)`,
  });
  await chatForm.getByLabel("Session title").fill("Closable Session");
  await page
    .getByRole("button", { name: "Start session", exact: true })
    .click();
  await expect(page.locator(".chat-thread-heading h2")).toHaveText(
    "Closable Session",
  );

  await page.getByRole("button", { name: "Close conversation" }).click();
  await expect(page.locator(".chat-thread-heading h2")).toHaveText(
    "Select a session to read or continue the thread",
  );
});

test("chat shows session metadata in the sidebar list", async ({ page }) => {
  const seed = makeMockProviderSeed();
  const { card } = await createProvider(page, seed);
  await syncMockModels(card, seed);

  await card.getByRole("button", { name: "Chat with this provider" }).click();

  const chatForm = page.locator(".chat-form");
  const chatProviderSelect = getScopedSelect(chatForm, 0);
  const chatModelSelect = getScopedSelect(chatForm, 1);
  await chatProviderSelect.selectOption({ label: seed.name });
  await chatModelSelect.selectOption({
    label: `${seed.name} Planner (${seed.slug}-planner)`,
  });
  await chatForm.getByLabel("Session title").fill("Meta Session");
  await page
    .getByRole("button", { name: "Start session", exact: true })
    .click();

  const sessionItem = page
    .locator(".chat-session-item")
    .filter({ hasText: "Meta Session" });
  await expect(sessionItem).toBeVisible();
  await expect(sessionItem).toContainText(seed.name);
  await expect(sessionItem).toContainText("0 messages");

  await page.getByLabel("Send a prompt").fill("Quick test message");
  await page
    .getByRole("button", { name: "Send prompt", exact: true })
    .click();
  await expect(
    page
      .locator(".message-content")
      .filter({ hasText: `Mock response from ${seed.name}` }),
  ).toBeVisible();

  await expect(sessionItem).toContainText("2 messages");
});

// ==========================================================================
// Workflow Studio
// ==========================================================================

test("workflow draft can be saved, loaded from list, and reset", async ({
  page,
}) => {
  const seed = makeMockProviderSeed();
  const { card } = await createProvider(page, seed);
  await syncMockModels(card, seed);

  await goToSection(page, "Workflows");

  const task = makeTask();
  await page.getByLabel("Task").fill(task);

  const plannerCard = getWorkflowSubcard(page, "Choose the planner");
  const plannerProviderSelect = getScopedSelect(plannerCard, 0);
  const plannerModelSelect = getScopedSelect(plannerCard, 1);
  await plannerProviderSelect.selectOption({ label: seed.name });
  await plannerModelSelect.selectOption({
    label: `${seed.name} Planner`,
  });

  const executorCard = getWorkflowSubcard(page, "Choose the executor");
  const executorProviderSelect = getScopedSelect(executorCard, 0);
  const executorModelSelect = getScopedSelect(executorCard, 1);
  await executorProviderSelect.selectOption({ label: seed.name });
  await executorModelSelect.selectOption({
    label: `${seed.name} Executor`,
  });

  await page
    .getByRole("button", { name: "Save draft", exact: true })
    .click();
  await expect(page.getByText("Workflow draft saved.")).toBeVisible();

  await page.getByRole("button", { name: "Reset" }).click();
  await expect(page.getByLabel("Task")).toHaveValue("");
  await expect(getScopedSelect(plannerCard, 0)).toHaveValue("");
  await expect(getScopedSelect(executorCard, 0)).toHaveValue("");

  const draftSelect = page.locator(".workflow-form select").first();
  const draftOptions = draftSelect.locator("option");
  const draftOptionCount = await draftOptions.count();
  expect(draftOptionCount).toBeGreaterThan(1);

  await draftSelect.selectOption({ index: 1 });
  await expect(page.getByLabel("Task")).not.toHaveValue("");
});

test("workflow model favorites toggle in the studio", async ({ page }) => {
  const seed = makeMockProviderSeed();
  const { card } = await createProvider(page, seed);
  await syncMockModels(card, seed);

  await goToSection(page, "Workflows");

  const plannerCard = getWorkflowSubcard(page, "Choose the planner");
  const plannerProviderSelect = getScopedSelect(plannerCard, 0);
  await plannerProviderSelect.selectOption({ label: seed.name });

  const favoriteButton = plannerCard
    .locator(".workflow-favorite-button")
    .filter({ hasText: `${seed.name} Planner` });
  await expect(favoriteButton).toBeVisible();
  await favoriteButton.click();
  await expect(
    page.getByText(`${seed.name} Planner is now a favorite model.`),
  ).toBeVisible();

  await favoriteButton.click();
  await expect(
    page.getByText(`${seed.name} Planner is no longer a favorite model.`),
  ).toBeVisible();
});

test("workflow planning and execution produce output and run history with mock provider", async ({
  page,
}) => {
  const seed = makeMockProviderSeed();
  const { card } = await createProvider(page, seed);
  await syncMockModels(card, seed);

  await goToSection(page, "Workflows");

  const task = makeTask();
  await page.getByLabel("Task").fill(task);

  const plannerCard = getWorkflowSubcard(page, "Choose the planner");
  await getScopedSelect(plannerCard, 0).selectOption({ label: seed.name });
  await getScopedSelect(plannerCard, 1).selectOption({
    label: `${seed.name} Planner`,
  });

  const executorCard = getWorkflowSubcard(page, "Choose the executor");
  await getScopedSelect(executorCard, 0).selectOption({ label: seed.name });
  await getScopedSelect(executorCard, 1).selectOption({
    label: `${seed.name} Executor`,
  });

  await page
    .getByRole("button", { name: "Save draft", exact: true })
    .click();
  await expect(page.getByText("Workflow draft saved.")).toBeVisible();

  await page
    .getByRole("button", { name: "Start planning", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Planning output" }),
  ).toBeVisible();
  await expect(
    page
      .locator(".workflow-stage")
      .nth(0)
      .locator(".workflow-output"),
  ).toContainText(`Provider: ${seed.name}`);
  await expect(page.locator(".workflow-run")).toHaveCount(1);

  await page
    .getByRole("button", { name: "Run execution", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Execution output" }),
  ).toBeVisible();
  await expect(
    page
      .locator(".workflow-stage")
      .nth(1)
      .locator(".workflow-output"),
  ).toContainText(
    "Execution completed in mock mode for deterministic testing.",
  );
  await expect(page.locator(".workflow-run")).toHaveCount(2);

  const firstRun = page.locator(".workflow-run").first();
  await expect(firstRun).toContainText("execution");
  await expect(firstRun).toContainText(seed.name);
  await expect(firstRun).toContainText("completed");
});

test("workflow workspace name and path fields persist in the draft", async ({
  page,
}) => {
  const seed = makeMockProviderSeed();
  const { card } = await createProvider(page, seed);
  await syncMockModels(card, seed);

  await goToSection(page, "Workflows");

  const task = makeTask();
  await page.getByLabel("Task").fill(task);
  await page.getByLabel("Workspace name").fill("My Workspace");
  await page.getByLabel("Workspace path").fill("C:\\projects\\test");

  const plannerCard = getWorkflowSubcard(page, "Choose the planner");
  await getScopedSelect(plannerCard, 0).selectOption({ label: seed.name });
  await getScopedSelect(plannerCard, 1).selectOption({
    label: `${seed.name} Planner`,
  });

  await page
    .getByRole("button", { name: "Save draft", exact: true })
    .click();
  await expect(page.getByText("Workflow draft saved.")).toBeVisible();
  await expect(page.getByLabel("Workspace name")).toHaveValue("My Workspace");
  await expect(page.getByLabel("Workspace path")).toHaveValue(
    "C:\\projects\\test",
  );
});

// ==========================================================================
// Tooling – Custom Tool CRUD
// ==========================================================================

test("tooling creates, updates, and deletes a custom tool", async ({
  page,
}) => {
  await openApp(page);
  await goToSection(page, "Tooling");

  await expect(
    page.getByRole("button", { name: /Read File/ }),
  ).toBeVisible();

  const toolName = `E2E Tool ${randomUUID().slice(0, 6)}`;
  const toolKey = makeToolingKey();
  await page.getByLabel("Tool name").fill(toolName);
  await page.getByPlaceholder("search-docs").fill(toolKey);
  await page.getByLabel("Category").fill("e2e-testing");
  await page
    .getByPlaceholder("What the tool does")
    .fill("A test tool created by E2E suite");
  await page.getByRole("button", { name: "Create tool", exact: true }).click();
  await expect(page.getByText("Tool saved.")).toBeVisible();
  await expect(page.getByLabel("Tool name")).toHaveValue(toolName);
  await expect(
    page.getByRole("button", { name: "Update tool", exact: true }),
  ).toBeVisible();

  const updatedName = `${toolName} Updated`;
  await page.getByLabel("Tool name").fill(updatedName);
  await page
    .getByRole("button", { name: "Update tool", exact: true })
    .click();
  await expect(page.getByText("Tool saved.")).toBeVisible();
  await expect(page.getByLabel("Tool name")).toHaveValue(updatedName);

  await page.getByRole("button", { name: "Delete", exact: true }).first().click();
  await expect(page.getByText("Tool deleted.")).toBeVisible();
});

// ==========================================================================
// Tooling – MCP Server CRUD
// ==========================================================================

test("tooling creates, updates, and deletes an MCP server", async ({
  page,
}) => {
  await openApp(page);
  await goToSection(page, "Tooling");

  const mcpName = `E2E MCP ${randomUUID().slice(0, 6)}`;
  const mcpKey = makeToolingKey();
  await page.getByLabel("MCP name").fill(mcpName);
  await page
    .locator("form")
    .filter({ has: page.getByLabel("MCP name") })
    .getByPlaceholder("filesystem")
    .fill(mcpKey);
  await page.getByLabel("Command").fill("npx -y @test/mcp-server");
  await page
    .getByPlaceholder("What this MCP exposes")
    .fill("E2E test MCP server");
  await page.getByRole("button", { name: "Create MCP", exact: true }).click();
  await expect(page.getByText("MCP server saved.")).toBeVisible();
  await expect(page.getByLabel("MCP name")).toHaveValue(mcpName);
  await expect(
    page.getByRole("button", { name: "Update MCP", exact: true }),
  ).toBeVisible();

  const updatedMcpName = `${mcpName} Updated`;
  await page.getByLabel("MCP name").fill(updatedMcpName);
  await page
    .getByRole("button", { name: "Update MCP", exact: true })
    .click();
  await expect(page.getByText("MCP server saved.")).toBeVisible();

  const mcpCard = page
    .locator(".record-card")
    .filter({ hasText: updatedMcpName });
  await expect(mcpCard).toBeVisible();

  await page
    .locator("form")
    .filter({ has: page.getByLabel("MCP name") })
    .getByRole("button", { name: "Delete" })
    .click();
  await expect(page.getByText("MCP server deleted.")).toBeVisible();
});

test("tooling MCP transport select allows stdio, http, and sse", async ({
  page,
}) => {
  await openApp(page);
  await goToSection(page, "Tooling");

  const transportSelect = page
    .locator("form")
    .filter({ has: page.getByLabel("MCP name") })
    .getByLabel("Transport");
  await expect(transportSelect).toBeVisible();

  for (const transport of ["stdio", "http", "sse"]) {
    await transportSelect.selectOption(transport);
    await expect(transportSelect).toHaveValue(transport);
  }
});

// ==========================================================================
// Tooling – Workspace, Folder, and Assignment Management
// ==========================================================================

test("tooling manages workflows, workspaces, folders, and assignments end to end", async ({
  page,
}) => {
  await openApp(page);
  await goToSection(page, "Tooling");

  const workflowName = `E2E Tooling WF ${randomUUID().slice(0, 6)}`;
  const workflowKey = makeToolingKey();
  await page.getByLabel("Workflow name").fill(workflowName);
  await page.getByPlaceholder("customer-support").fill(workflowKey);
  await page
    .getByPlaceholder("When this workflow should be used")
    .fill("E2E full tooling test");
  await page
    .getByRole("button", { name: "Create workflow", exact: true })
    .click();
  await expect(
    page.getByText(/Workflow saved with \d+ default tool assignments\./),
  ).toBeVisible();

  await expect(
    page.getByText("Attach folders through a workspace menu"),
  ).toBeVisible();
  await expect(
    page.locator(".assignment-sections section").nth(0),
  ).toContainText("Read File");

  const workspaceName = `WS ${randomUUID().slice(0, 6)}`;
  await page.getByLabel("Workspace name").fill(workspaceName);
  await page
    .getByPlaceholder("What this workspace gives the agent access to")
    .fill("E2E workspace description");
  await page
    .getByRole("button", { name: "Create workspace", exact: true })
    .click();
  await expect(page.getByText("Workspace saved.")).toBeVisible();

  await page
    .getByLabel("Folder path")
    .fill("C:\\Users\\James\\multi-agent-workflow");
  await page.getByRole("button", { name: "Add folder", exact: true }).click();
  await expect(page.getByText("Folder access saved.")).toBeVisible();
  await expect(page.locator(".folder-card").first()).toContainText(
    "C:\\Users\\James\\multi-agent-workflow",
  );

  await page
    .locator(".folder-card")
    .first()
    .getByRole("button", { name: "Remove" })
    .click();
  await expect(page.getByText("Folder removed.")).toBeVisible();
  await expect(page.locator(".folder-card")).toHaveCount(0);

  const assignmentForm = page.locator(".assignment-form");
  await assignmentForm
    .locator("select")
    .nth(0)
    .selectOption({ label: "Read File" });
  await assignmentForm.locator("select").nth(1).selectOption("planner");
  await page
    .getByRole("button", { name: "Save assignment", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Tools available to the planner" }),
  ).toBeVisible();
  await expect(
    page.locator(".assignment-sections section").nth(0),
  ).toContainText("Read File");

  await assignmentForm
    .locator("select")
    .nth(0)
    .selectOption({ label: "Grep" });
  await assignmentForm.locator("select").nth(1).selectOption("executor");
  await page
    .getByRole("button", { name: "Save assignment", exact: true })
    .click();
  await expect(
    page.locator(".assignment-sections section").nth(1),
  ).toContainText("Grep");

  const scopeSummary = page.locator(".scope-summary");
  await expect(scopeSummary).toBeVisible();
  await expect(
    scopeSummary.locator(".scope-card").filter({ hasText: "Workflow" }),
  ).toContainText(workflowName);
});

test("tooling workspace can be updated and deleted", async ({ page }) => {
  await openApp(page);
  await goToSection(page, "Tooling");

  const workflowName = `E2E WF Del ${randomUUID().slice(0, 6)}`;
  const workflowKey = makeToolingKey();
  await page.getByLabel("Workflow name").fill(workflowName);
  await page.getByPlaceholder("customer-support").fill(workflowKey);
  await page
    .getByPlaceholder("When this workflow should be used")
    .fill("E2E delete test");
  await page
    .getByRole("button", { name: "Create workflow", exact: true })
    .click();
  await expect(
    page.getByText(/Workflow saved/),
  ).toBeVisible();

  await page.getByLabel("Workspace name").fill("Temp Workspace");
  await page
    .getByPlaceholder("What this workspace gives the agent access to")
    .fill("Temporary workspace for delete testing");
  await page
    .getByRole("button", { name: "Create workspace", exact: true })
    .click();
  await expect(page.getByText("Workspace saved.")).toBeVisible();

  await page.getByLabel("Workspace name").fill("Temp Workspace Renamed");
  await page
    .getByRole("button", { name: "Update workspace", exact: true })
    .click();
  await expect(page.getByText("Workspace saved.")).toBeVisible();

  const workspaceCard = page
    .locator(".workspace-list .record-card")
    .filter({ hasText: "Temp Workspace Renamed" });
  await expect(workspaceCard).toBeVisible();

  await page
    .locator(".workspace-form")
    .getByRole("button", { name: "Delete" })
    .click();
  await expect(page.getByText("Workspace deleted.")).toBeVisible();
});

test("tooling workflow can be updated and deleted", async ({ page }) => {
  await openApp(page);
  await goToSection(page, "Tooling");

  const workflowName = `E2E WF Upd ${randomUUID().slice(0, 6)}`;
  const workflowKey = makeToolingKey();
  await page.getByLabel("Workflow name").fill(workflowName);
  await page.getByPlaceholder("customer-support").fill(workflowKey);
  await page
    .getByPlaceholder("When this workflow should be used")
    .fill("E2E update test");
  await page
    .getByRole("button", { name: "Create workflow", exact: true })
    .click();
  await expect(page.getByText(/Workflow saved/)).toBeVisible();

  const updatedWorkflowName = `${workflowName} Updated`;
  await page.getByLabel("Workflow name").fill(updatedWorkflowName);
  await page
    .getByRole("button", { name: "Update workflow", exact: true })
    .click();
  await expect(page.getByText(/Workflow saved/)).toBeVisible();
  await expect(page.getByLabel("Workflow name")).toHaveValue(
    updatedWorkflowName,
  );

  await page
    .locator("form")
    .filter({ has: page.getByLabel("Workflow name") })
    .getByRole("button", { name: "Delete" })
    .click();
  await expect(page.getByText("Workflow deleted.")).toBeVisible();
});

// ==========================================================================
// Chat with Mock Provider (deterministic assertions)
// ==========================================================================

test("chat with mock provider produces deterministic response and updates session list", async ({
  page,
}) => {
  const seed = makeMockProviderSeed();
  const { card } = await createProvider(page, seed);
  await syncMockModels(card, seed);

  await card.getByRole("button", { name: "Chat with this provider" }).click();

  const chatForm = page.locator(".chat-form");
  const chatProviderSelect = getScopedSelect(chatForm, 0);
  const chatModelSelect = getScopedSelect(chatForm, 1);
  await chatProviderSelect.selectOption({ label: seed.name });
  await chatModelSelect.selectOption({
    label: `${seed.name} Planner (${seed.slug}-planner)`,
  });
  await chatForm.getByLabel("Session title").fill("Deterministic Chat");
  await page
    .getByRole("button", { name: "Start session", exact: true })
    .click();

  await expect(page.locator(".chat-thread-heading h2")).toHaveText(
    "Deterministic Chat",
  );
  await expect(page.locator(".chat-session-item-active")).toContainText(
    "Deterministic Chat",
  );

  await page
    .getByLabel("Send a prompt")
    .fill("Please summarize the ticket status.");
  await page
    .getByRole("button", { name: "Send prompt", exact: true })
    .click();

  await expect(
    page.locator(".message-content").filter({
      hasText: `Mock response from ${seed.name} using ${seed.slug}-planner.`,
    }),
  ).toBeVisible();
  await expect(
    page.getByText(
      "This reply is deterministic so E2E tests can assert against it.",
    ),
  ).toBeVisible();
});

// ==========================================================================
// Chat Stats
// ==========================================================================

test("chat stats reflect provider and session counts", async ({ page }) => {
  const seed = makeMockProviderSeed();
  const { card } = await createProvider(page, seed);
  await syncMockModels(card, seed);

  await card.getByRole("button", { name: "Chat with this provider" }).click();

  await expect(
    page.locator(".chat-stat-card").filter({ hasText: "Providers" }),
  ).toContainText("1");
  await expect(
    page.locator(".chat-stat-card").filter({ hasText: "Sessions" }),
  ).toContainText("0");
  await expect(
    page.locator(".chat-stat-card").filter({ hasText: "Models" }),
  ).toContainText("2");

  const chatForm = page.locator(".chat-form");
  await getScopedSelect(chatForm, 0).selectOption({ label: seed.name });
  await getScopedSelect(chatForm, 1).selectOption({
    label: `${seed.name} Planner (${seed.slug}-planner)`,
  });
  await page
    .getByRole("button", { name: "Start session", exact: true })
    .click();

  await expect(
    page.locator(".chat-stat-card").filter({ hasText: "Sessions" }),
  ).toContainText("1");
});
