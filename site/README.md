# Learn RISC-V site (tech.riscv.org/learn)

The page is built from the repository's `README.md`, which stays the single source of truth: every table row becomes one resource.

| Command | What it does |
|---|---|
| `node site/build.mjs` | Writes `site/dist/` (index.html, app.js, styles.css, resources.json, llms.txt) |
| `node site/build.mjs --check` | Validates the README parses (run on every PR) |
| `node --test site/tests/*.test.mjs` | Parser and build tests |
| `python3 site/scripts/summarize.py` | Fills missing "What you will learn" notes in `site/data/summaries.json` (Bedrock, facts-only, validated) |

No dependencies. `.github/workflows/site.yml` builds on every push to `main` that touches the README or `site/`, and publishes to GitHub Pages.

Visitors' stars live in their own browser (localStorage); nothing is sent anywhere. "Ask AI" uses the RISC-V kapa.ai assistant.
