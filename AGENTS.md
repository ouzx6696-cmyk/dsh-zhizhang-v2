# Zhizhang V2 Workspace Rules (`@zhizhang/dsh-workbench`)

This file governs engineering boundaries, protected business semantics, and verification practices for this repository (`@zhizhang/dsh-workbench` v4.0.0). It does not replace or modify the v1.x rules in the separate Electron repository (`dsh-zhizhang`).

## Scope & independence

- Keep this repository independent from the original Electron application. Do not add Pi SDK integration, Electron code, v1.x workspace migration, legacy desktop API or disk-format compatibility, or retired flags.
- Maintain **zero runtime dependencies** in `package.json` (`dependencies` must remain absent/empty). Only `devDependencies` (`typescript`, `@deepseek-ai/schemastery`) and Node.js built-ins (including `node:sqlite`) are allowed at runtime.
- Do not install bundles into a user's live DSH profile, call real paid models, incur fees, configure git remotes, or publish packages without explicit authorization.

## Architectural boundaries

All dependency directions are enforced by `test/12-architecture-guards.test.mjs`:

- `src/contracts/` owns shared types, command names, error codes, DTOs, and protected business constants.
- `src/domain/shared/`, `src/domain/fanqie/`, and `src/domain/toutiao/` own pure, zero-I/O business rules. The two product domains must never import each other, nor import `storage/`, `host/`, or `client/`.
- `src/application/` owns use-case services, workspace composition (`author-workspace.ts`), product-line modules (`ProductLineModule`), Agent collaboration, and proposal approval.
- `src/workflow/` owns context slot assembly, 4-layer prefix caching, token budgets, prompts, and run/stage orchestration—not author business decisions.
- `src/storage/` owns `node:sqlite` persistence, atomic transactions, command journal, event log, projections, FTS5 search, backups, and delivery export.
- `src/host/` is the composition root and DsH adapter boundary; it must not own product-line business rules.
  - The DsH host service surface is declared **only** in `src/host/dsh-adapter.ts`; the upstream tool runtime shape lives **only** in `src/host/dsh-tools-adapter.ts`. Every other module depends on those narrow interfaces.
  - Current host adapters are aligned against published DSH `0.3.0-rc.5` / `0.4.0-rc.1` contracts and verified by offline integration tests; always record live isolated-profile verification before tagging a production release.
- `src/client/` consumes public contracts and `/api/zhizhang/*` HTTP endpoints; it must never access SQLite or storage directly, and must keep zero `innerHTML` usage.
- `src/bundle/` owns packaging metadata (`cordis.patch.yml` and `locale/*.json`) only; it must not become a second business-logic entrypoint.

## Protected business rules

The author-protected business semantics are:

- Toutiao title length cap: `34` (`TITLE_MAX`; micro-articles take no title)
- Toutiao QA pass score: `84` (`QA_PASS_SCORE`)
- Toutiao automatic QA refinement limit: `2` rounds (`QA_REFINEMENT_LIMIT`)
- Fanqie editorial rejection limit: `2` (`EDITORIAL_REJECTION_LIMIT`)
- Fixed Toutiao delivery ending (`DELIVERY_ENDING`)
- Both product lines' status tables (`CHAPTER_STATES`, `ARTICLE_STATES`) and state transition constraints

None of these values or transition semantics may be changed, widened, narrowed, or re-derived without explicit author authorization.

**Single definition site**: these constants live only in `src/contracts/protected-rules.ts` (pure `as const`, browser-safe, zero imports). Domain and client modules import or re-export them unchanged; no other file may restate the values. The single exception is the browser-served mirror `src/client/contracts/protected-rules.ts` (served under `/api/zhizhang/` where `src/contracts/` is unreachable); it must remain a verbatim copy of the canonical export block, enforced by `test/01-contracts-protected.test.mjs`.

## Local verification

- Target Node.js `^24.22.3 || >=26.13.1`, TypeScript `5.8.3`, and `@deepseek-ai/schemastery` `3.21.0` as recorded in `package.json` and `README.md`.
- `npm run check` must stay read-only and emit no build artifacts.
- `npm test` must remain deterministic, local-only, and run on Node's built-in test runner (`node --test "test/*.test.mjs"`).
- `npm run build` writes only to ignored `dist/`; a passing build verifies compilation and bundling, not live DSH host behavior.
- Regenerate `docs/schema.md` via `npm run docs:schema` whenever database tables, columns, indexes, views, or triggers change.
- No network-dependent checks or package postinstall scripts may enter the default verification path.

## Test layout rule

Node's test discovery runs every `.mjs` under `test/` as a test file. Keep all shared test helpers and fixtures outside `test/` (in `support/`, currently `support/harness.mjs`) so `test/` contains only `*.test.mjs` files—enforced by `test/12-architecture-guards.test.mjs`.

## Offline verification limits

- Offline tests under `test/` validate local contracts, domain rules, SQLite persistence, HTTP routes, Agent tool scoping, and client logic against mock DsH hosts.
- Final host compatibility (bundle installation, sidebar/conversation/settings slot rendering, theme sync, and live Agent tool invocation) must be verified in an authorized isolated DSH Web profile before release.
