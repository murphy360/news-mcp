import { z } from "zod";
import { answer, type ToolContext } from "./context.js";
import type { Item, SourceState } from "./store.js";

const reads = { readOnlyHint: true, openWorldHint: true } as const;

const dated = (i: Item) =>
  i.published
    ? i.published.slice(0, 10)
    : i.baseline
      ? "undated"
      : `first seen ${i.firstSeen.slice(0, 10)}`;

export function formatItem(i: Item): string {
  const lines = [`- ${i.title} (${i.sourceName}, ${dated(i)})`];
  if (i.event) {
    const e = [i.event.dates, i.event.times, i.event.location]
      .filter(Boolean)
      .join(", ");
    if (e) lines.push(`  When and where: ${e}`);
  }
  if (i.summary && !i.event) lines.push(`  ${i.summary}`);
  if (i.link) lines.push(`  ${i.link}`);
  return lines.join("\n");
}

export function formatSource(s: SourceState): string {
  const health = s.lastError
    ? `FAILING: ${s.lastError}${s.lastOk ? ` (last read ${s.lastOk})` : " (never read)"}`
    : s.lastOk
      ? `ok, ${s.items} item${s.items === 1 ? "" : "s"}, read ${s.lastOk}`
      : "not read yet";
  return `- ${s.id}: ${s.name} [${s.kind}, ${s.topic}] ${health}\n  ${s.url}`;
}

/** The sources an argument names, or all of them; an unknown name is an error that lists the known ones. */
function pickSources(known: string[], wanted?: string[]): string[] | undefined {
  if (!wanted?.length) return undefined;
  const bad = wanted.filter((w) => !known.includes(w));
  if (bad.length)
    throw new Error(
      `No source ${bad.join(", ")}. The sources are: ${known.join(", ")}.`,
    );
  return wanted;
}

const filters = {
  source: z
    .array(z.string())
    .optional()
    .describe("Source ids (see news_sources). Leave out for every source."),
  topic: z
    .string()
    .optional()
    .describe(
      "Only sources of this topic, such as news, alerts, events, meetings or schools.",
    ),
  limit: z.number().int().min(1).max(100).default(10),
};

export function registerTools(ctx: ToolContext) {
  const { server, store } = ctx;
  const ids = store.sources.map((s) => s.id);
  const topics = [...new Set(store.sources.map((s) => s.topic))].sort();

  server.registerTool(
    "news_sources",
    {
      title: "News sources",
      description:
        "The feeds and pages this server reads, each with its topic and whether its last read worked. Use it to see what is covered, or why a source is quiet.",
      inputSchema: {},
      annotations: reads,
    },
    () =>
      answer(async () => {
        await store.refresh();
        const status = store.status();
        return {
          text: [
            `${status.length} sources. Topics: ${topics.join(", ")}.`,
            ...status.map(formatSource),
          ].join("\n"),
          data: { sources: status },
        };
      }),
  );

  server.registerTool(
    "news_latest",
    {
      title: "Latest local news",
      description:
        "The newest items from the sources, newest first: city news, alerts, calendar events, meeting agendas and school posts, depending on the sources. " +
        "since (an ISO time) gives only what this server first saw after it, for a program that announces new items; " +
        "items already there when a source was first read are old news and never count as new.",
      inputSchema: {
        ...filters,
        since: z.iso
          .datetime({ offset: true })
          .optional()
          .describe(
            "Only items this server first saw after this time, e.g. 2030-01-01T12:00:00Z.",
          ),
      },
      annotations: reads,
    },
    (a) =>
      answer(async () => {
        const chosen = pickSources(ids, a.source);
        await store.refresh(chosen);
        const since = a.since ? new Date(a.since).toISOString() : undefined;
        const items = store
          .all()
          .filter((i) => !chosen || chosen.includes(i.source))
          .filter((i) => !a.topic || i.topic === a.topic)
          .filter((i) => !since || (!i.baseline && i.firstSeen > since))
          .slice(0, a.limit);
        const failing = store
          .status()
          .filter((s) => s.lastError && (!chosen || chosen.includes(s.id)))
          .map((s) => s.id);
        const head = items.length
          ? `${items.length} item${items.length === 1 ? "" : "s"}${since ? ` new since ${since}` : ""}:`
          : since
            ? `Nothing new since ${since}.`
            : "No items.";
        const warn = failing.length
          ? `\nThese sources failed just now: ${failing.join(", ")} (see news_sources).`
          : "";
        return {
          text: [head, ...items.map(formatItem)].join("\n") + warn,
          data: { items, failing, checkedAt: new Date().toISOString() },
        };
      }),
  );

  server.registerTool(
    "news_search",
    {
      title: "Search local news",
      description:
        "Items whose title or summary has every word of the query, newest first, from what the sources hold now. Feeds keep only their recent items.",
      inputSchema: { query: z.string().min(1), ...filters },
      annotations: reads,
    },
    (a) =>
      answer(async () => {
        const chosen = pickSources(ids, a.source);
        await store.refresh(chosen);
        const words = a.query.toLowerCase().split(/\s+/).filter(Boolean);
        const items = store
          .all()
          .filter((i) => !chosen || chosen.includes(i.source))
          .filter((i) => !a.topic || i.topic === a.topic)
          .filter((i) => {
            const hay =
              `${i.title} ${i.summary ?? ""} ${i.event?.location ?? ""}`.toLowerCase();
            return words.every((w) => hay.includes(w));
          })
          .slice(0, a.limit);
        return {
          text: items.length
            ? [
                `${items.length} item${items.length === 1 ? "" : "s"} for "${a.query}":`,
                ...items.map(formatItem),
              ].join("\n")
            : `Nothing in the sources matches "${a.query}".`,
          data: { items },
        };
      }),
  );
}
