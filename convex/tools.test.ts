import { expect, test } from "bun:test";
import { getDefaultToolCatalog } from "./tools";

test("default tool catalog includes the Bun filesystem tools", () => {
    const catalog = getDefaultToolCatalog();
    const keys = catalog.map((tool) => tool.key);

    expect(keys).toEqual([
        "read",
        "grep",
        "glob",
        "write",
        "edit",
        "bash",
        "powershell",
    ]);
    expect(catalog.find((tool) => tool.key === "read")?.implementation).toEqual({
        runtime: "bun",
        packageName: "@local/tooling/default-tools",
        exportName: "readTool",
    });
    expect(catalog.find((tool) => tool.key === "grep")?.schema.required).toEqual([
        "pattern",
    ]);
});
