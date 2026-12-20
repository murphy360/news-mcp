import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { Services } from "../src/context.js";
import { Fetcher } from "../src/fetcher.js";
import { createServer } from "../src/server.js";
import type { Source } from "../src/sources.js";
import { NewsStore } from "../src/store.js";
import { fakeInternet, SOURCES } from "./fake.js";

export interface Options {
  sources?: Source[];
  seenPath?: string | null;
  now?: () => Date;
  /** 0 reads the sources again on every call. */
  refreshMs?: number;
}

export function services(opts: Options = {}) {
  const net = fakeInternet();
  const refreshMs = opts.refreshMs ?? 0;
  const fetcher = new Fetcher({
    fetchFn: net.fetchFn,
    userAgent: "news-mcp-test",
    retryWaitMs: 0,
  });
  const store = new NewsStore(
    opts.sources ?? SOURCES,
    fetcher,
    opts.seenPath ?? null,
    refreshMs,
    opts.now,
  );
  const s: Services = {
    config: { dataDir: "/nonexistent", refreshMs, userAgent: "news-mcp-test" },
    fetcher,
    store,
  };
  return { services: s, net, store };
}

export async function connect(opts: Options = {}) {
  const { services: s, net, store } = services(opts);
  const server = createServer(s);
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "0" });
  await Promise.all([server.connect(a), client.connect(b)]);
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const r = (await client.callTool({ name, arguments: args })) as {
      content: { text: string }[];
      structuredContent?: Record<string, unknown>;
      isError?: boolean;
    };
    return {
      text: r.content.map((c) => c.text).join("\n"),
      data: r.structuredContent ?? {},
      isError: r.isError === true,
    };
  };
  const tools = async () =>
    (await client.listTools()).tools.map((t) => t.name).sort();
  return { call, tools, net, store };
}
