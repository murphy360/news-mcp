/** A made-up internet: one RSS feed, one calendar feed, one Atom feed and one web page. All invented. */
import type { FetchFn } from "../src/fetcher.js";
import type { Source } from "../src/sources.js";

export const SOURCES: Source[] = [
  {
    id: "town_news",
    name: "Exampletown news",
    kind: "feed",
    topic: "news",
    url: "https://town.example/news.xml",
  },
  {
    id: "town_events",
    name: "Exampletown calendar",
    kind: "feed",
    topic: "events",
    url: "https://town.example/cal.xml",
  },
  {
    id: "club_blog",
    name: "Example club blog",
    kind: "feed",
    topic: "news",
    url: "https://club.example/atom.xml",
  },
  {
    id: "school_flyers",
    name: "Example school flyers",
    kind: "page",
    topic: "schools",
    url: "https://school.example/flyers",
    match: "\\.pdf$",
    exclude: "old_",
  },
];

const rssItem = (n: number, title: string, date: string) => `
  <item>
    <title>${title}</title>
    <link>https://town.example/news/${n}</link>
    <pubDate>${date}</pubDate>
    <description>&lt;p&gt;Made-up story &lt;b&gt;number ${n}&lt;/b&gt;.&lt;/p&gt;</description>
    <guid isPermaLink="false">town-news-${n}</guid>
  </item>`;

export function newsFeed(extra = "") {
  return `<?xml version="1.0"?><rss version="2.0"><channel><title>News</title>
  ${extra}
  ${rssItem(1, "Leaf pickup starts Monday", "Mon, 01 Jan 2030 09:00:00 -0500")}
  ${rssItem(2, "Road closed for repaving &amp; paint", "Tue, 02 Jan 2030 10:00:00 -0500")}
  </channel></rss>`;
}

export const NEW_STORY = rssItem(
  3,
  "Pool reopens",
  "Wed, 03 Jan 2030 08:00:00 -0500",
);

const calendar = `<?xml version="1.0"?><rss version="2.0" xmlns:calendarEvent="https://town.example/Calendar">
<channel><title>Calendar</title>
  <item>
    <title>Council Meeting</title>
    <link>https://town.example/cal/7</link>
    <pubDate>Fri, 28 Dec 2029 15:00:00 -0500</pubDate>
    <description>&lt;strong&gt;Event date:&lt;/strong&gt; January 8, 2030</description>
    <calendarEvent:EventDates> January 8, 2030 </calendarEvent:EventDates>
    <calendarEvent:EventTimes>07:00 PM - 08:00 PM</calendarEvent:EventTimes>
    <calendarEvent:Location>1 Example Square</calendarEvent:Location>
    <guid isPermaLink="false">cal-7</guid>
  </item>
</channel></rss>`;

const atom = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom"><title>Club</title>
  <entry>
    <title>Bake sale results</title>
    <link rel="alternate" href="https://club.example/posts/bake-sale"/>
    <id>tag:club.example,2030:1</id>
    <updated>2029-12-30T12:00:00Z</updated>
    <summary>We sold every pretend pie.</summary>
  </entry>
</feed>`;

const page = `<html><body>
  <a href="/files/spring_concert.pdf"> Spring
     Concert </a>
  <a href="https://cdn.example/files/book_fair.pdf">Book Fair</a>
  <a href="/files/spring_concert.pdf">Spring Concert</a>
  <a href="/files/old_flyer.pdf">Old flyer</a>
  <a href="/about">About us</a>
</body></html>`;

export interface Net {
  fetchFn: FetchFn;
  calls: { url: string; ua: string }[];
  /** Replace a URL's answer: a body, a status number, or "down" for no answer at all. */
  answers: Map<string, string | number>;
}

export function fakeInternet(): Net {
  const answers = new Map<string, string | number>([
    ["https://town.example/news.xml", newsFeed()],
    ["https://town.example/cal.xml", calendar],
    ["https://club.example/atom.xml", atom],
    ["https://school.example/flyers", page],
  ]);
  const calls: Net["calls"] = [];
  const fetchFn: FetchFn = async (url, init) => {
    calls.push({
      url,
      ua: ((init?.headers ?? {}) as Record<string, string>)["User-Agent"],
    });
    const a = answers.get(url) ?? 404;
    if (a === "down") throw new TypeError("fetch failed");
    if (typeof a === "number") return new Response("nope", { status: a });
    return new Response(a, { status: 200 });
  };
  return { fetchFn, calls, answers };
}
