# API test automation with Claude Code: design

Date: 2026-12-18 · Status: draft for approval

## Intent

Keep the backend's end-to-end API tests from falling behind the code. Whenever
Claude changes an HTTP route or a RabbitMQ handler in `server/src`, it must check
coverage and run the affected tests before it says the work is done. A failure
blocks it from finishing until it fixes the test or reports a real app bug.

The work is carried out with the Superpowers process: test-first for every
script, subagents for filling test gaps, and real test output before anything
is called done.

## What exists today

- About 120 e2e tests in `server/test/e2e/`: the real `AppModule` against a real
  MongoDB (`workflow_builder_e2e` database), an in-memory RabbitMQ (`memory://`),
  and Redis off by default (`npm run test:e2e`, `npm run test:e2e:redis`).
- Skills in `.claude/skills/`: `api-test` (write and run tests, with rules for
  triaging bugs), `api-test-coverage` (`coverage.mjs`, route-level report) and
  `api-smoke` (curl against a running server).
- Every one of the 22 HTTP routes has at least one test. Three are thin:
  `GET /node-types/:type`, `PATCH /workflows/:id/status` and
  `PATCH /workflows/:id/toggle-status`.
- Five `@RmqPattern` handlers in `executions.rmq-handler.ts`: `system.ping`,
  `workflow.get`, `workflow.list`, `workflow.run` and `execution.get`.
  `rabbitmq.e2e.test.ts` covers them partly. Missing cases include: no 422
  `VALIDATION_FAILED` test for a bad or missing id on any handler, no
  other-owner test for `workflow.run` or `execution.get`, and only two
  references each for `system.ping` and `execution.get`.
- Nothing runs tests automatically. There's no CLAUDE.md.

## Goals

1. Claude checks its own backend changes automatically, through hooks.
2. RabbitMQ handlers count toward coverage exactly as HTTP routes do: listed,
   blocking when they have no test, and covered by the checklist.
3. New sessions learn the testing rules and skills from CLAUDE.md.
4. The current gaps (the three thin routes and the RabbitMQ cases) get filled.

## Non-goals

- CI or GitHub Actions. Option C was declined for now.
- Running checks when a person edits code by hand.
- Changing app code to make tests pass. Bugs are reported and marked `it.fails`,
  as the `api-test` skill already requires.
- Unit tests in `server/src/tests/`.

## Anti-goals (a failure even if it technically works)

- Slowing down turns that didn't touch `server/src`.
- A hook that loops forever, blocking Claude over a problem it can't fix
  (Mongo down, a real app bug).
- A hook that touches the dev database or starts Docker containers without asking.

## Approaches considered

| Approach | Trade-off | Decision |
|---|---|---|
| **A. Hooks** (PostToolUse tracks edits, Stop hook verifies) plus CLAUDE.md | Always runs and is silent unless something fails. Two small scripts to maintain. | **Chosen** |
| B. Written instructions only (CLAUDE.md and skills) | Nothing to maintain, but depends on Claude remembering, which is how tests fell behind. | Rejected |
| C. A review agent after every change | Thorough, but slow and costly on every turn. | Rejected for routine checks. Used once to fill the initial gaps. |

## Design

### 1. Coverage report includes RabbitMQ handlers (`coverage.mjs`)

- Also scan every `*.ts` file under `server/src` (excluding `server/src/tests`)
  for `@RmqPattern('<pattern>')`.
- Count the quoted references to each pattern (`'workflow.get'`, `"…"` or a
  backtick string) in `server/test/e2e/*.e2e.test.ts`.
- Use the same statuses as routes: `MISSING` (0), `thin` (1–2), `ok` (3 or more).
  Print the handlers in a second table, "RabbitMQ handlers", under the routes.
- Exit 1 if any route **or** handler is `MISSING`. The summary line counts both.
- Accept an optional `--root <dir>`, defaulting to the repo root, so the script
  can be tested against fixture folders.
- Tests: `coverage.test.mjs` next to the script, using `node:test`, with small
  fixture trees covering: route found, handler found, missing handler gives
  exit 1, thin, and test-file references counted.

### 2. Hook A: track edits (`.claude/hooks/track-backend-edit.mjs`)

- Event: `PostToolUse`, matcher `Edit|Write|MultiEdit`.
- Reads the hook's JSON from stdin, takes `tool_input.file_path`, and ignores
  anything outside `server/src/` or inside `server/src/tests/`.
- Maps the file to a test target and appends it to
  `.claude/state/touched-targets` (one per line, de-duplicated):

  | Path under `server/src/` | Target test file(s) |
  |---|---|
  | `modules/auth/**` | `auth` |
  | `modules/workflows/**` | `workflows` |
  | `modules/executions/**` except `*.rmq-handler.ts` | `executions` |
  | `modules/executions/*.rmq-handler.ts`, `rabbitmq/**` | `rabbitmq` |
  | `modules/health/**`, `modules/node-types/**` | `public` |
  | `common/**`, `config/**`, `redis/**`, `app.*.ts`, `main.ts` | `all` |
  | anything else under `server/src/` | `all` |

  A target `X` means `server/test/e2e/X.e2e.test.ts`. A module with no test
  file (a new one) maps to `all`, so the coverage step catches it.
