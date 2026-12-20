import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { parseFeed, parseLinks, plain } from "../src/parse.js";
import { loadSources, TWINSBURG } from "../src/sources.js";
import { newsFeed } from "./fake.js";

test("RSS: title, link, guid, date in UTC, description as plain text", () => {
  const items = parseFeed(newsFeed());
  assert.equal(items.length, 2);
  assert.deepEqual(items[1], {
    key: "town-news-2",
    title: "Road closed for repaving & paint",
    link: "https://town.example/news/2",
    summary: "Made-up story number 2.",
    published: "2030-01-02T15:00:00.000Z",
  });
});

test("a feed with one item, or none, still reads", () => {
  const one = `<rss><channel><item><title>Only</title><link>https://x.example/1</link></item></channel></rss>`;
  assert.equal(parseFeed(one)[0].key, "https://x.example/1");
  assert.deepEqual(
    parseFeed("<rss><channel><title>Empty</title></channel></rss>"),
    [],
  );
});

test("RSS 1.0 (RDF) items read like RSS 2.0", () => {
  const rdf = `<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns:dc="http://purl.org/dc/elements/1.1/">
    <item><title>RDF item</title><link>https://x.example/r</link><dc:date>2030-01-05T00:00:00Z</dc:date></item></rdf:RDF>`;
  const [i] = parseFeed(rdf);
  assert.equal(i.title, "RDF item");
  assert.equal(i.published, "2030-01-05T00:00:00.000Z");
});

test("not a feed: a readable error", () => {
  assert.throws(
    () => parseFeed("<html><body>Hello</body></html>"),
    /did not answer with a feed/,
  );
});

test("page links: matched, made absolute, once each, excluded ones left out", () => {
  const page = `<a href="/a.pdf"> A
    flyer </a><a href="/a.pdf">again</a><a href="b.pdf"></a><a href="/old_c.pdf">C</a><a href="/d.html">D</a>`;
  const items = parseLinks(
    page,
    "https://s.example/dir/page",
    "\\.pdf$",
    "old_",
  );
  assert.deepEqual(
    items.map((i) => [i.title, i.link]),
    [
      ["A flyer", "https://s.example/a.pdf"],
      ["https://s.example/dir/b.pdf", "https://s.example/dir/b.pdf"],
    ],
  );
});

test("plain text: tags and spaces folded, long text cut", () => {
  assert.equal(plain("<p>One<br>two</p>"), "One two");
  assert.equal(plain("x".repeat(20), 10), `${"x".repeat(9)}…`);
  assert.equal(plain(null), null);
});

test("sources: Twinsburg by default, a file replaces them, a bad file says why", () => {
  assert.equal(loadSources(undefined), TWINSBURG);
  const dir = mkdtempSync(join(tmpdir(), "news-"));
  const file = join(dir, "sources.json");
  writeFileSync(
    file,
    JSON.stringify([
      { id: "a", name: "A", kind: "feed", url: "https://a.example/f" },
    ]),
  );
  assert.deepEqual(loadSources(file), [
    {
      id: "a",
      name: "A",
      kind: "feed",
      url: "https://a.example/f",
      topic: "news",
    },
  ]);
  writeFileSync(
    file,
    JSON.stringify([
      { id: "a", name: "A", kind: "page", url: "https://a.example" },
    ]),
  );
  assert.throws(() => loadSources(file), /match/);
  writeFileSync(
    file,
    JSON.stringify([
      { id: "a", name: "A", kind: "feed", url: "https://a.example/f" },
      { id: "a", name: "B", kind: "feed", url: "https://b.example/f" },
    ]),
  );
  assert.throws(() => loadSources(file), /names source a twice/);
  writeFileSync(
    file,
    JSON.stringify([
      {
        id: "a",
        name: "A",
        kind: "page",
        url: "https://a.example",
        match: "(",
      },
    ]),
  );
  assert.throws(() => loadSources(file), /not a regular expression/);
  assert.throws(
    () => loadSources(join(dir, "missing.json")),
    /could not be read/,
  );
});

test("every Twinsburg page source has a pattern that compiles", () => {
  for (const s of TWINSBURG)
    if (s.kind === "page") assert.ok(new RegExp(s.match));
});
