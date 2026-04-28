import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { buildSessionPatchForPatchedMessage } from "./chat";
import { resolveProviderSlugConflict } from "./provider";
import { hasConfiguredProviderCredentials } from "./providerCredentials";
import { resolvePlanningResponseWithToolCalls } from "./workflows";

test("planning responses execute function tools before returning output", async () => {
  const requests: Array<Record<string, unknown>> = [];
  let createCount = 0;

  const result = await resolvePlanningResponseWithToolCalls({
    initialRequest: {
      model: "planner-model",
      input: "Inspect the repo before planning.",
    },
    createResponse: async (request) => {
      requests.push(request);
      createCount += 1;

      if (createCount === 1) {
        return {
          id: "resp_1",
          output_text: "",
          output: [
            {
              type: "function_call",
              call_id: "call_1",
              name: "glob",
              arguments: JSON.stringify({ pattern: "**/*.ts" }),
            },
          ],
        };
      }

      return {
        id: "resp_2",
        output_text: "Plan complete after inspecting the workspace.",
        output: [],
      };
    },
    executeToolCalls: async (calls) =>
      calls.map((call) => ({
        callId: call.callId,
        name: call.name,
        output: JSON.stringify({ ok: true, arguments: call.arguments }),
      })),
  });

  expect(result.outputText).toBe(
    "Plan complete after inspecting the workspace.",
  );
  expect(result.toolCallsExecuted).toBe(1);
  expect(requests).toHaveLength(2);
  expect(requests[1]).toMatchObject({
    previous_response_id: "resp_1",
    input: [
      {
        type: "function_call_output",
        call_id: "call_1",
        output: JSON.stringify({
          ok: true,
          arguments: JSON.stringify({ pattern: "**/*.ts" }),
        }),
      },
    ],
  });
});

test("provider creation rejects duplicate slugs when no provider id is supplied", () => {
  expect(
    resolveProviderSlugConflict({
      requestedProviderId: undefined,
      existingProviderId: "provider_123",
    }),
  ).toBe("Another provider already uses this slug");

  expect(
    resolveProviderSlugConflict({
      requestedProviderId: "provider_123",
      existingProviderId: "provider_123",
    }),
  ).toBeNull();
});

test("assistant message patches refresh the parent session preview", () => {
  const patch = buildSessionPatchForPatchedMessage(
    {
      sessionId: "session_1",
      role: "assistant",
      content: "",
      thinking: null,
      modelKey: "planner-model",
      error: null,
      createdAt: 1700000000000,
    },
    {
      content: "Here is the completed assistant reply.",
      thinking: "- streamed output finalized",
      error: null,
    },
  );

  expect(patch).toMatchObject({
    lastMessageAt: 1700000000000,
    lastMessagePreview: "Here is the completed assistant reply.",
    lastError: null,
  });
});

test("codex providers only look configured when an override token exists", () => {
  expect(
    hasConfiguredProviderCredentials({
      slug: "codex",
      apiKey: "",
    }),
  ).toBe(false);

  expect(
    hasConfiguredProviderCredentials({
      slug: "codex",
      apiKey: "rt_example",
    }),
  ).toBe(true);

  expect(
    hasConfiguredProviderCredentials({
      slug: "openai",
      apiKey: "sk-example",
    }),
  ).toBe(true);
});

test("root bun test script points at the convex test directory", () => {
  const packageJson = JSON.parse(
    readFileSync(new URL("../package.json", import.meta.url), "utf-8"),
  ) as {
    scripts?: Record<string, string>;
  };

  expect(packageJson.scripts?.test).toBe("bun test ./convex");
});
