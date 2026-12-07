import { defineConfig } from "tsup";
import packageJson from "./package.json" with { type: "json" };

// Why: one bundled file keeps `npx` fast and lets the Docker image copy a single file.
export default defineConfig({
  entry: { main: "src/main.ts" },
  format: ["esm"],
  platform: "node",
  target: "node22",
  clean: true,
  splitting: false,
  sourcemap: false,
  // Why: DuckDB is native, so its package and bindings stay external and are installed with the package.
  // Why: patchright is the optional browser of StatusInvest (ADR 0048); it is loaded at run time, only when INVESTMENT_MCP_BROWSER is on.
  noExternal: [/^(?!@duckdb\/|patchright$)/],
  external: ["@duckdb/node-api", "patchright"],
  banner: { js: "#!/usr/bin/env node" },
  define: { __PACKAGE_VERSION__: JSON.stringify(packageJson.version) },
});
