/** Which feeds and pages the server reads. Twinsburg, Ohio by default; a JSON file replaces the list. */
import { readFileSync } from "node:fs";
import { z } from "zod";

const id = z
  .string()
  .regex(/^[a-z0-9][a-z0-9_-]{0,63}$/, "lowercase letters, digits, _ and -");

const feed = z.object({
  id,
  name: z.string().min(1),
  kind: z.literal("feed"),
  url: z.url(),
  /** A topic word for filtering, such as news, events, alerts or meetings. */
  topic: z.string().min(1).default("news"),
});

const page = z.object({
  id,
  name: z.string().min(1),
  kind: z.literal("page"),
  url: z.url(),
  topic: z.string().min(1).default("news"),
  /** A regular expression the link's address must match. Links that do not match are left out. */
  match: z.string().min(1),
  /** Optional. Links whose address matches this are left out even when `match` takes them. */
  exclude: z.string().min(1).optional(),
});

export const sourceSchema = z.discriminatedUnion("kind", [feed, page]);
export type Source = z.infer<typeof sourceSchema>;
export const sourcesSchema = z.array(sourceSchema).min(1);

const CITY = "https://www.mytwinsburg.com/RSSFeed.aspx";
const SCHOOLS = "https://www.twinsburg.k12.oh.us";

/** The default: the City of Twinsburg's feeds and Twinsburg City Schools' pages, as of December 2026. */
export const TWINSBURG: Source[] = [
  {
    id: "twinsburg_news",
    name: "City of Twinsburg news",
    kind: "feed",
    topic: "news",
    url: `${CITY}?ModID=1&CID=All-newsflash.xml`,
  },
  {
    id: "twinsburg_alerts",
    name: "City of Twinsburg alerts (emergency, traffic, utility, weather)",
    kind: "feed",
    topic: "alerts",
    url: `${CITY}?ModID=63&CID=All-0`,
  },
  {
    id: "twinsburg_calendar",
    name: "City of Twinsburg calendar",
    kind: "feed",
    topic: "events",
    url: `${CITY}?ModID=58&CID=All-calendar.xml`,
  },
  {
    id: "twinsburg_agendas",
    name: "City of Twinsburg meeting agendas and minutes",
    kind: "feed",
    topic: "meetings",
    url: `${CITY}?ModID=65&CID=All-0`,
  },
  {
    id: "twinsburg_school_news",
    name: "Twinsburg City Schools news",
    kind: "page",
    topic: "schools",
    url: `${SCHOOLS}/`,
    match: "pageID=smartSiteFeed.*articleID=\\d+",
  },
  {
    id: "twinsburg_school_flyers",
    name: "Twinsburg City Schools flyers",
    kind: "page",
    topic: "schools",
    url: `${SCHOOLS}/flyer-central`,
    match: "files\\.smartsites\\.parentsquare\\.com/.+\\.pdf$",
  },
  {
    id: "twinsburg_school_board",
    name: "Twinsburg Board of Education agendas and minutes",
    kind: "page",
    topic: "meetings",
    url: `${SCHOOLS}/agendas-minutes`,
    match: "files\\.smartsites\\.parentsquare\\.com/.+\\.pdf$",
  },
];

/** The sources from a JSON file (an array of sources), or Twinsburg's when no file is named. */
export function loadSources(path: string | undefined): Source[] {
  if (!path) return TWINSBURG;
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, "utf8"));
  } catch (err) {
    throw new Error(
      `NEWS_SOURCES_FILE ${path} could not be read as JSON: ${err instanceof Error ? err.message : err}`,
      { cause: err },
    );
  }
  const parsed = sourcesSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(
      `NEWS_SOURCES_FILE ${path} is not a list of sources: ${z.prettifyError(parsed.error)}`,
    );
  }
  const ids = parsed.data.map((s) => s.id);
  const dup = ids.find((x, i) => ids.indexOf(x) !== i);
  if (dup)
    throw new Error(`NEWS_SOURCES_FILE ${path} names source ${dup} twice.`);
  for (const s of parsed.data) {
    if (s.kind !== "page") continue;
    for (const re of [s.match, s.exclude]) {
      if (re === undefined) continue;
      try {
        new RegExp(re);
      } catch (err) {
        throw new Error(`Source ${s.id}: ${re} is not a regular expression.`, {
          cause: err,
        });
      }
    }
  }
  return parsed.data;
}
