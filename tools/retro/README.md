# tools/retro

Support scripts for `/nightly-retro` (`.claude/commands/nightly-retro.md`). Node only, no packages.

| Command | What it does |
|---|---|
| `node tools/retro/digest.js [--date YYYY-MM-DD]` | Private digest of the Sydney day: my typed Claude prompts per project, my commits, Career Kanban issue changes. Capped, secrets redacted, a failing source is reported and skipped. |
| `node tools/retro/check.js blog-drafts/<file>.md` | Fails (exit 1, with line numbers) on banned names, personal details, secrets, local paths. Style rules (dashes, filler) are warnings. Missing or empty list or draft fails closed (exit 2). |
| `node tools/retro/publish.js blog-drafts/<file>.md` | Dry run by default: checks again, prints the exact title, body and tags, and an approval code for them. `--publish --approve CODE` creates the issue (label Publish) in the public blog repo, and refuses if anything changed since the dry run. `--label X` adds an existing tag, `--allow "exact text"` lets one reviewed false positive through (never secrets). Records `url:` in the draft so it cannot go out twice. |
| `node --test tools/retro/retro.node.js` | Tests. Local only: they use real names from the list, so git ignores the file. |

`names.txt` (local only, git ignores it) is the banned list (employers, clients, internal systems, people, private details). Add to it when a new job or application appears. An entry starting with `=` is case-sensitive, for names that are also ordinary words.

The check knows names and patterns, not meaning. It cannot tell that a savings figure or an incident belongs to a client, so read the text before saying yes.
