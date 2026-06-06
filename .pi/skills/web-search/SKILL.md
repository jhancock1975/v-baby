---
name: web-search
description: Free web search and page content extraction via DuckDuckGo. Use when you need to search the web, look up documentation, facts, or extract content from URLs. No API key or signup required.
---

# Web Search

Free web search and content extraction using DuckDuckGo. No API key required.

## Setup

Install dependencies once before first use:

```bash
cd {baseDir} && npm install
```

## Search

```bash
{baseDir}/search.js "query"                    # Basic search (5 results)
{baseDir}/search.js "query" -n 10              # More results (max 30)
{baseDir}/search.js "query" --content          # Include fetched page content
{baseDir}/search.js "query" --region us-en     # Region-specific results
{baseDir}/search.js "query" -n 3 --content     # Combined options
```

### Options

- `-n <num>` — Number of results (default: 5, max: 30)
- `--content` — Fetch and include page content as markdown for each result
- `--region <code>` — Region hint, e.g. `us-en`, `uk-en`, `wt-wt` (default: `wt-wt` = worldwide)

## Extract Page Content

```bash
{baseDir}/content.js https://example.com/article
```

Fetches a URL and extracts the readable article content as markdown.

## Output Format

```
--- Result 1 ---
Title: Page Title
Link: https://example.com/page
Snippet: Description from search results
Content: (if --content flag used)
  Markdown content extracted from the page...

--- Result 2 ---
...
```

## When to Use

- Searching for documentation or API references
- Looking up facts or current information
- Fetching and reading content from specific URLs
- Any task that needs web search without paid API keys
- When `brave-search` is unavailable (no API key set)
