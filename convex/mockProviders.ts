type MockProviderLike = {
  name: string;
  slug: string;
  baseUrl: string;
  apiKey: string;
};

function normalizeSlug(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function isMockProvider(provider: MockProviderLike) {
  return (
    provider.baseUrl.includes("example.com") ||
    provider.slug.startsWith("e2e-provider-") ||
    provider.apiKey.startsWith("sk-test-")
  );
}

export function getMockModels(provider: MockProviderLike) {
  const providerSlug = normalizeSlug(provider.slug || provider.name || "provider");

  return [
    {
      name: `${provider.name} Planner`,
      modelKey: `${providerSlug}-planner`,
    },
    {
      name: `${provider.name} Executor`,
      modelKey: `${providerSlug}-executor`,
    },
  ];
}

export function buildMockChatResponse(args: {
  providerName: string;
  modelKey: string;
  prompt: string;
}) {
  return [
    `Mock response from ${args.providerName} using ${args.modelKey}.`,
    "",
    `You said: ${args.prompt.trim()}`,
    "",
    "This reply is deterministic so E2E tests can assert against it.",
  ].join("\n");
}

export function buildMockPlanningResponse(args: {
  providerName: string;
  modelKey: string;
  task: string;
}) {
  return [
    `# Planning Output`,
    "",
    `Provider: ${args.providerName}`,
    `Model: ${args.modelKey}`,
    "",
    `## Objective`,
    args.task.trim(),
    "",
    `## Plan`,
    "1. Inspect the current state.",
    "2. Make the smallest coherent changes.",
    "3. Verify the result and summarize it.",
    "",
    `## Execution handoff`,
    "Carry out the plan and report the concrete outcome.",
  ].join("\n");
}

export function buildMockExecutionResponse(args: {
  providerName: string;
  modelKey: string;
  task: string;
  planningOutput: string;
}) {
  return [
    `# Execution Output`,
    "",
    `Provider: ${args.providerName}`,
    `Model: ${args.modelKey}`,
    "",
    `## Task`,
    args.task.trim(),
    "",
    `## Based on plan`,
    args.planningOutput.trim().slice(0, 240),
    "",
    "Execution completed in mock mode for deterministic testing.",
  ].join("\n");
}
