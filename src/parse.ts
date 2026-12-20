/** Feeds (RSS 2.0, RSS 1.0, Atom) and links on a web page, read defensively into one item shape. */
import { XMLParser } from "fast-xml-parser";
import { parse as parseHtml } from "node-html-parser";

export interface RawItem {
  /** The feed's guid, or the link. Stable while the item lasts. */
  key: string;
  title: string;
  link: string | null;
  summary: string | null;
  published: string | null;
  /** For an event in a calendar feed: when and where, as the feed says it. */
  event?: {
    dates: string | null;
    times: string | null;
    location: string | null;
  };
}

const xml = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@",
  textNodeName: "#text",
  removeNSPrefix: true,
  processEntities: true,
  htmlEntities: true,
  parseTagValue: false,
  trimValues: true,
});

type Json = Record<string, unknown>;
const list = (v: unknown): unknown[] =>
  v === undefined || v === null ? [] : Array.isArray(v) ? v : [v];

/** Text of an element that may be a string, an object with #text, or a CDATA object. */
function textOf(v: unknown): string | null {
  if (typeof v === "string") return v.trim() || null;
  if (typeof v === "number") return String(v);
  if (v && typeof v === "object") {
    const o = v as Json;
    return textOf(o["#text"] ?? o.__cdata);
  }
  return null;
}

/** Plain text from HTML that a feed put in its description: tags dropped, spaces folded. */
export function plain(s: string | null, max = 500): string | null {
  if (!s) return null;
  const text = parseHtml(`<div>${s.replace(/<br\s*\/?>/gi, " ")}</div>`)
    .textContent.replace(/\s+/g, " ")
    .trim();
  if (!text) return null;
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

function iso(s: string | null): string | null {
  if (!s) return null;
  const t = Date.parse(s);
  return Number.isNaN(t) ? null : new Date(t).toISOString();
}

function atomLink(v: unknown): string | null {
  const links = list(v).map((l) =>
    l && typeof l === "object" ? (l as Json) : { "@href": l },
  );
  const best =
    links.find((l) => !l["@rel"] || l["@rel"] === "alternate") ?? links[0];
  return typeof best?.["@href"] === "string" ? best["@href"] : null;
}

function rssItem(raw: unknown): RawItem | null {
  const x = (raw ?? {}) as Json;
  const title = textOf(x.title);
  const link = textOf(x.link);
  const key = textOf(x.guid) ?? link ?? title;
  if (!key || !title) return null;
  const item: RawItem = {
    key,
    title: plain(title, 300) ?? title,
    link,
    summary: plain(textOf(x.description) ?? textOf(x.encoded)),
    published: iso(textOf(x.pubDate) ?? textOf(x.date)),
  };
  const dates = textOf(x.EventDates);
  if (dates || textOf(x.EventTimes)) {
    item.event = {
      dates,
      times: textOf(x.EventTimes),
      location: plain(textOf(x.Location), 200),
    };
  }
  return item;
}

function atomEntry(raw: unknown): RawItem | null {
  const x = (raw ?? {}) as Json;
  const title = textOf(x.title);
  const link = atomLink(x.link);
  const key = textOf(x.id) ?? link ?? title;
  if (!key || !title) return null;
  return {
    key,
    title: plain(title, 300) ?? title,
    link,
    summary: plain(textOf(x.summary) ?? textOf(x.content)),
    published: iso(textOf(x.published) ?? textOf(x.updated)),
  };
}

/** Items from RSS 2.0, RSS 1.0 (RDF) or Atom. Not a feed: an error that says so. */
export function parseFeed(body: string): RawItem[] {
  let doc: Json;
  try {
    doc = xml.parse(body) as Json;
  } catch {
    throw new Error("The address did not answer with a feed (RSS or Atom).");
  }
  const rss = doc.rss as Json | undefined;
  const rdf = doc.RDF as Json | undefined;
  const atom = doc.feed as Json | undefined;
  if (rss)
    return list((rss.channel as Json | undefined)?.item)
      .map(rssItem)
      .filter(isItem);
  if (rdf) return list(rdf.item).map(rssItem).filter(isItem);
  if (atom) return list(atom.entry).map(atomEntry).filter(isItem);
  throw new Error("The address did not answer with a feed (RSS or Atom).");
}

const isItem = (i: RawItem | null): i is RawItem => i !== null;

/** Each link on a page whose address matches, once, titled by its text. Addresses are made absolute. */
export function parseLinks(
  body: string,
  pageUrl: string,
  match: string,
  exclude?: string,
): RawItem[] {
  const want = new RegExp(match, "i");
  const skip = exclude ? new RegExp(exclude, "i") : null;
  const seen = new Map<string, RawItem>();
  for (const a of parseHtml(body).querySelectorAll("a[href]")) {
    let href: string;
    try {
      href = new URL(a.getAttribute("href") ?? "", pageUrl).href;
    } catch {
      continue;
    }
    if (!want.test(href) || skip?.test(href)) continue;
    const title =
      a.textContent.replace(/\s+/g, " ").trim() ||
      a.getAttribute("title")?.trim();
    const prior = seen.get(href);
    if (prior && prior.title) continue;
    seen.set(href, {
      key: href,
      title: title || href,
      link: href,
      summary: null,
      published: null,
    });
  }
  return [...seen.values()];
}
