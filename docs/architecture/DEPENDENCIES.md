# Dependency policy

[DECISIONS.md](DECISIONS.md) records ownership decisions. [RULES.md](RULES.md) explains how to make new ones. The target is
an acyclic graph of independently meaningful subsystems. `A -> B` means A uses B.

## Boundaries

| Boundary                    | Policy                                                                                                                                         |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Root `types`                | Remain independent of other internal subsystems and crate-root composition.                                                                    |
| `infra`                     | Depend only on generic infrastructure within its own subsystem, the standard library and appropriate external libraries.                       |
| `search -> library_index`   | Keep this dependency removed. Use `infra::cache` for generic caching. A future requirement for library-aware search requires ownership review. |
| `library_index -> search`   | Existing use is permitted subject to the general dependency rules.                                                                             |
| `platforms -> search`       | Move provider-facing contracts out of search orchestration and retire the legacy edge.                                                         |
| `audio -> discord_presence` | Move optional integration wiring out of core playback and retire the legacy edge.                                                              |

An ordinary new acyclic edge can be allowed when the ownership and direction are appropriate. For architectural changes,
review source ownership, any internal boundary below a top-level module, crate-root composition, and runtime dependencies
such as events and global state. Review renames and splits with an explicit old-to-new mapping.

## Automated check

Run these commands from the repository root with Node.js 20 or later. CI installs the same versions.

```powershell
rustup toolchain install 1.100.1 --profile minimal --component rust-src
cargo +1.100.1 install cargo-modules --version 0.28.0 --locked
$env:RUSTUP_TOOLCHAIN = '1.100.1'
$env:CMAKE_POLICY_VERSION_MINIMUM = '3.5'
npm run test:rust-architecture
npm run check:rust-architecture
```

The checker extracts the full dependency graph of `blacktape_desktop_lib` for `x86_64-pc-windows-msvc`, with Cargo's
default features. It checks production and the library with `cfg(test)` independently. Cross-module `uses` edges are
deduplicated at the top-level module boundary. The cycle check excludes crate-root composition, and the `types` and
`infra` restrictions include dependencies on crate-root symbols. Each edge within a strongly connected group is a
violation. If two groups merge or a group gains members, the edges that complete the enlarged group become violations.

The checker fails when `cargo-modules` gives a crate-root symbol and a top-level module the same graph ID. The private
`start_download` handler uses Tauri's explicit IPC name `download` to keep those graph IDs distinct.

This scope covers the Windows backend library and its unit-test configuration. Review platform-specific source outside
Windows, other feature configurations, `main.rs`, build scripts, integration tests, macros, re-exports, and runtime
coupling when affected. For other library targets, run `cargo modules dependencies --lib --no-externs --no-sysroot
--target <triple>` from `src-tauri` on a configured host, with `--cfg-test` for the unit-test configuration. Review the
actual graph and source using the same boundaries. Run the repository's required build, compilation, and test checks.

## Legacy baseline

[rust-dependency-baseline.json](rust-dependency-baseline.json) records each legacy violation by configuration, rule and
directed edge. A change that resolves a violation must delete the corresponding entry. To inspect the current entries,
run `npm run check:rust-architecture -- --print-violations`. Review the difference before editing the baseline.

Pull-request CI uses the base branch checker and baseline against the proposed source and baseline. It rejects new or
restored violations, stale exceptions, and exceptions added by the PR. The initial rollout checks the proposed baseline
against the graph while the base branch has no checker or baseline. Configure branch protection to require
**Rust Architecture Dependencies** and require the pull request branch to be up to date before merging. Review changes
to the workflow, checker, or baseline as architecture policy changes. An exception addition or policy relaxation
requires explicit user approval and a reviewed policy change.
