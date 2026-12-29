# Zhizhang Workbench (@zhizhang/dsh-workbench)

![Zhizhang Workbench Preview](./detail-preview.svg)

**Author-controlled Chinese writing workbench for DeepSeek Harness: AI proposes, the author finalizes.**

Open **Sidebar -> Zhizhang** for the main studio workbench, or open the **Zhizhang** tab inside any conversation to bind the session to a book or article.

## Highlights

- **Author Sovereignty & Dual Collaboration Modes**: In cautious mode, all Agent drafts, paragraph patches, outlines, and lore updates land in a reviewable candidate/proposal inbox with paragraph-level Diff adoption. Co-create mode supports reversible direct writes on unlocked drafts while strictly protecting finalized chapters.
- **Fanqie Long-Form Novel Engine**: Volume / Act / Chapter outlines, six-dimension flavor contracts, voice samples, public vs. backstage spoiler-filtered context packing, 4-tier pacing valves, 20-code offline prose hygiene checks, prerequisite DAG checks, and capacity estimation.
- **Toutiao Editorial Flow**: News & Story lines across short, long, and micro formats with enforced 34-char title cap, 84-point QA threshold (adopt model QA report or record manual verdict), max 2 refinement rounds, and fixed delivery sign-off.
- **Product-Scoped DSH 0.4 Agent Tools**: Dynamically scopes tools per session via `AgentToolRegistry` (zero tools exposed to unbound sessions), backed by a single local SQLite database with SHA-256 backup and restore.
