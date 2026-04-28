import { query } from "./_generated/server";
import { getDefaultToolCatalog } from "./tools";

export const listAvailableTools = query({
  args: {},
  handler: async () => {
    return getDefaultToolCatalog().map((tool) => ({
      key: tool.key,
      name: tool.name,
      description: tool.description,
      category: tool.category,
      implementation: tool.implementation,
      schema: tool.schema,
    }));
  },
});
