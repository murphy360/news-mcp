/**
 * What the sources hold now, and when this server first saw each item. First-seen times are kept in a file so a
 * restart does not make every item new again.
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { Fetcher } from "./fetcher.js";
import { parseFeed, parseLinks, type RawItem } from "./parse.js";
import type { Source } from "./sources.js";

export interface Item extends RawItem {
  source: string;
  sourceName: string;
  topic: string;
  /** When this server first saw the item (ISO, UTC). */
  firstSeen: string;
  /** Found on the source's very first read: old news, not new. A "since" query leaves these out. */
  baseline: boolean;
}

export interface SourceState {
  id: string;
  name: string;
  kind: Source["kind"];
  topic: string;
  url: string;
  items: number;
  lastChecked: string | null;
  lastOk: string | null;
  lastError: string | null;
}

/** sourceId -> itemKey -> [firstSeen ISO, baseline]. */
type Seen = Record<string, Record<string, [string, boolean]>>;

/** Items kept per source in the seen file. Feeds drop old items; their keys go once past this. */
const KEEP_PER_SOURCE = 2000;

export class NewsStore {
  private readonly items = new Map<string, Item[]>();
  private readonly state = new Map<string, SourceState>();
  private seen: Seen;

  constructor(
    readonly sources: Source[],
    private readonly fetcher: Fetcher,
    private readonly seenPath: string | null,
    private readonly refreshMs: number,
    private readonly now: () => Date = () => new Date(),
  ) {
    this.seen = seenPath ? readSeen(seenPath) : {};
    for (const s of sources) {
      this.state.set(s.id, {
        id: s.id,
        name: s.name,
        kind: s.kind,
        topic: s.topic,
        url: s.url,
        items: 0,
        lastChecked: null,
        lastOk: null,
        lastError: null,
      });
    }
  }

  /** Reads every source whose copy is older than the refresh interval. One failed source never stops the rest. */
  async refresh(ids?: string[]): Promise<void> {
    const want = this.sources.filter((s) => !ids || ids.includes(s.id));
    await Promise.all(want.map((s) => this.read(s)));
    this.save();
  }

  private async read(s: Source): Promise<void> {
    const st = this.state.get(s.id)!;
    const at = this.now().toISOString();
    st.lastChecked = at;
    try {
      const body = await this.fetcher.text(s.url, {
        ttlMs: this.refreshMs,
        headers: {
          Accept:
            s.kind === "feed"
              ? "application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9"
              : "text/html",
        },
      });
      if (body === null) throw new Error(`${s.url} answered 404 (not found).`);
      const raw =
        s.kind === "feed"
          ? parseFeed(body)
          : parseLinks(body, s.url, s.match, s.exclude);
      this.items.set(s.id, this.stamp(s, raw, at));
      st.items = raw.length;
      st.lastOk = at;
      st.lastError = null;
    } catch (err) {
      st.lastError = err instanceof Error ? err.message : String(err);
    }
  }

  private stamp(s: Source, raw: RawItem[], at: string): Item[] {
    const first = this.seen[s.id] === undefined;
    const seen = (this.seen[s.id] ??= {});
    const items = raw.map((r): Item => {
      const known = (seen[r.key] ??= [at, first]);
      return {
        ...r,
        source: s.id,
        sourceName: s.name,
        topic: s.topic,
        firstSeen: known[0],
        baseline: known[1],
      };
    });
    const keys = Object.keys(seen);
    if (keys.length > KEEP_PER_SOURCE) {
      const current = new Set(raw.map((r) => r.key));
      const old = keys
        .filter((k) => !current.has(k))
        .sort((a, b) => seen[a][0].localeCompare(seen[b][0]));
      for (const k of old.slice(0, keys.length - KEEP_PER_SOURCE))
        delete seen[k];
    }
    return items;
  }

  private save() {
    if (!this.seenPath) return;
    mkdirSync(dirname(this.seenPath), { recursive: true });
    const tmp = `${this.seenPath}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.seen));
    renameSync(tmp, this.seenPath);
  }

  /**
   * Every item the sources hold now, newest first: by its own date, else by when this server first saw it. An
   * undated item from a source's first read has no known age, so it goes last, in the page's own order.
   */
  all(): Item[] {
    return [...this.items.values()]
      .flat()
      .sort((a, b) => when(b).localeCompare(when(a)));
  }

  status(): SourceState[] {
    return [...this.state.values()].map((s) => ({ ...s }));
  }
}

const when = (i: Item) => i.published ?? (i.baseline ? "" : i.firstSeen);

function readSeen(path: string): Seen {
  try {
    const raw = JSON.parse(readFileSync(path, "utf8")) as unknown;
    return raw && typeof raw === "object" ? (raw as Seen) : {};
  } catch {
    return {};
  }
}
