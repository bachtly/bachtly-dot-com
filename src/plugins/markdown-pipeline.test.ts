import { createMarkdownProcessor, rehypeHeadingIds } from "@astrojs/markdown-remark";
import type { Element, Root } from "hast";
import rehypeAutolinkHeadings from "rehype-autolink-headings";
import rehypeExternalLinks from "rehype-external-links";
import rehypeUnwrapImages from "rehype-unwrap-images";
import remarkDirective from "remark-directive";
import { visit } from "unist-util-visit";
import { describe, expect, it } from "vitest";
import { rehypeSanitizePost } from "./rehype-sanitize-post";
import { remarkAdmonitions } from "./remark-admonitions";
import { parseGithubTarget, remarkGithubCard } from "./remark-github-card";

// Same plugin order as astro.config.ts, run through Astro's real markdown processor.
async function render(md: string): Promise<string> {
	const processor = await createMarkdownProcessor({
		syntaxHighlight: false,
		rehypePlugins: [
			rehypeSanitizePost,
			rehypeHeadingIds,
			[rehypeAutolinkHeadings, { behavior: "wrap", properties: { className: ["not-prose"] } }],
			[rehypeExternalLinks, { rel: ["noreferrer", "noopener"], target: "_blank" }],
			rehypeUnwrapImages,
		],
		remarkPlugins: [remarkDirective, remarkGithubCard, remarkAdmonitions],
		remarkRehype: { footnoteLabelProperties: { className: [""] } },
	});
	return (await processor.render(md)).code;
}

describe("sanitizing post bodies", () => {
	it("removes script, iframe, handlers and javascript: URLs from raw HTML", async () => {
		const html = await render(
			[
				"<script>alert(1)</script>",
				'<iframe src="https://evil.example"></iframe>',
				'<img src="x" onerror="alert(2)" width="10" height="20">',
				'<a href="javascript:alert(3)" onclick="alert(4)">click</a>',
				'<div style="position:fixed" onmouseover="alert(5)">hi</div>',
				'<svg onload="alert(6)"><script>alert(7)</script></svg>',
				"",
				"[md link](javascript:alert(8))",
			].join("\n"),
		);
		expect(html).not.toMatch(/<script|<iframe|<svg|onerror|onclick|onmouseover|onload/i);
		expect(html).not.toMatch(/javascript:/i);
		expect(html).not.toMatch(/style=/i);
		expect(html).not.toContain("alert(");
	});

	it("keeps img width and height, links, headings and footnotes", async () => {
		const html = await render(
			[
				"# Title",
				"",
				'<img src="https://example.com/a.png" alt="a" width="300" height="200">',
				"",
				"[ok](https://example.com) and a footnote[^1].",
				"",
				"[^1]: The note.",
			].join("\n"),
		);
		expect(html).toMatch(/<img[^>]*width="300"/);
		expect(html).toMatch(/<img[^>]*height="200"/);
		expect(html).toContain('href="https://example.com"');
		expect(html).toContain('target="_blank"');
		expect(html).toMatch(/<h1 id="title"/);
		expect(html).toContain("data-footnote-ref");
		expect(html).toContain("data-footnote-backref");
		const target = html.match(/href="#(user-content-fn-1)"/)?.[1];
		expect(target).toBeTruthy();
		expect(html).toContain(`id="${target}"`);
	});

	it("keeps footnote links working for names with other characters", async () => {
		const html = await render("a[^v1.2]\n\n[^v1.2]: The note.");
		expect(html).toContain('href="#user-content-fn-v1.2"');
		expect(html).toContain('id="user-content-fn-v1.2"');
		expect(html).toContain('id="user-content-fnref-v1.2"');
	});

	it("keeps admonitions and code fences with their meta", async () => {
		const html = await render(
			[":::tip[Hint]", "Do it.", ":::", "", '```js title="a.js"', "const a = 1;", "```"].join("\n"),
		);
		expect(html).toContain('data-admonition-type="tip"');
		expect(html).toContain('class="admonition-title"');
		expect(html).toContain("language-js");
		expect(html).toContain("const a = 1;");
	});

	it("does not let raw ids clobber page globals", async () => {
		const html = await render('<div id="to-top-btn">x</div>');
		expect(html).not.toContain('id="to-top-btn"');
	});

	it("renders a github card without an inline script", async () => {
		const html = await render("::github{repo=bachtly/bachtly-dot-com}\n\n::github{user=bachtly}");
		expect(html).toContain('data-gh-repo="bachtly/bachtly-dot-com"');
		expect(html).toContain('data-gh-user="bachtly"');
		expect(html).toContain("github-card");
		expect(html).toContain("cactus-link");
		expect(html).not.toContain("<script");
	});

	it("does not build a card from an injected repo value", async () => {
		const html = await render("::github{repo=\"a/b'+alert(1)+'\"}");
		expect(html).not.toContain("github-card");
		expect(html).not.toContain("<script");
	});
});

it("keeps the code fence meta for the code frame plugin", async () => {
	const metas: string[] = [];
	const processor = await createMarkdownProcessor({
		syntaxHighlight: false,
		rehypePlugins: [
			rehypeSanitizePost,
			() => (tree: Root) =>
				visit(tree, "element", (node: Element) => {
					const meta = (node.data as { meta?: string } | undefined)?.meta;
					if (node.tagName === "code" && meta) metas.push(meta);
				}),
		],
	});
	await processor.render('```js title="demo.js" {1}\nconst a = 1;\n```');
	expect(metas).toEqual(['title="demo.js" {1}']);
});

describe("parseGithubTarget", () => {
	it("accepts plain names and github URLs", () => {
		expect(parseGithubTarget("bachtly")).toEqual({ owner: "bachtly" });
		expect(parseGithubTarget("bachtly/blog.site_1/")).toEqual({
			owner: "bachtly",
			repo: "blog.site_1",
		});
		expect(parseGithubTarget("https://github.com/withastro/astro")).toEqual({
			owner: "withastro",
			repo: "astro",
		});
	});

	it.each([
		"a/b/c",
		"a/..",
		"-a/b",
		"a b/c",
		"a/b'+alert(1)+'",
		"a/b</script>",
		"",
		"../x",
	])("rejects %j", (value) => {
		expect(parseGithubTarget(value)).toBeNull();
	});
});
