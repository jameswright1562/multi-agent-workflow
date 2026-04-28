import OpenAI from "openai";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import type { ActionCtx } from "./_generated/server";
import { action, mutation, query } from "./_generated/server";
import type { ModelInput } from "./schema";
import { getMockModels, isMockProvider } from "./mockProviders";

type ToolCategory = "filesystem" | "shell";

type ToolSchemaSpec = {
    type: "object";
    properties: Record<
        string,
        {
            type: "string" | "number" | "boolean";
            description: string;
            default?: string | number | boolean;
        }
    >;
    required: string[];
};

export type DefaultToolDescriptor = {
    key: string;
    name: string;
    description: string;
    category: ToolCategory;
    implementation: {
        runtime: "bun";
        packageName: string;
        exportName: string;
    };
    schema: ToolSchemaSpec;
};

const DEFAULT_TOOL_CATALOG: DefaultToolDescriptor[] = [
    {
        key: "read",
        name: "Read File",
        description:
            "Read a file or list directory contents. Returns line-numbered file content with optional offset/limit.",
        category: "filesystem",
        implementation: {
            runtime: "bun",
            packageName: "@local/tooling/default-tools",
            exportName: "readTool",
        },
        schema: {
            type: "object",
            properties: {
                filePath: {
                    type: "string",
                    description: "The absolute path to the file or directory to read",
                },
                offset: {
                    type: "number",
                    description: "Line number to start reading from (1-indexed)",
                    default: 1,
                },
                limit: {
                    type: "number",
                    description: "Maximum number of lines to read",
                    default: 2000,
                },
            },
            required: ["filePath"],
        },
    },
    {
        key: "grep",
        name: "Grep",
        description:
            "Search for text in files. Returns matching lines with file paths and line numbers.",
        category: "filesystem",
        implementation: {
            runtime: "bun",
            packageName: "@local/tooling/default-tools",
            exportName: "grepTool",
        },
        schema: {
            type: "object",
            properties: {
                pattern: {
                    type: "string",
                    description: "The regex pattern to search for",
                },
                path: {
                    type: "string",
                    description: "The directory to search in (defaults to current directory)",
                },
                include: {
                    type: "string",
                    description: "File pattern to include (for example, '*.ts' or '*.js')",
                },
            },
            required: ["pattern"],
        },
    },
    {
        key: "glob",
        name: "Glob",
        description:
            "Find files matching a glob pattern. Returns paths sorted by modification time.",
        category: "filesystem",
        implementation: {
            runtime: "bun",
            packageName: "@local/tooling/default-tools",
            exportName: "globTool",
        },
        schema: {
            type: "object",
            properties: {
                pattern: {
                    type: "string",
                    description: "The glob pattern to match",
                },
                path: {
                    type: "string",
                    description: "The directory to search in (defaults to current directory)",
                },
            },
            required: ["pattern"],
        },
    },
    {
        key: "write",
        name: "Write File",
        description:
            "Write content to a file. Creates parent directories if they do not exist.",
        category: "filesystem",
        implementation: {
            runtime: "bun",
            packageName: "@local/tooling/default-tools",
            exportName: "writeTool",
        },
        schema: {
            type: "object",
            properties: {
                filePath: {
                    type: "string",
                    description: "The absolute path to the file to write",
                },
                content: {
                    type: "string",
                    description: "The content to write to the file",
                },
            },
            required: ["filePath", "content"],
        },
    },
    {
        key: "edit",
        name: "Edit File",
        description:
            "Replace exact text in a file. Use replaceAll for all occurrences.",
        category: "filesystem",
        implementation: {
            runtime: "bun",
            packageName: "@local/tooling/default-tools",
            exportName: "editTool",
        },
        schema: {
            type: "object",
            properties: {
                filePath: {
                    type: "string",
                    description: "The absolute path to the file to edit",
                },
                oldString: {
                    type: "string",
                    description: "The exact text to find and replace",
                },
                newString: {
                    type: "string",
                    description: "The replacement text",
                },
                replaceAll: {
                    type: "boolean",
                    description: "Replace all occurrences",
                    default: false,
                },
            },
            required: ["filePath", "oldString", "newString"],
        },
    },
    {
        key: "bash",
        name: "Bash",
        description:
            "Execute a shell command. Returns stdout, stderr, and exit code.",
        category: "shell",
        implementation: {
            runtime: "bun",
            packageName: "@local/tooling/default-tools",
            exportName: "bashTool",
        },
        schema: {
            type: "object",
            properties: {
                command: {
                    type: "string",
                    description: "The shell command to execute",
                },
                workdir: {
                    type: "string",
                    description: "The working directory for the command",
                },
                timeout: {
                    type: "number",
                    description: "Timeout in milliseconds",
                    default: 120000,
                },
            },
            required: ["command"],
        },
    },
    {
        key: "powershell",
        name: "PowerShell",
        description:
            "Execute a powershell command. Returns stdout, stderr, and exit code.",
        category: "shell",
        implementation: {
            runtime: "bun",
            packageName: "@local/tooling/default-tools",
            exportName: "powershellTool",
        },
        schema: {
            type: "object",
            properties: {
                command: {
                    type: "string",
                    description: "The powershell command to execute",
                },
                workdir: {
                    type: "string",
                    description: "The working directory for the command",
                },
                timeout: {
                    type: "number",
                    description: "Timeout in milliseconds",
                    default: 120000,
                },
            },
            required: ["command"],
        },
    },
];

