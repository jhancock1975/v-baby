#!/usr/bin/env node

import { JSDOM } from "jsdom";
import { Readability } from "@mozilla/readability";
import TurndownService from "turndown";
import { gfm } from "turndown-plugin-gfm";

const args = process.argv.slice(2);

const contentIndex = args.indexOf("--content");
const fetchContent = contentIndex !== -1;
if (fetchContent) args.splice(contentIndex, 1);

let numResults = 5;
const nIndex = args.indexOf("-n");
if (nIndex !== -1 && args[nIndex + 1]) {
	numResults = parseInt(args[nIndex + 1], 10);
	args.splice(nIndex, 2);
}

// Parse region option
let region = "wt-wt";
const regionIndex = args.indexOf("--region");
if (regionIndex !== -1 && args[regionIndex + 1]) {
	region = args[regionIndex + 1];
	args.splice(regionIndex, 2);
}

const query = args.join(" ");

if (!query) {
	console.log("Usage: search.js <query> [-n <num>] [--content] [--region <code>]");
	console.log("\nOptions:");
	console.log("  -n <num>           Number of results (default: 5, max: 30)");
	console.log("  --content          Fetch and include page content as markdown");
	console.log("  --region <code>    Region code, e.g. us-en, uk-en, wt-wt (default: wt-wt)");
	console.log("\nNo API key needed. Uses DuckDuckGo HTML search.");
	console.log("\nExamples:");
	console.log('  search.js "javascript async await"');
	console.log('  search.js "rust programming" -n 10');
	console.log('  search.js "climate change" --content');
	process.exit(1);
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function htmlToMarkdown(html) {
	const turndown = new TurndownService({ headingStyle: "atx", codeBlockStyle: "fenced" });
	turndown.use(gfm);
	turndown.addRule("removeEmptyLinks", {
		filter: (node) => node.nodeName === "A" && !node.textContent?.trim(),
		replacement: () => "",
	});
	return turndown
		.turndown(html)
		.replace(/\[\\?\[\s*\\?\]\]\([^)]*\)/g, "")
		.replace(/ +/g, " ")
		.replace(/\s+,/g, ",")
		.replace(/\s+\./g, ".")
		.replace(/\n{3,}/g, "\n\n")
		.trim();
}

async function fetchPageContent(url) {
	try {
		const response = await fetch(url, {
			headers: {
				"User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36",
				"Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
			},
			signal: AbortSignal.timeout(10000),
		});

		if (!response.ok) {
			return `(HTTP ${response.status})`;
		}

		const html = await response.text();
		const dom = new JSDOM(html, { url });
		const reader = new Readability(dom.window.document);
		const article = reader.parse();

		if (article && article.content) {
			return htmlToMarkdown(article.content).substring(0, 5000);
		}

		// Fallback: strip scripts/styles and grab main content
		const fallbackDom = new JSDOM(html, { url });
		const body = fallbackDom.window.document;
		body.querySelectorAll("script, style, noscript, nav, header, footer, aside").forEach((el) => el.remove());
		const main = body.querySelector("main, article, [role='main'], .content, #content") || body.body;
		const text = main?.textContent || "";

		if (text.trim().length > 100) {
			return text.trim().substring(0, 5000);
		}

		return "(Could not extract content)";
	} catch (e) {
		return `(Error: ${e.message})`;
	}
}

async function search(query, numResults, region) {
	const limit = Math.min(numResults, 30);
	const results = [];

	// DuckDuckGo HTML-lite endpoint
	const params = new URLSearchParams({
		q: query,
		kl: region,
	});

	const url = `https://html.duckduckgo.com/html/?${params.toString()}`;

	const response = await fetch(url, {
		method: "POST",
		headers: {
			"User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
			"Content-Type": "application/x-www-form-urlencoded",
			"Accept": "text/html",
		},
		body: params.toString(),
		signal: AbortSignal.timeout(15000),
	});

	if (!response.ok) {
		throw new Error(`HTTP ${response.status}: ${response.statusText}`);
	}

	const html = await response.text();
	const dom = new JSDOM(html);
	const doc = dom.window.document;

	// Parse results from the HTML-lite page
	const resultElements = doc.querySelectorAll(".result, .web-result");

	for (const el of resultElements) {
		if (results.length >= limit) break;

		const linkEl = el.querySelector("a.result__a, a.result__url, a[href]");
		const titleEl = el.querySelector(".result__a, a.result__a");
		const snippetEl = el.querySelector(".result__snippet, a.result__snippet");

		if (!linkEl) continue;

		let href = linkEl.getAttribute("href") || "";

		// Skip ads and sponsored results (they use tracker URLs)
		if (href.includes("ad_provider") || href.includes("ad_domain") || href.includes("/y.js")) continue;

		// DuckDuckGo wraps URLs in redirect links — extract the real URL
		if (href.includes("uddg=")) {
			try {
				const uddg = new URL("https:" + href).searchParams.get("uddg") ||
					new URLSearchParams(href).get("uddg");
				if (uddg) href = decodeURIComponent(uddg);
			} catch {
				const match = href.match(/uddg=([^&]+)/);
				if (match) href = decodeURIComponent(match[1]);
			}
		}

		const title = titleEl?.textContent?.trim() || linkEl.textContent?.trim() || "";
		const snippet = snippetEl?.textContent?.trim() || "";
		const displayUrl = el.querySelector(".result__url")?.textContent?.trim() || "";

		if (!title && !snippet) continue;

		const finalLink = href || displayUrl;
		if (!finalLink.startsWith("http")) continue;

		results.push({
			title,
			link: finalLink,
			snippet,
		});
	}

	return results;
}

// Main
try {
	const results = await search(query, numResults, region);

	if (results.length === 0) {
		console.error("No results found.");
		process.exit(0);
	}

	if (fetchContent) {
		for (const result of results) {
			result.content = await fetchPageContent(result.link);
			await delay(200);
		}
	}

	for (let i = 0; i < results.length; i++) {
		const r = results[i];
		console.log(`--- Result ${i + 1} ---`);
		console.log(`Title: ${r.title}`);
		console.log(`Link: ${r.link}`);
		console.log(`Snippet: ${r.snippet}`);
		if (r.content) {
			console.log(`Content:\n${r.content}`);
		}
		console.log("");
	}
} catch (e) {
	console.error(`Error: ${e.message}`);
	process.exit(1);
}
