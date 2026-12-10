- always write unit tests for features and functions that can break. Always use Haiku 5.5 for writing simple unit tests,
  only use better models for complex functions with many edge cases.

## Architecture and entry points

Read the relevant section of [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) before changing a subsystem. Follow its links
to the current implementation and nearby tests. Update the guide in the same change when ownership, a cross-layer
contract, or a documented entry point changes.

Keep shared project guides in `docs/` and detailed workflows specific to coding agents in `docs/agents/`. Link to those
guides from this file where agents need to find them.

## Before saying a task is done

Format changed TypeScript, TSX, and Markdown files with `npm exec -- prettier --write <files>` and verify with
`npm run format:check`. `npm run format` covers TypeScript and TSX across the project, plus Markdown at the root and under
`docs/`.

For Rust changes, run `cargo +1.100.0 fmt --manifest-path src-tauri/Cargo.toml`. The formatting check in CI uses the
same toolchain. If needed, install it with `rustup toolchain install 1.100.0 --profile minimal --component rustfmt`.

Run `npm run build`, `npm test`, `cargo check --all-targets` and `cargo test` (in `src-tauri`) and make sure they pass.
Never report work as finished without running them; say which ones you did not run.

Report the result of each command (passed / failed / not run) instead of saying "should work".
(Optional helper if the superpowers plugin is installed: `superpowers:verification-before-completion`.)

## Review before merging

Before opening or merging a PR, review your own diff as if someone else wrote it: read `git diff master...HEAD`
(or run `/code-review`), look for bugs, missing tests, leftover debug code and unhandled errors, and fix what you find.
For larger changes, have a separate reviewer (a subagent or `superpowers:requesting-code-review`, if installed) do it.

## Bugs

- RuTracker automatic operations must have bounded, cancellable waits. Manual browser login owns navigation until it
  ends; background requests must not replace its form or CAPTCHA. Count page-loading time separately from human
  interaction, and distinguish explicit server errors from connectivity failures and timeouts.

- Keep library album identity separate from remote release metadata. Filling missing tracks must preserve the exact
  destination artist/title. Use pinned-edition indices for canonical releases; platform previews may contain skipped
  rows, so their indices need mapping. Shared torrent URLs identify swarms, not individual selected or owned tracks.
- All artist album refreshes must use the same guarded store action as navigation. Show the artist album empty state
  only after a successful load. React keys must distinguish exact library album identities; case-folded search/matching
  keys can collide for separately stored albums.

- Torrent integration fixtures must use private metadata and loopback-only discovery. Never announce a test swarm to
  public trackers or DHT: other test clients can be mistaken for seeders and prevent retry coverage.

- When replacing progress text with a hover action, keep their centers aligned and prevent the hidden text from
  intercepting pointer events. Verify the actual hover target and click in a browser, not only opacity or rendered
  markup.

- Keep a download visible and retryable when its cancellation command fails. Prefer a running task over completed
  history when matching a download control to a URL.

- A transfer reaching 100% is complete only after its library save succeeds. Derive task success from confirmed saves
  and preserve individual failures in the frontend.
- Use the same decoded metadata for download tags, filenames, canonical slugs, and embedded cover keys. Rebuild old
  slugs from stored metadata while preserving existing song paths and album link keys.
- Subscribe to download events before loading the active-task snapshot. Buffer events during recovery and replay them
  after the snapshot so final outcomes cannot be missed.

Every bug that is fixed gets a test that fails without the fix. If the bug came from a missing rule, add the rule here.

## Security

- Determine a platform from the parsed HTTP(S) hostname. Never infer it from a substring in a URL path, query, fragment
  or user information.
- Requests for platform pages and covers must validate the URL and every redirect, have a timeout, check HTTP status and
  bound the response size. Custom Bandcamp domains remain supported.
- Strip request URLs from network errors. SoundCloud client IDs may be sent only to the exact HTTPS
  api-v2.soundcloud.com origin, including redirects.
- Cache platform search or release candidates only after all requested sources succeed. Incomplete results remain
  visible but must remain retryable.

Take extra care, and review twice, in code that handles auth tokens, downloads, the updater, file paths and URLs:

- never log or commit tokens, keys or secrets;
- treat file names, paths and URLs from the network or from tags as untrusted (no path traversal, check the host);
- no `unwrap()`/`expect()` on data that comes from outside the process;
- keep Tauri capabilities (`src-tauri/capabilities/`) to the minimum the code needs.

## Tauri bridge

`#[tauri::command]` functions and `invoke("name")` calls are linked only by a string, so no compiler checks them.
When adding, renaming or removing a command, change every side: the definition, the registration in
`src-tauri/src/lib.rs`, the wrapper in `src/shared/lib/audio.ts` and the permissions in `src-tauri/capabilities/`.

## Stores

When changing a Zustand store action, search for `\.actionName\b`, not only for imports: it is also called as
`getState().actionName(...)` and `library.actionName(...)`.

## Structure

- `src/shared/` holds only code used by three or more areas; code for one feature or page lives in it.
- Tests sit next to the file they test.
- Imports use the `@/` alias with the file extension, e.g. `@/shared/lib/ui/time.ts`.
- Keep platform dispatch futures small: pin large request futures on the heap before adding cache, progress and deadline
  wrappers. Check debug builds on Tokio worker stacks as well as unit tests.

## No dead code

No new `cargo check` warnings, no unused exports (`npx knip`), no commented-out code.

## Git

- Work on a branch; `master` takes changes only through a PR with passing CI.
- Commit messages follow the existing history: `feat(scope): …`, `fix(scope): …`, `chore: …`.

## Releases

- Follow [docs/RELEASING.md](docs/RELEASING.md). Read `scripts/bump.js` and `.github/workflows/release.yml` before
  acting.
- Base the release branch on freshly fetched `origin/master`. Run `npm run bump -- <version>` on the branch with
  the changes being released and include the bump in the same PR. Use a version-only PR when those changes are
  already on master. Keep unrelated CI changes separate.
- Require passing CI, merge the PR, then create and push `v<version>` on the merged master commit. Verify the remote tag
  and workflow commit match.
- Let the workflow create the draft and upload artifacts. Do not manually create an empty release to bypass a failure.
  Publishing requires an explicit user request.
- Distinguish source ancestry, tags, workflow runs and release assets. Moving a tag does not rebuild binaries; deleting
  a release does not cancel workflows or delete the tag.
- Inspect the exact failed run and step. Reproduce recurring failures and fix their cause instead of retrying until a
  check passes. Inspect active workflows before replacing a release or tag.

## Process and Release Build Safety

The user regularly runs an installed release version of Blacktape to listen to music while working.

- NEVER kill, terminate, or inspect processes outside this workspace (`src-tauri/target/`).
- When checking running dev processes, always verify `ExecutablePath` contains `src-tauri\target` or use
  `npm run dev:fresh:stop`.
- Never execute commands like `taskkill /IM blacktape-desktop.exe` as this will kill the user's release music player.