- Always exits 0 and prints nothing. It must never slow down or block an edit.
- `.claude/state/` is added to `.gitignore`.

### 3. Hook B: verify before stopping (`.claude/hooks/verify-backend.mjs`)

- Event: `Stop`. Hook timeout 300 s.
- No state file, or an empty one: exit 0 immediately. This is the fast path for
  turns that didn't touch the backend.
- Otherwise:
  1. **Preflight:** a TCP check on the host and port of the e2e Mongo URI
     (`E2E_MONGODB_URI` or the default in `vitest.e2e.config.ts`). If it's
     unreachable, block once with: "MongoDB isn't running, so the API tests
     couldn't run. Tell the user and ask before running
     `docker compose up -d mongodb`." Never start containers itself.
  2. **Coverage:** run `coverage.mjs`. If it exits 1, add the `MISSING` lines to
     the failure output.
  3. **Tests:** from `server/`, run
     `npx vitest run -c vitest.e2e.config.ts <target files>`, or all files when
     a target is `all`.
- Everything passes: delete the state file and exit 0.
- Anything fails: exit 2 and write to stderr a short message (what failed, and
  the reminder "fix the test, or if the app is wrong mark it `it.fails` and
  report it, per the api-test skill") plus the last ~80 lines of output.
  Claude Code sends stderr back to Claude and Claude keeps working.
- **Loop guard:** keep a block count in `.claude/state/verify-attempts`. After
  3 blocks in a row, let Claude stop (exit 0), clear the state, and print a
  `systemMessage` saying verification still fails and Claude must report the
  failures to the user. Reset the counter on a pass.
- The hook runs only the default mode (Redis off). The `--redis` mode stays
  manual, as the skill already describes.
- Tests: `node:test` tests for the path-to-target mapping (exported as a pure
  function from a shared `.claude/hooks/lib.mjs`) and for the stop decision
  logic (state empty → allow; failure → block; 3 failures → allow and warn),
  with the command runner injected so no real tests run.

### 4. Project settings (`.claude/settings.json`, committed)

- Register both hooks with `$CLAUDE_PROJECT_DIR`-relative commands.
- Allow without prompting: `npm run test:e2e*`, `npx vitest run *`,
  `node .claude/skills/api-test-coverage/coverage.mjs*` and
  `node --test .claude/**`.
- `docker compose up` stays unlisted, so it still asks.

### 5. Checklist and conventions

- `checklist.md` gets **§10 RabbitMQ handlers**. For each pattern:
  happy-path reply shape; 422 `VALIDATION_FAILED` for a missing id and for an
  invalid id, one per required id field; 404 for another owner's resource
  (with the owner's data unchanged); 404 for a well-formed id that doesn't
  exist; handler-specific rules (`workflow.run` gives 409
  `WORKFLOW_NOT_ACTIVE`, and `force` runs a draft); and the domain event emitted,
  where there is one.
- `conventions.md` gets a short note on how to call a handler in tests
  (`rmq.request(pattern, data)` through the in-memory broker, as
  `rabbitmq.e2e.test.ts` already does) and how to assert `RmqRemoteError`
  status and code.
- The `api-test` skill's description and steps mention `rabbitmq` as a target.

### 6. CLAUDE.md (repo root)

Short, around 40 lines:
- Stack and layout, one line each.
- How to run things: dev, unit tests, e2e (both modes), coverage, smoke.
- The e2e database rule (`workflow_builder_e2e` only) and the Mongo preflight.
- Rule: a new or changed route or `@RmqPattern` handler needs e2e tests per
  `checklist.md`, using the `api-test` skill.
- Rule: don't change app code to make a test pass. Use `it.fails` and report it.
- That the Stop hook verifies backend changes, and what to do when it blocks.

### 7. Fill the current gaps

Using the updated checklist and the `api-test` skill:
- `public.e2e.test.ts`: `GET /node-types/:type` (known type, unknown type gives
  404, auth rule as implemented).
- `workflows.e2e.test.ts`: `PATCH /:id/status` and `PATCH /:id/toggle-status`
  (each status value, invalid value gives 422, other owner gives 404, missing id
  gives 404, version and event side effects).
- `rabbitmq.e2e.test.ts`: the §10 cases each handler is missing.
- Both e2e modes run green at the end, apart from documented `it.fails`.
  App bugs are reported with a reproduction and the file and line.

## Decided by the user

- Option B: Claude checks after its own changes, with no CI for now.
- RabbitMQ handlers are treated like HTTP routes.
- Build it with hooks plus CLAUDE.md.

## Builder's calls (marked as such)

- The block-3-times loop guard, and blocking once when Mongo is down rather than
  failing silently.
- Default-mode tests only in the hook, with Redis mode left manual.
- Unmapped `server/src` paths map to `all`.
- Script language is Node ESM (`.mjs`), matching `coverage.mjs`, with no new
  dependencies.
- Work happens on a feature branch in a git worktree, because `main` has many
  uncommitted changes. The untracked RabbitMQ files must be committed on `main`
  (by the user) or copied in before the worktree can see them.