function cloneDefaultToolCatalog(): DefaultToolDescriptor[] {
    return DEFAULT_TOOL_CATALOG.map((tool) => ({
        ...tool,
        implementation: { ...tool.implementation },
        schema: {
            type: tool.schema.type,
            properties: { ...tool.schema.properties },
            required: [...tool.schema.required],
        },
    }));
}

function serializeToolSpec(tool: DefaultToolDescriptor): string {
    return JSON.stringify(tool);
}

function normalizeDiscoveredModels(modelIds: string[]): ModelInput[] {
    const seen = new Set<string>();
    const normalizedModels: ModelInput[] = [];

    for (const rawModelId of modelIds) {
        const modelKey = rawModelId.trim();
        if (!modelKey || seen.has(modelKey)) {
            continue;
        }

        seen.add(modelKey);
        normalizedModels.push({
            name: modelKey,
            modelKey,
        });
    }

    return normalizedModels.sort((left, right) =>
        left.modelKey.localeCompare(right.modelKey),
    );
}

export function getDefaultToolCatalog(): DefaultToolDescriptor[] {
    return cloneDefaultToolCatalog();
}

/**
 * DISABLED on Windows due to ESM loader error with @convex-dev/agent.
 * Use `syncProviderModelsWorkaround` action instead.
 *
 * The error: "Only URLs with a scheme in: file, data, and node are supported
 * by the default ESM loader. On Windows, absolute paths must be valid file://
 * URLs. Received protocol 'c:'"
 *
 * This is a bug in @convex-dev/agent's dynamic import handling on Windows.
 */
export function syncProviderModelsTool(
    _ctx: ActionCtx,
    _providerId: Id<"providers">,
) {
    throw new Error(
        "syncProviderModelsTool is disabled on Windows due to ESM loader issues. " +
        "Use api.tools.syncProviderModelsWorkaround instead."
    );
}

export const listDefaultToolDescriptors = query({
    args: {},
    handler: async (): Promise<DefaultToolDescriptor[]> => {
        return getDefaultToolCatalog();
    },
});

export const seedDefaultTools = mutation({
    args: {},
    handler: async (
        ctx,
    ): Promise<{
        inserted: number;
        existing: number;
        keys: string[];
    }> => {
        const now = Date.now();
        let inserted = 0;
        let existing = 0;

        for (const tool of DEFAULT_TOOL_CATALOG) {
            const current = await ctx.db
                .query("tools")
                .withIndex("by_key", (q) => q.eq("key", tool.key))
                .unique();

            if (current) {
                existing += 1;
                continue;
            }

            await ctx.db.insert("tools", {
                key: tool.key,
                name: tool.name,
                description: tool.description,
                category: tool.category,
                spec: serializeToolSpec(tool),
                enabled: true,
                createdAt: now,
                updatedAt: now,
            });
            inserted += 1;
        }

        return {
            inserted,
            existing,
            keys: DEFAULT_TOOL_CATALOG.map((tool) => tool.key),
        };
    },
});

/**
 * Workaround for Windows ESM loader error with @convex-dev/agent.
 * This is a regular action that does the same thing as syncProviderModelsTool
 * but avoids the dynamic import issue on Windows.
 */
export const syncProviderModelsWorkaround = action({
    args: {
        providerId: v.id("providers"),
    },
    handler: async (ctx, { providerId }): Promise<{
        providerId: Id<"providers">;
        modelCount: number;
        sampleModelKeys: string[];
    }> => {
        const provider = await ctx.runQuery(internal.provider.getProvider, {
            providerId,
        });

        const models = isMockProvider(provider)
            ? getMockModels(provider)
            : normalizeDiscoveredModels(
                await (async () => {
                    const auth = await ctx.runAction(
                        internal.providerAuth.resolveProviderAccessToken,
                        { providerId },
                    );
                    const client = new OpenAI({
                        apiKey: auth.token,
                        baseURL: provider.baseUrl,
                    });

                    const modelIds: string[] = [];
                    const response = await client.models.list();
                    for await (const model of response) {
                        modelIds.push(model.id);
                    }

                    return modelIds;
                })(),
            );
        const result = await ctx.runMutation(
            internal.models.replaceForProvider,
            {
                providerId,
                models,
            },
        );

        return {
            providerId,
            modelCount: result.modelCount,
            sampleModelKeys: result.sampleModelKeys,
        };
    },
});
