#!/usr/bin/env node
import { join } from "node:path";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { loadConfig, loadHttpConfig } from "./config.js";
import type { Services } from "./context.js";
import { Fetcher } from "./fetcher.js";
import { createHttpApp } from "./http.js";
import { createServer } from "./server.js";
import { loadSources } from "./sources.js";
import { NewsStore } from "./store.js";

async function main() {
  const config = loadConfig();
  const sources = loadSources(config.sourcesFile);
  const fetcher = new Fetcher({ userAgent: config.userAgent });
  const store = new NewsStore(
    sources,
    fetcher,
    join(config.dataDir, "seen.json"),
    config.refreshMs,
  );
  const services: Services = { config, fetcher, store };
  const mode = (process.env.MCP_TRANSPORT ?? "stdio").toLowerCase();
  const what = `${sources.length} sources${config.sourcesFile ? ` from ${config.sourcesFile}` : " (Twinsburg)"}`;

  // Read every source now and then on the interval, so an item's first-seen time is close to when it appeared.
  const poll = () =>
    void store.refresh().catch((err) => console.error("refresh failed:", err));
  poll();
  setInterval(poll, config.refreshMs).unref();

  if (mode === "http") {
    const http = loadHttpConfig();
    const { app, mcpUrl } = createHttpApp(services, http);
    app.listen(http.port, () => {
      console.error(
        `news-mcp listening on :${http.port}, public MCP URL ${mcpUrl}, ${what}`,
      );
    });
    return;
  }

  const server = createServer(services);
  await server.connect(new StdioServerTransport());
  console.error(`news-mcp running on stdio, ${what}`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
