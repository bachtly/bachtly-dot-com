import type { Element, Root } from "hast";
import rehypeRaw from "rehype-raw";
import rehypeSanitize, { defaultSchema, type Options } from "rehype-sanitize";
import type { Plugin } from "unified";
import { visit } from "unist-util-visit";

// Post bodies are markdown with raw HTML allowed, and the HTML is not trusted
// (it comes from GitHub issues). This keeps what posts and our own plugins use
// and drops the rest (script, iframe, event handlers, javascript: URLs, ...).
// The default schema limits `className` per tag (only `sr-only`, `task-list-item`, ...).
// Our own plugins need free class names, so those per-tag limits are dropped and
// `className` is allowed on every element through "*".
const attr = Object.fromEntries(
	Object.entries(defaultSchema.attributes ?? {}).map(([tag, list]) => [
		tag,
		list.filter((a) => !(Array.isArray(a) && a[0] === "className")),
	]),
);

export const postSchema: Options = {
	...defaultSchema,
	// No id/name clobbering by prefix: ids are not allowed at all, except the
	// footnote ids from remark-rehype below. Heading ids are added after this plugin.
	clobber: [],
	clobberPrefix: "",
	tagNames: [...new Set([...(defaultSchema.tagNames ?? []), "aside"])],
	attributes: {
		...attr,
		"*": [
			"className",
			"title",
			"lang",
			"dir",
			"align",
			"colSpan",
			"rowSpan",
			"scope",
			"open",
			"checked",
			"start",
			"dateTime",
		],
		img: ["src", "alt", "width", "height"],
		// footnotes (remark-rehype)
		a: [...(attr.a ?? []), ["id", /^user-content-fnref-[\w-]+$/]],
		li: [...(attr.li ?? []), ["id", /^user-content-fn-[\w-]+$/]],
		h2: [...(attr.h2 ?? []), ["id", "footnote-label"]],
		// remark-admonitions
		aside: ["ariaLabel", "dataAdmonitionType"],
		p: [...(attr.p ?? []), "ariaHidden"],
		// remark-github-card (names are validated again by the card script)
		div: [...(attr.div ?? []), "dataGhRepo", "dataGhUser"],
		// "plain code-block meta" carried across the sanitizer, see below
		code: [...(attr.code ?? []), "dataPostMeta"],
	},
};

/**
 * Astro runs `rehype-raw` after user plugins, so raw HTML is still unparsed text
 * when they run. Run it here first, then sanitize, so the sanitizer sees real
 * elements. Must be the first rehype plugin: later ones (headings, code frames,
 * external links) add markup the schema above would otherwise strip.
 */
export const rehypeSanitizePost: Plugin<[], Root> = () => {
	const raw = (rehypeRaw as unknown as () => (tree: Root, file: unknown) => Root)();
	const sanitize = (rehypeSanitize as unknown as (o: Options) => (tree: Root) => Root)(postSchema);
	return (tree, file) => {
		// rehype-raw and the sanitizer rebuild nodes and drop `data`, which holds the code
		// fence meta (` ```js title="x" `). Carry it over as a property and restore it.
		visit(tree, "element", (node: Element) => {
			const meta =
				node.tagName === "code" ? (node.data as { meta?: string } | undefined)?.meta : "";
			if (meta) node.properties = { ...node.properties, dataPostMeta: meta };
		});
		const parsed = raw(tree, file);
		const clean = sanitize(parsed);
		visit(clean, "element", (node: Element) => {
			const meta = node.properties?.dataPostMeta;
			if (node.tagName !== "code" || meta === undefined) return;
			delete node.properties.dataPostMeta;
			node.data = { ...node.data, meta: String(meta) };
		});
		return clean;
	};
};
