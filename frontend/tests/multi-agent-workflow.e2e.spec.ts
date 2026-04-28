import { expect, test, type Locator, type Page } from "@playwright/test";
import { ConvexHttpClient } from "convex/browser";
import { randomUUID } from "node:crypto";
import { api } from "../../convex/_generated/api";

type ProviderSeed = {
  name: string;
  slug: string;
  baseUrl: string;
  apiKey: string;
};

const convexUrl = process.env.VITE_CONVEX_URL ?? "http://127.0.0.1:3210";
const convex = new ConvexHttpClient(convexUrl);
const E2E_PROVIDER_PREFIX = "e2e-provider-";
const E2E_TOOLING_PREFIX = "e2e-tooling-";
const E2E_TASK_PREFIX = "E2E TASK:";

function makeProviderSeed(): ProviderSeed {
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

async function createProvider(page: Page, seed = makeProviderSeed()) {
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

async function syncProviderModels(card: Locator, seed: ProviderSeed) {
  await card.getByRole("button", { name: "Sync models" }).click();
  await expect(card.locator(".model-chip")).toHaveCount(2);
  await expect(card.getByText(/Discovered 2 models/)).toBeVisible();
  await expect(card.locator(".model-chip").filter({ hasText: `${seed.slug}-planner` })).toHaveCount(1);
  await expect(card.locator(".model-chip").filter({ hasText: `${seed.slug}-executor` })).toHaveCount(1);
}

async function goToSection(page: Page, name: "Providers" | "Chat" | "Workflows" | "Tooling") {
  const navbar = page.locator("header.portal-navbar");
  await navbar.getByRole("button", { name, exact: true }).click();
}

test.beforeEach(async () => {
  await cleanupE2EState();
});

test.afterEach(async ({ page }) => {
  try {
    await page.goto("about:blank");
  } catch {
    // Cleanup should still run even if the page is already on a browser error page.
  }
  await cleanupE2EState();
});

test("provider flow syncs fake models and exposes the workspace shell", async ({ page }) => {
  const { seed, card } = await createProvider(page);

  await expect(page.locator("header.portal-navbar")).toBeVisible();
  await expect(page.getByRole("button", { name: "Providers", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Chat", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Workflows", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Tooling", exact: true })).toBeVisible();
  await expect(card.getByRole("button", { name: "Start" })).toBeVisible();
  await expect(card.getByRole("button", { name: "Stop" })).toBeVisible();
  await expect(card.getByRole("button", { name: "Chat with this provider" })).toBeVisible();

  await card.getByRole("button", { name: "Start" }).click();
  await expect(card.locator(".status-pill")).toContainText("running");
  await syncProviderModels(card, seed);
  await expect(card.locator(".agent-slug")).toContainText(seed.slug);

  await card.getByRole("button", { name: "Stop" }).click();
  await expect(card.locator(".status-pill")).toContainText("stopped");
});

test("codex preset pre-fills the provider form", async ({ page }) => {
  await openApp(page);

  await page.getByRole("button", { name: "Codex" }).click();

  await expect(page.getByLabel("Provider name")).toHaveValue("Codex");
  await expect(page.getByLabel("Slug")).toHaveValue("codex");
  await expect(page.getByLabel("Base URL")).toHaveValue("https://api.openai.com/v1");
  await expect(
    page.getByText(/Loaded the Codex preset\./),
  ).toBeVisible();
  await expect(page.getByLabel("Access token override")).toHaveValue("");
  await page.getByRole("button", { name: "Save provider" }).click();
  await expect(page.getByText("Provider saved.")).toBeVisible();
});

test("chat creates a session and returns a deterministic fake assistant reply", async ({ page }) => {
  const { seed, card } = await createProvider(page);
  await syncProviderModels(card, seed);

  await card.getByRole("button", { name: "Chat with this provider" }).click();

  const chatForm = page.locator(".chat-form");
  await expect(chatForm).toBeVisible();
  const chatProviderSelect = getScopedSelect(chatForm, 0);
  const chatModelSelect = getScopedSelect(chatForm, 1);
  await expect(chatProviderSelect).toBeEnabled();
  await chatProviderSelect.selectOption({ label: seed.name });
  await expect(chatModelSelect).toBeEnabled();
  await expect(chatModelSelect).toContainText(`${seed.name} Planner`);
  await chatModelSelect.selectOption({
    label: `${seed.name} Planner (${seed.slug}-planner)`,
  });
  await chatForm.getByLabel("Session title").fill("E2E Support Session");
  await page.getByRole("button", { name: "Start session", exact: true }).click();

  await expect(page.locator(".chat-thread-heading h2")).toHaveText("E2E Support Session");
  await expect(page.locator(".chat-session-item-active")).toContainText(
    "E2E Support Session",
  );

  await page.getByLabel("Send a prompt").fill("Please summarize the ticket status.");
  await page.getByRole("button", { name: "Send prompt", exact: true }).click();

  await expect(
    page.locator(".message-content").filter({
      hasText: `Mock response from ${seed.name} using ${seed.slug}-planner.`,
    }),
  ).toBeVisible();
  await expect(
    page.getByText("This reply is deterministic so E2E tests can assert against it."),
  ).toBeVisible();
});

test("workflow studio plans and executes with fake LLM responses", async ({ page }) => {
  const { seed, card } = await createProvider(page);
  await syncProviderModels(card, seed);

  await goToSection(page, "Workflows");

  const task = makeTask();
  await page.getByLabel("Task").fill(task);

  const plannerCard = getWorkflowSubcard(page, "Choose the planner");
  const plannerProviderSelect = getScopedSelect(plannerCard, 0);
  const plannerModelSelect = getScopedSelect(plannerCard, 1);
  await expect(plannerProviderSelect).toBeEnabled();
  await plannerProviderSelect.selectOption({ label: seed.name });
  await expect(plannerModelSelect).toBeEnabled();
  await expect(plannerModelSelect).toContainText(
    `${seed.name} Planner`,
  );
  await plannerModelSelect.selectOption({ label: `${seed.name} Planner` });

  const executorCard = getWorkflowSubcard(page, "Choose the executor");
  const executorProviderSelect = getScopedSelect(executorCard, 0);
  const executorModelSelect = getScopedSelect(executorCard, 1);
  await expect(executorProviderSelect).toBeEnabled();
  await executorProviderSelect.selectOption({ label: seed.name });
  await expect(executorModelSelect).toBeEnabled();
  await expect(executorModelSelect).toContainText(
    `${seed.name} Executor`,
  );
  await executorModelSelect.selectOption({ label: `${seed.name} Executor` });

  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(page.getByText("Workflow draft saved.")).toBeVisible();

  await page.getByRole("button", { name: "Start planning", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Planning output" })).toBeVisible();
  await expect(page.locator(".workflow-stage").nth(0).locator(".workflow-output")).toContainText(
    `Provider: ${seed.name}`,
  );
  await expect(page.locator(".workflow-run")).toHaveCount(1);

  await page.getByRole("button", { name: "Run execution", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Execution output" })).toBeVisible();
  await expect(
    page.locator(".workflow-stage").nth(1).locator(".workflow-output"),
  ).toContainText("Execution completed in mock mode for deterministic testing.");
  await expect(page.locator(".workflow-run")).toHaveCount(2);
});

test("tooling seeds default Bun tools and manages workflow workspace folders", async ({ page }) => {
  await openApp(page);
  await goToSection(page, "Tooling");

  await expect(page.getByRole("button", { name: /Read File/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /Grep/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /Glob/ })).toBeVisible();

  const workflowName = `E2E Tooling ${randomUUID().slice(0, 6)}`;
  const workflowKey = makeToolingKey();
  await page.getByLabel("Workflow name").fill(workflowName);
  await page.getByPlaceholder("customer-support").fill(workflowKey);
  await page
    .getByPlaceholder("When this workflow should be used")
    .fill("Tooling workflow for E2E workspace coverage");
  await page.getByRole("button", { name: "Create workflow", exact: true }).click();

  await expect(
    page.getByText(/Workflow saved with \d+ default tool assignments\./),
  ).toBeVisible();
  await expect(page.getByLabel("Workflow name")).toHaveValue(workflowName);
  await expect(page.getByRole("button", { name: "Update workflow", exact: true })).toBeVisible();
  await expect(page.getByText("Attach folders through a workspace menu")).toBeVisible();
  await expect(page.locator(".assignment-sections section").nth(0)).toContainText("Read File");
  await expect(page.locator(".assignment-sections section").nth(1)).toContainText("Read File");

  await page.getByLabel("Workspace name").fill("Primary repo");
  await page
    .getByPlaceholder("What this workspace gives the agent access to")
    .fill("Repository root for Bun-based file tools");
  await page.getByRole("button", { name: "Create workspace", exact: true }).click();

  await expect(page.getByText("Workspace saved.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Create workspace", exact: true })).toBeVisible();

  await page.getByLabel("Folder path").fill("C:\\Users\\James\\multi-agent-workflow");
  await page.getByRole("button", { name: "Add folder", exact: true }).click();

  await expect(page.getByText("Folder access saved.")).toBeVisible();
  await expect(page.locator(".folder-card").first()).toContainText(
    "C:\\Users\\James\\multi-agent-workflow",
  );

  await page.locator(".folder-card").first().getByRole("button", { name: "Remove" }).click();
  await expect(page.getByText("Folder removed.")).toBeVisible();
  await expect(page.locator(".folder-card")).toHaveCount(0);

  const assignmentForm = page.locator(".assignment-form");
  await assignmentForm.locator("select").nth(0).selectOption({ label: "Read File" });
  await assignmentForm.locator("select").nth(1).selectOption("planner");
  await page.getByRole("button", { name: "Save assignment", exact: true }).click();

  await expect(
    page.getByRole("heading", { name: "Tools available to the planner" }),
  ).toBeVisible();
  await expect(page.locator(".assignment-sections section").nth(0)).toContainText("Read File");

  await assignmentForm.locator("select").nth(0).selectOption({ label: "Grep" });
  await assignmentForm.locator("select").nth(1).selectOption("executor");
  await page.getByRole("button", { name: "Save assignment", exact: true }).click();

  await expect(page.locator(".assignment-sections section").nth(1)).toContainText("Grep");
});
