import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { connect, services } from "./client.js";
import { NEW_STORY, newsFeed } from "./fake.js";

test("the server offers three news tools", async () => {
  const { tools } = await connect();
  assert.deepEqual(await tools(), [
    "news_latest",
    "news_search",
    "news_sources",
  ]);
});

test("latest: dated items newest first, undated page links last, with the user agent sent", async () => {
  const { call, net } = await connect();
  const r = await call("news_latest", { limit: 20 });
  assert.equal(r.isError, false, r.text);
  const titles = (r.data.items as { title: string }[]).map((i) => i.title);
  assert.deepEqual(titles, [
    "Road closed for repaving & paint",
    "Leaf pickup starts Monday",
    "Bake sale results",
    "Council Meeting",
    "Spring Concert",
    "Book Fair",
  ]);
  assert.match(
    r.text,
    /- Council Meeting \(Exampletown calendar, 2029-12-28\)\n {2}When and where: January 8, 2030, 07:00 PM - 08:00 PM, 1 Example Square/,
  );
  assert.match(
    r.text,
    /- Spring Concert \(Example school flyers, undated\)\n {2}https:\/\/school\.example\/files\/spring_concert\.pdf/,
  );
  assert.ok(net.calls.every((c) => c.ua === "news-mcp-test"));
});

test("latest: filtered by source and by topic", async () => {
  const { call } = await connect();
  const bySource = await call("news_latest", { source: ["club_blog"] });
  assert.deepEqual(
    (bySource.data.items as { source: string }[]).map((i) => i.source),
    ["club_blog"],
  );
  const byTopic = await call("news_latest", { topic: "schools" });
  assert.equal((byTopic.data.items as unknown[]).length, 2);
  const bad = await call("news_latest", { source: ["nope"] });
  assert.equal(bad.isError, true);
  assert.match(
    bad.text,
    /No source nope\. The sources are: town_news, town_events, club_blog, school_flyers/,
  );
});

test("since: the first read is old news; an item that appears later is new", async () => {
  let clock = new Date("2030-01-03T12:00:00Z");
  const { call, net } = await connect({ now: () => clock });
  const start = "2030-01-03T11:00:00Z";
  const first = await call("news_latest", { since: start });
  assert.equal(first.text, `Nothing new since 2030-01-03T11:00:00.000Z.`);
  clock = new Date("2030-01-03T13:00:00Z");
  net.answers.set("https://town.example/news.xml", newsFeed(NEW_STORY));
  const later = await call("news_latest", { since: "2030-01-03T12:30:00Z" });
  assert.match(
    later.text,
    /^1 item new since 2030-01-03T12:30:00\.000Z:\n- Pool reopens/,
  );
  const item = (
    later.data.items as { firstSeen: string; baseline: boolean }[]
  )[0];
  assert.equal(item.firstSeen, "2030-01-03T13:00:00.000Z");
  assert.equal(item.baseline, false);
});

test("first-seen times survive a restart", async () => {
  const seenPath = join(
    mkdtempSync(join(tmpdir(), "news-")),
    "data",
    "seen.json",
  );
  const a = services({ seenPath });
  await a.store.refresh();
  const saved = JSON.parse(readFileSync(seenPath, "utf8"));
  assert.deepEqual(Object.keys(saved).sort(), [
    "club_blog",
    "school_flyers",
    "town_events",
    "town_news",
  ]);
  const b = services({ seenPath, now: () => new Date("2031-01-01T00:00:00Z") });
  b.net.answers.set("https://town.example/news.xml", newsFeed(NEW_STORY));
  await b.store.refresh();
  const items = b.store.all();
  assert.equal(items.find((i) => i.key === "town-news-1")?.baseline, true);
  const fresh = items.find((i) => i.key === "town-news-3");
  assert.equal(fresh?.baseline, false);
  assert.equal(fresh?.firstSeen, "2031-01-01T00:00:00.000Z");
});

test("a failing source keeps its last items and is named; the others still answer", async () => {
  const { call, net } = await connect();
  await call("news_latest");
  net.answers.set("https://town.example/news.xml", "down");
  net.answers.set("https://club.example/atom.xml", 404);
  const r = await call("news_latest", { limit: 20 });
  assert.equal(r.isError, false);
  assert.match(r.text, /Leaf pickup/);
  assert.match(r.text, /These sources failed just now: town_news, club_blog/);
  const s = await call("news_sources");
  assert.match(
    s.text,
    /town_news: Exampletown news \[feed, news\] FAILING: town\.example did not answer: fetch failed \(last read /,
  );
  assert.match(
    s.text,
    /club_blog: .* FAILING: https:\/\/club\.example\/atom\.xml answered 404 \(not found\)/,
  );
  assert.match(
    s.text,
    /school_flyers: Example school flyers \[page, schools\] ok, 2 items/,
  );
});

test("sources are read again only after the refresh interval", async () => {
  const { call, net } = await connect({ refreshMs: 60_000 });
  await call("news_latest");
  const n = net.calls.length;
  await call("news_search", { query: "pool" });
  assert.equal(net.calls.length, n);
});

test("search: every word, in the title or the summary", async () => {
  const { call } = await connect();
  const r = await call("news_search", { query: "ROAD paint" });
  assert.match(r.text, /^1 item for "ROAD paint":\n- Road closed/);
  const s = await call("news_search", { query: "pretend pie" });
  assert.match(s.text, /Bake sale results/);
  const none = await call("news_search", { query: "volcano" });
  assert.equal(none.text, 'Nothing in the sources matches "volcano".');
});
