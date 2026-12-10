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
| `platforms -> search`       | Keep this dependency removed. Provider search contracts belong to `platforms`, and multi-provider orchestration belongs to `search`.           |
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

The mandatory check applies the rules to the graph emitted by cargo-modules 0.28.0 for `blacktape_desktop_lib` on
`x86_64-pc-windows-msvc` with Cargo's default features. It analyzes production and the library with `cfg(test)`
independently. The extractor captures resolved module-scope imports and selected declaration types, including function
signatures. It does not visit function bodies or initializer expressions, so fully qualified calls, block-local imports,
method calls and other references can be absent even in a covered configuration. Express the existing
`library_index → search` dependency through module-scope imports so the mandatory check can see it.

The checker deduplicates emitted cross-module `uses` edges at the top-level module boundary. Its cycle check excludes
crate-root composition, while the `types` and `infra` restrictions include dependencies on crate-root symbols. Each
emitted edge within a strongly connected group is a violation. If two groups merge or a group gains members, the emitted
edges that complete the enlarged group become violations.

The checker fails when `cargo-modules` gives a crate-root symbol and a top-level module the same graph ID. The private
`start_download` handler uses Tauri's explicit IPC name `download` to keep those graph IDs distinct.

Review affected source for dependencies the extractor can miss, including macro expansions and re-exports. Also review
platform-specific source outside Windows, other feature configurations, `main.rs`, build scripts, integration tests, and
runtime coupling when affected. For other library targets, run `cargo modules dependencies --lib --no-externs --no-sysroot
--target <triple>` from `src-tauri` on a configured host, with `--cfg-test` for the unit-test configuration. Review the
actual graph and source using the same boundaries. Run the repository's required build, compilation, and test checks.

### Optional SCIP report

The [SCIP prototype](../../scripts/scip-prototype/README.md) can supply source locations for resolved references in bodies
and initializers, including method calls and references through re-exports. Its production and test reports can include
references inside inactive items in an otherwise active file. It can also omit macro-generated references and unresolved
tokens, or emit symbol IDs that cannot be joined uniquely to definitions. The prototype assigns subsystem ownership by
source file and can conflate inline modules with their enclosing file. Check source locations, item configuration, and
definition owners before treating candidate edges as dependencies.

SCIP is report-only. The mandatory check and legacy baseline use the pinned cargo-modules graph. A passing check means
that the emitted graph conforms to the approved baseline. Source review is necessary before treating a missing edge as
resolved.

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
