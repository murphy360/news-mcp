/**
 * Reads the real sources (Twinsburg's, or NEWS_SOURCES_FILE's) and prints each tool's answer. Run by hand or by the
 * live-check workflow; CI's tests never call a real site. Exits 1 when a source fails.
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { loadConfig } from "../src/config.js";
import { Fetcher } from "../src/fetcher.js";
import { createServer } from "../src/server.js";
import { loadSources } from "../src/sources.js";
import { NewsStore } from "../src/store.js";

const config = loadConfig();
const fetcher = new Fetcher({ userAgent: config.userAgent });
const store = new NewsStore(
  loadSources(config.sourcesFile),
  fetcher,
  null,
  config.refreshMs,
);
const server = createServer({ config, fetcher, store });
const [a, b] = InMemoryTransport.createLinkedPair();
const client = new Client({ name: "live-check", version: "0" });
await Promise.all([server.connect(a), client.connect(b)]);

for (const [name, args] of [
  ["news_sources", {}],
  ["news_latest", { limit: 20 }],
] as const) {
  const r = (await client.callTool({ name, arguments: args })) as {
    content: { text: string }[];
  };
  console.log(`\n== ${name}\n${r.content.map((c) => c.text).join("\n")}`);
}
process.exit(store.status().some((s) => s.lastError) ? 1 : 0);
