# news-mcp

An MCP server for local news. It reads RSS and Atom feeds, and links on web pages, from a list you set. Out of the
box the list is Twinsburg, Ohio's: the city's news, alerts, calendar and meeting agendas, and the city schools'
news, flyers and board agendas.

It runs as a remote MCP server (Streamable HTTP, with its own OAuth) or over stdio for a local client.

## Tools

| Tool           | What it gives                                                                                |
| -------------- | -------------------------------------------------------------------------------------------- |
| `news_latest`  | The newest items, newest first. Filter by `source` or `topic`. `since` gives only new items. |
| `news_search`  | Items whose title or summary has every word of the query.                                    |
| `news_sources` | Each source, its topic, and whether its last read worked.                                    |

Each answer is text for an agent, plus the same items as structured data for a program. An item has its title,
link, summary, date, source and topic. A calendar item also has its event's dates, times and place.

### New items, for a program that announces them

The server reads every source on start, then every `NEWS_REFRESH_MINUTES`. It notes when it first saw each item,
in `/data/seen.json`, so a restart does not make old items new.

Items found on a source's very first read are old news. They are marked `baseline` and `news_latest` with `since`
never returns them. So a new source does not flood a channel with its back catalogue.

To announce news: remember the time of your last call, and pass it as `since` the next time.

## Sources

### The Twinsburg default

| Id                        | Topic    | What                                                             |
| ------------------------- | -------- | ---------------------------------------------------------------- |
| `twinsburg_news`          | news     | City news flash (RSS)                                            |
| `twinsburg_alerts`        | alerts   | City alert center: emergency, traffic, utility and weather (RSS) |
| `twinsburg_calendar`      | events   | City calendar (RSS)                                              |
| `twinsburg_agendas`       | meetings | City meeting agendas and minutes (RSS)                           |
| `twinsburg_school_news`   | schools  | Posts on the Twinsburg City Schools home page                    |
| `twinsburg_school_flyers` | schools  | Flyer Central PDFs                                               |
| `twinsburg_school_board`  | meetings | Board of Education agendas and minutes PDFs                      |

### Your own list

Set `NEWS_SOURCES_FILE` to a JSON file with a list of sources. It replaces the default list. See
`sources.example.json`. Each source has:

| Field     | Needed       | What it is                                                                     |
| --------- | ------------ | ------------------------------------------------------------------------------ |
| `id`      | yes          | Lowercase letters, digits, `_` and `-`. Callers name sources by it.            |
| `name`    | yes          | What people read.                                                              |
| `kind`    | yes          | `feed` for RSS or Atom, `page` for links on a web page.                        |
| `url`     | yes          | The feed or the page.                                                          |
| `topic`   | no           | A word to filter by, such as news, alerts, events, meetings or schools (news). |
| `match`   | for a `page` | A regular expression a link's address must match, such as `\\.pdf$`.           |
| `exclude` | no           | A regular expression for links to leave out even when `match` takes them.      |

The server checks the file when it starts and says what is wrong with it.

## Setup with Docker Compose

1. Make the folders and the settings file, readable only by you:

   ```sh
   mkdir -p /docker/news-mcp/data && chmod 700 /docker/news-mcp
   install -m 600 /dev/null /docker/news-mcp/news.env
   ```

2. Fill in `news.env` (see [Settings](#settings-newsenv)).

3. Start the service. The image is `ghcr.io/murphy360/news-mcp:main`. It listens on port 8080 and keeps its state
   in `/data`.

### Settings (`news.env`)

See `.env.example`. Only `PUBLIC_URL` and `OWNER_PASSWORD` are needed.

| Setting                                | What it does                                                      |
| -------------------------------------- | ----------------------------------------------------------------- |
| `PUBLIC_URL`                           | The public URL of the MCP endpoint, e.g. `https://host/mcp/news`. |
| `OWNER_PASSWORD`                       | What you type to approve a client. At least 12 characters.        |
| `NEWS_SOURCES_FILE`                    | Optional. Your list of sources. Without it, Twinsburg's.          |
| `NEWS_REFRESH_MINUTES`                 | Optional. Minutes before a source is read again (30, at least 5). |
| `NEWS_USER_AGENT`                      | Optional. The User-Agent sent to every site.                      |
| `OAUTH_STATIC_CLIENTS`, `MCP_API_KEYS` | Optional. Other clients and bots, as in mychart-mcp.              |

### What is stored

`/data/oauth.json` holds the client registrations. `/data/seen.json` holds when each item was first seen, up to
2000 items a source. Items themselves are kept in memory only.

## Connecting a client

- **claude.ai** (Settings > Connectors > Add custom connector): enter `PUBLIC_URL`. Claude registers itself. You
  approve it with `OWNER_PASSWORD`.
- **Grok and other clients with a fixed client id**: list them in `OAUTH_STATIC_CLIENTS` as `id=https://redirect`.
- **Bots**: put `name:<sha256 of a key>` in `MCP_API_KEYS` and send the key as `Authorization: Bearer <key>`.
  Make a key and its hash with `key=$(openssl rand -hex 32); echo "$key"; printf %s "$key" | sha256sum`.
- **Local stdio** (Claude Code, Claude Desktop): `npm install && npm run build`, then `npm start`.

## Development

Tests run in Docker and never contact a real site: they use a made-up internet (`test/fake.ts`).

```sh
docker build --target test -t news-mcp-test:me .
docker run --rm -v "$PWD:/src" news-mcp-test:me sh -c "npm run typecheck && npm test"
```

The live check reads the real default sources and prints what they hold (`scripts/live-check.ts`). It runs from
the Actions tab (workflow `live-check`), and on a pull request that changes a parser or the sources. It is not part
of the required CI, because the sites can be down. By hand: `npm run live-check`.
