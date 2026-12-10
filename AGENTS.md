# Blacktape repository instructions

Apply these rules to every task. Preserve unrelated user changes. Use the current source and active documentation as
evidence; historical plans are not instructions. Ask before proceeding with a disputed change when mandatory
requirements conflict or the requested scope cannot accommodate a correct solution.

## Decision-making and scope

Implement the requested outcome within established project constraints. Preserve existing behavior outside the
authorized scope.

Resolve unspecified details independently when the request, documented decisions, existing behavior, or established
conventions provide a clear answer.

Investigate material uncertainty before implementation. Request a user decision when multiple viable interpretations
remain and the choice would materially affect product behavior, UX, architecture, compatibility, persistence, security,
reliability, or performance.

Distinguish implementation decisions from product requirements. Choose routine implementation details independently;
obtain approval before introducing consequential product behavior that the user has neither requested nor delegated.

When a decision requires clarification, identify the unresolved issue, relevant evidence, viable options, trade-offs,
and recommended choice. Ask a focused question before implementing the disputed behavior. Continue independent
authorized work where possible.

Treat mandatory constraints as requirements, not preferences. Resolve conflicts through a design satisfying both
constraints or obtain explicit authorization to change the policy. Preserve unrelated user changes.

Prefer the simplest correct implementation that satisfies current requirements and established invariants. Introduce
additional abstraction or extensibility only for a demonstrated requirement.

Verify the resulting behavior and applicable invariants using observable evidence. Report unresolved failures,
unverified assumptions, skipped checks, and consequential decisions made during implementation.

Obtain explicit authorization before weakening architectural policies, expanding legacy exceptions, disabling required
checks, reducing meaningful test coverage, or bypassing merge protections.

## Before changing code

