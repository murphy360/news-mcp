import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Services } from "./context.js";
import { registerTools } from "./tools.js";

export const VERSION = "0.1.0";

/** Each source and whether its last read worked, for /healthz. */
export function describeSources(s: Services) {
  return Object.fromEntries(
    s.store
      .status()
      .map((x) => [
        x.id,
        x.lastError ? "failing" : x.lastOk ? "ok" : "not read yet",
      ]),
  );
}

export function createServer(services: Services): McpServer {
  const server = new McpServer(
    { name: "news-mcp", version: VERSION },
    {
      instructions:
        "Local news from the RSS and Atom feeds and web pages this server is set up to read (Twinsburg, Ohio by default): " +
        "city news, alerts, calendar events, meeting agendas and school posts. news_latest gives the newest items, news_search finds items by words, " +
        "news_sources lists what is read and whether each source works. Each item has a link: give it with what you say. " +
        "Feeds keep only recent items, so this is not an archive.",
    },
  );
  registerTools({ server, ...services });
  return server;
}
