import type { Root } from "mdast";
import type { Plugin } from "unified";
import { visit } from "unist-util-visit";
import { h, isNodeDirective } from "../utils/remark";

const DIRECTIVE_NAME = "github";

// GitHub login: alphanumerics and single hyphens, max 39 chars. Repo names also allow . and _.
const OWNER_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const REPO_RE = /^[A-Za-z0-9._-]{1,100}$/;

/** Strict parse of a `repo`/`user` attribute. Returns null for anything that is not a plain GitHub name. */
export function parseGithubTarget(value: string): { owner: string; repo?: string } | null {
	let name = value.endsWith("/") ? value.slice(0, -1) : value;
	name = name.startsWith("https://github.com/") ? name.replace("https://github.com/", "") : name;
	const parts = name.split("/");
	const [owner, repo] = parts;
	if (parts.length > 2 || !owner || !OWNER_RE.test(owner)) return null;
	if (parts.length === 1) return { owner };
	if (!repo || repo === "." || repo === ".." || !REPO_RE.test(repo)) return null;
	return { owner, repo };
}

export const remarkGithubCard: Plugin<[], Root> = () => (tree) => {
	visit(tree, (node, index, parent) => {
		if (!parent || index === undefined || !isNodeDirective(node)) return;

		// We only want a leaf directive named DIRECTIVE_NAME
		if (node.type !== "leafDirective" || node.name !== DIRECTIVE_NAME) return;

		const raw = node.attributes?.repo ?? node.attributes?.user ?? null;
		if (!raw) return; // Leave the directive as-is if no repo is provided
		const target = parseGithubTarget(raw);
		if (!target) return; // Not a plain GitHub name: leave the directive as-is

		const realUrl = `https://github.com/${target.owner}${target.repo ? `/${target.repo}` : ""}`;

		// The card is filled in by the script in src/layouts/BlogPost.astro, which reads the data attribute.
		// If its a repo link
		if (target.repo) {
			const hTitle = h("div", { class: "gh-title title" }, [
				h("span", { class: "gh-avatar" }),
				h("a", { class: "gh-text not-prose cactus-link", href: realUrl }, [
					{ type: "text", value: `${target.owner}/${target.repo}` },
				]),
				h("span", { class: "gh-icon" }),
			]);

			const hChips = h("div", { class: "gh-chips" }, [
				h("span", { class: "gh-stars" }, [{ type: "text", value: "00K" }]),
				h("span", { class: "gh-forks" }, [{ type: "text", value: "00K" }]),
				h("span", { class: "gh-license" }, [{ type: "text", value: "MIT" }]),
				h("span", { class: "gh-language" }, [{ type: "text", value: "" }]),
			]);

			const hDescription = h("div", { class: "gh-description" }, [
				{
					type: "text",
					value: "Lorem ipsum dolor sit amet, consectetur adipiscing elit.",
				},
			]);

			parent.children.splice(
				index,
				1,
				h(
					"div",
					{ class: "github-card gh-loading", "data-gh-repo": `${target.owner}/${target.repo}` },
					[hTitle, hDescription, hChips],
				),
			);
		}

		// If its a user link
		else {
			parent.children.splice(
				index,
				1,
				h("div", { class: "github-card gh-simple gh-loading", "data-gh-user": target.owner }, [
					h("div", { class: "gh-title title" }, [
						h("span", { class: "gh-avatar" }),
						h("a", { class: "gh-text not-prose cactus-link", href: realUrl }, [
							{ type: "text", value: target.owner },
						]),
						h("span", { class: "gh-icon" }),
					]),
					h("div", { class: "gh-chips" }, [
						h("span", { class: "gh-followers" }, [{ type: "text", value: "00K" }]),
						h("span", { class: "gh-repositories" }, [{ type: "text", value: "00K" }]),
						h("span", { class: "gh-region" }, [{ type: "text", value: "" }]),
					]),
				]),
			);
		}
	});
};