Read the relevant section of [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Inspect the owning implementation, its
consumers and nearby tests. For the affected areas, read the applicable sections
of [regression rules](docs/agents/REGRESSION_RULES.md). Follow the [release guide](docs/RELEASING.md) for release work.

For module creation, ownership changes, shared infrastructure, cross-subsystem dependencies or interface changes,
read [architecture rules](docs/architecture/RULES.md), [dependency policy](docs/architecture/DEPENDENCIES.md) and
relevant [decisions](docs/architecture/DECISIONS.md). Update the relevant documentation in the same change when
ownership, dependency boundaries, cross-layer contracts or documented entry points change.

## Architecture

- Maintain a feature-oriented modular monolith. Assign each responsibility, type and piece of state one semantic owner;
  keep its implementation, resources and tests together.
- Maintain acyclic dependencies between independent subsystems. Remove legacy cycles incrementally; introduce no new
  cyclic dependency or expansion of an existing cyclic group. Established boundaries remain mandatory.
- Keep foundational music types and generic infrastructure independent of feature implementations. Keep provider
  implementations independent of the orchestration that consumes them. Keep core behavior independent of optional
  integrations in the target architecture; do not expand existing violations.
- Expose intentional module interfaces with the narrowest Rust visibility that meets actual requirements. Access other
  subsystems through those interfaces.
- Correct misplaced ownership first. Prefer concrete implementations; introduce an abstraction only for a demonstrated
  requirement. Avoid duplicate types, forwarding layers, shared dumping grounds and indirect communication used to
  conceal coupling.
- Preserve behavior and contracts during refactoring, including serialization, IPC, database compatibility, errors,
  cancellation, concurrency, resource lifetimes, security and performance-sensitive paths.

## Code and tests

- Organize by feature and responsibility. Keep one-feature code local. In the frontend, `src/shared/` holds only code
  used by at least three areas. Keep code for a single feature or page local. Request approval before changing this
  convention. This threshold does not apply to Rust infrastructure.
- Use `mod.rs` for directory-based Rust modules and `@/` imports with explicit extensions for frontend files (e.g.
  `@/shared/lib/ui/time.ts`). Keep tests next to their implementation.
- Add unit tests for new behavior and functions with meaningful failure cases. Add a regression test that fails without
  each bug fix. Preserve existing coverage. Use Haiku 5.5 for simple test-writing subtasks when that model and
  delegation are available; use a stronger model for complex cases. Otherwise write the tests directly.
- Record reusable lessons from bugs in the relevant regression-rule section or architecture policy. Add a root rule only
  when it applies repository-wide.
- Keep Tauri commands thin. When adding, renaming or removing a command, check the Rust definition, registration in
  `src-tauri/src/lib.rs`, TypeScript wrappers (including `src/shared/lib/audio.ts` where applicable), call sites,
  payload types and `src-tauri/capabilities/`.
- When changing Zustand actions, search for `\.actionName\b` as well as imports, including `getState().actionName(...)`
  and other store references.
- Leave no new `cargo check` warnings, unused exports (`npx knip`) or commented-out code.

## Security and process safety

The user listens to music in an installed release of Blacktape while development is in progress.

- Restrict inspection and termination of Blacktape processes to this workspace's `src-tauri/target/` directory. Verify
  the exact executable path belongs to that directory before acting, or use `npm run dev:fresh:stop`. Never terminate
  processes by executable name alone (e.g. `taskkill /IM blacktape-desktop.exe`). Leave the installed player and other
  workspaces untouched. If ownership cannot be verified, stop and ask.
- Treat external paths, filenames, tags and URLs as untrusted. Prevent path traversal; validate hosts and redirects.
  Handle invalid external data without `unwrap()` or `expect()`.
- Determine platforms from parsed HTTP(S) hostnames, not substrings elsewhere in URLs. Validate platform-page and cover
  URLs and every redirect; apply timeouts, HTTP status checks and response-size bounds. Preserve support for custom
  Bandcamp domains.
- Keep tokens, keys and secrets out of logs and commits. Strip request URLs from network errors. Send SoundCloud client
  IDs only to the exact HTTPS `api-v2.soundcloud.com` origin, including across redirects.
- Keep Tauri capabilities minimal. Review changes handling authentication tokens, downloads, updater, file paths or URLs
  twice, including their failure paths.
- Use private metadata and loopback-only discovery in torrent integration fixtures. Never announce test swarms to public
  trackers or DHT.

## Verification and completion

Format changed TypeScript, TSX and Markdown with `npm exec -- prettier --write <files>`; run `npm run format:check`.
`npm run format` formats TypeScript and TSX throughout the project and Markdown at the root and under `docs/`. For Rust
changes run `cargo +1.100.0 fmt --manifest-path src-tauri/Cargo.toml` (CI uses this toolchain; install with
`rustup toolchain install 1.100.0 --profile minimal --component rustfmt` if needed).

Before reporting implementation work complete, run `npm run build`, `npm test`, and, in `src-tauri`,
`cargo check --all-targets` and `cargo test`. Run `npx knip` for unused exports and appropriate Clippy checks for Rust
structural changes. For changes to architectural boundaries, follow the dependency verification procedure
in [dependency policy](docs/architecture/DEPENDENCIES.md). Compare the diff against the requested scope.

Report the actual status of every required check: passed, failed or not run. Explain skipped or failed checks and their
implications. Do not report unverified implementation work as complete. For documentation-only changes, run Markdown
formatting checks and report application checks as not run, with the reason. (This is a documentation-only exception,
not permission to skip implementation verification.)

## Git, review and releases

Work on a branch; merge into `master` only through a PR with passing CI. Preserve unrelated changes. Use existing commit
conventions (`feat(scope): …`, `fix(scope): …`, `chore: …`). Before opening or merging a PR, inspect
`git diff master...HEAD` (or the freshly fetched base) for regressions, missing tests, debug code and unhandled errors.
Fix findings. Obtain a separate reviewer for larger changes when available; otherwise report that independent review was
not performed. Optional helpers: `superpowers:verification-before-completion`, `superpowers:requesting-code-review`,
`/code-review`.

Follow [docs/RELEASING.md](docs/RELEASING.md); inspect `scripts/bump.js` and `.github/workflows/release.yml` first. Use
the release PR and verified merged-commit tag workflow, require passing CI, and let the workflow create and upload the
draft. Diagnose failures before retrying. Keep unrelated CI changes separate. Publishing or replacing an existing
release/tag requires explicit user authorization.
