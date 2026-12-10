# Rust semantic dependency prototype

This manual, report-only probe joins SCIP occurrences to in-scope definitions and compares the resulting
file-owner edges with the existing cargo-modules graph. It does not change architecture rules, the
baseline, or required CI jobs. The configuration names identify the requested Cargo views. They do
not certify every emitted occurrence as active in that view.

## Run on Windows

Use Node.js 20 or later, Rust 1.100.1 with `rust-src` and `rust-analyzer`, and cargo-modules 0.28.0.
Blacktape indexing also needs the normal Windows backend build prerequisites for Cargo metadata, build
scripts, and proc macros. From the repository root:

```powershell
rustup component add --toolchain 1.100.1 rust-src rust-analyzer
cargo +1.100.1 install cargo-modules --version 0.28.0 --locked
$env:RUSTUP_TOOLCHAIN = '1.100.1'
$env:CMAKE_POLICY_VERSION_MINIMUM = '3.5'
New-Item -ItemType Directory -Force .tmp/scip-prototype | Out-Null

foreach ($case in @('fixture', 'blacktape')) {
  $project = if ($case -eq 'fixture') { 'scripts/scip-prototype/fixture' } else { 'src-tauri' }
  foreach ($mode in @('production', 'unit-tests')) {
    $index = ".tmp/scip-prototype/$case-$mode.scip"
    $timer = [Diagnostics.Stopwatch]::StartNew()
    rust-analyzer scip $project --config-path "scripts/scip-prototype/$mode.json" --output $index
    if ($LASTEXITCODE -ne 0) { throw "SCIP extraction failed for $case/$mode" }
    Write-Host "$case/$mode indexing: $($timer.Elapsed.TotalSeconds) seconds"
    npm run --silent report:rust-scip -- $index $project $mode
    if ($LASTEXITCODE -ne 0) { throw "Comparison failed for $case/$mode" }
  }
}
```

Inspect stderr for Cargo metadata failures, proc-macro issues, and duplicate or missing definitions.
The indexer can exit zero after falling back to `cargo metadata --no-deps`. On the measured host,
the local sccache wrapper failed in the sandbox. An empty `RUSTC_WRAPPER` in PowerShell 7.5 or later
bypassed it and let Cargo build proc macros. Use fresh indexes from the same source snapshot being
reported. SCIP locations and the structural module filter depend on the source text.

Add one or more one-based `src/file.rs:LINE` arguments to the reporter to see exact symbol matches.
SCIP ranges inside the JSON retain the indexer's zero-based coordinates. The reporter keeps namespace
references and canonical symbol targets. For example, a re-export call may yield edges to both the
facade and the symbol's owner. It filters bare crate anchors and conventional out-of-line `mod`
declarations. Ownership comes from physical library file paths, so inline root modules, relocated
modules, and generated definitions require manual review. The reporter's unmatched count is for
indexed workspace symbols without an in-scope definition. A token that SCIP omitted entirely cannot
contribute to that count.

## Fixture checks

Use the probes in [consumer.rs](fixture/src/consumer.rs), [conditional.rs](fixture/src/conditional.rs),
[cfg_leak.rs](fixture/src/cfg_leak.rs), and [macro_only.rs](fixture/src/macro_only.rs). The negative
fixture uses the same crate with `unresolved_probe` enabled:

```powershell
rust-analyzer scip scripts/scip-prototype/fixture --config-path scripts/scip-prototype/unresolved.json --output .tmp/scip-prototype/fixture-unresolved.scip
npm run --silent report:rust-scip -- .tmp/scip-prototype/fixture-unresolved.scip scripts/scip-prototype/fixture production src/consumer.rs:33
cargo check --manifest-path scripts/scip-prototype/fixture/Cargo.toml --features unresolved_probe
```

The last command is expected to fail with E0425 for `does_not_exist`. SCIP can index the surrounding
path while silently omitting that terminal token. In this negative probe the DOT comparison still
uses the ordinary production fixture.

## Observed results

Rust and rust-analyzer 1.100.1, cargo-modules 0.28.0, Node.js 25.8.1, Windows MSVC.

| Fixture                            | SCIP result                                                                                                                                              |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Fully qualified call               | Resolved `provider/build().` in the body.                                                                                                                |
| Block-local import                 | Resolved both the import and its local alias use to `provider/NUMBER.`.                                                                                  |
| Constant and static initializers   | Resolved the constant reference and the const function call, respectively.                                                                               |
| Cross-module method                | Resolved `bridge::make().read()` to `bridge/make().` and the inherent `Value::read` in `provider.rs`.                                                    |
| Re-export                          | Resolved the `facade` path component and the original `provider::build` definition.                                                                      |
| Conditional modules                | With separately gated provider modules, production discovered only the production provider and unit tests only the test provider.                        |
| Conditional items in a shared file | Both views resolved references in both branches when the target modules were always present.                                                             |
| Macro arguments and expansions     | Resolved the provider path passed as an argument. The call introduced by the macro body had no provider occurrence at the definition or invocation site. |
| Deliberately unresolved reference  | The compiler rejected the enabled feature. SCIP exited zero and emitted the path prefix, but no occurrence for `does_not_exist`.                         |

cargo-modules reported only `bridge → provider` and `facade → provider` in the controlled
fixture. SCIP additionally reported the consumer edges and the configuration-specific provider
edge, alongside the false edges from inactive items in `cfg_leak.rs`.

| Blacktape comparison, excluding crate-root edges         | Production | Unit tests |
| -------------------------------------------------------- | ---------: | ---------: |
| Shared edges                                             |         61 |         63 |
| SCIP only                                                |         31 |         29 |
| cargo-modules only                                       |          0 |          0 |
| Indexed workspace symbols without an in-scope definition |        129 |        164 |

These are observed edge counts, not verified completeness or precision. The unit-test DOT graph
also has `tests → @root`; the prototype folds the inline `tests` module into `src/lib.rs`. Both
indexes had two duplicated in-scope symbol IDs for function-local `RE` statics, with all definitions
of each ID in one subsystem. No referenced ID joined to multiple in-scope subsystem owners. The
indexer also warned about duplicate crate-root IDs across Cargo targets. Several unmatched symbols
were generated methods, for example `LyricsSource::clone`, whose definition has no joinable occurrence.

Source spot checks confirmed that both indexes recover the canonical-suggestion call and block-local
progress import in [library_index/candidates.rs](../../src-tauri/src/library_index/candidates.rs#L135).
They also recover [MusicBrainz → infra text normalization](../../src-tauri/src/platforms/musicbrainz.rs#L441),
and the route through the [MusicBrainz re-export](../../src-tauri/src/metadata/mod.rs#L5). Neither
reported `platforms → search`. The production report incorrectly includes `source_tag → tags` from
the [test-only module](../../src-tauri/src/source_tag.rs#L411). The opposite direction is a
[production call](../../src-tauri/src/tags.rs#L24), so combining those would create a false
production cycle. The [upstream static indexer](https://github.com/rust-lang/rust-analyzer/blob/master/crates/ide/src/static_index.rs)
enumerates active module files, then classifies tokens across the parsed file. That behavior is
consistent with the difference between the two conditional fixtures.

### Source review of additional edges

The table above captures the experiment before the module-scope import correction. Source review
confirmed 27 of the 31 production SCIP-only candidates in the Windows library. The evidence below
identifies a source site for each edge. Only `library_index → search` was brought into the mandatory
graph as part of the search ownership change.

| Owner           | Confirmed production targets and source evidence                                                                                                                                                                                                                                                                                                                                                                                                                           |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `audio`         | `library_index` URL normalization and `preview` stream opening. [Normalization](../../src-tauri/src/audio/player.rs#L98) · [Stream open](../../src-tauri/src/audio/player.rs#L1777)                                                                                                                                                                                                                                                                                        |
| `db`            | `playlists` block ordering and `utils` slug generation. [Ordering](../../src-tauri/src/db/db.rs#L747) · [Slug import](../../src-tauri/src/db/db.rs#L64)                                                                                                                                                                                                                                                                                                                    |
| `download`      | `asset_scope` cover allowlisting, `preview` spare restart, `source_tag` source reading, `telemetry` error reporting, and `trash` upgrade rollback. [Asset scope](../../src-tauri/src/download/orchestrator.rs#L80) · [Spare restart](../../src-tauri/src/download/ytdlp.rs#L154) · [Source tag](../../src-tauri/src/download/post_processor.rs#L77) · [Telemetry](../../src-tauri/src/download/ytdlp.rs#L791) · [Trash](../../src-tauri/src/download/orchestrator.rs#L176) |
| `library_index` | `metadata` canonical release lookup, `resolver` candidate enrichment, and `search` suggestions and progress. [Metadata](../../src-tauri/src/library_index/commands.rs#L601) · [Resolver](../../src-tauri/src/library_index/commands.rs#L618) · [Search imports](../../src-tauri/src/library_index/candidates.rs#L7)                                                                                                                                                        |
| `lyrics`        | `platforms` bounded HTTP reads. [HTTP helper](../../src-tauri/src/lyrics/common.rs#L72)                                                                                                                                                                                                                                                                                                                                                                                    |
| `metadata`      | `preview` resolution and `resolver` edition lookup. [Preview](../../src-tauri/src/metadata/commands.rs#L102) · [Resolver](../../src-tauri/src/metadata/commands.rs#L67)                                                                                                                                                                                                                                                                                                    |
| `platforms`     | `infra` normalization, `preview` stream resolution, and `resolver` provider dispatch. [Normalization](../../src-tauri/src/platforms/musicbrainz.rs#L441) · [Preview](../../src-tauri/src/platforms/mod.rs#L118) · [Resolver](../../src-tauri/src/platforms/mod.rs#L64)                                                                                                                                                                                                     |
| `preview`       | `auth` profile lookup, `db` command state, and `download` certificate reuse. [Profile](../../src-tauri/src/preview/resolve.rs#L404) · [Database](../../src-tauri/src/preview/commands.rs#L318) · [Certificates](../../src-tauri/src/preview/resolve.rs#L335)                                                                                                                                                                                                               |
| `resolver`      | `infra` normalization. [Normalizer](../../src-tauri/src/resolver/matcher.rs#L114)                                                                                                                                                                                                                                                                                                                                                                                          |
| `scan`          | `source_tag` reads and the `trash` directory name. [Source tag](../../src-tauri/src/scan.rs#L81) · [Directory name](../../src-tauri/src/scan.rs#L1)                                                                                                                                                                                                                                                                                                                        |
| `search`        | `metadata` canonical release data and the client re-export. SCIP also resolves the client definition in `platforms`. [Client path](../../src-tauri/src/search/mod.rs#L109) · [Canonical fields](../../src-tauri/src/search/mod.rs#L170)                                                                                                                                                                                                                                    |
| `tags`          | `source_tag` preservation during tag writes. [Write path](../../src-tauri/src/tags.rs#L26)                                                                                                                                                                                                                                                                                                                                                                                 |
| `torrent`       | `utils` temporary-directory setup. [Hidden directory](../../src-tauri/src/torrent/download.rs#L1153)                                                                                                                                                                                                                                                                                                                                                                       |

The four other production candidates are unit-test dependencies. cargo-modules already reports
`download → tags` and `source_tag → tags` in its unit-test graph. `scan → tags` and
`torrent → platforms` were SCIP-only in that configuration. The latter reaches the platform
implementation through the metadata re-export. [Download test import](../../src-tauri/src/download/post_processor.rs#L214) ·
[Source-tag test import](../../src-tauri/src/source_tag.rs#L411) · [Scan test call](../../src-tauri/src/scan.rs#L717) ·
[Torrent test call](../../src-tauri/src/torrent/matcher.rs#L1748)

The duplicate `RE` symbols have ambiguous definition sites but a single subsystem owner.
Generated definitions without a joinable occurrence and the inline test-module ownership
difference remain coverage gaps. They do not support adding or removing baseline exceptions.

After the import correction, both extractors reported `library_index → search` in both views.
The local Cargo wrapper also affected the comparison. Disabling sccache made cargo-modules
emit the confirmed `preview → db` edge from the
[mixed-playback command signature](../../src-tauri/src/preview/commands.rs#L318) in both views.
That edge did not change the protected baseline comparison.

### Local timing

The first complete Blacktape runs took 89.6 seconds for production and 98.2 seconds for unit
tests, including Cargo setup and proc macros on a machine with existing Cargo artifacts.
Repeats with the Cargo artifacts retained took 79.2 and 89.1 seconds, respectively. The fixture
runs took 6.0–7.7 seconds. In the completed Blacktape comparison, cargo-modules took
1.5–2.3 seconds per mode and SCIP decoding and edge projection took 0.6–1.0 seconds. These are local
wall times, not CI runner measurements.

### Adoption

Keep this as an optional diagnostic. It adds actionable evidence for real source dependencies,
but its inactive-item false positives and missing expansion-only edges make it unsuitable for
merge enforcement. Configuration provenance and coverage would need to be verified at the
extractor before any comparison could update the legacy baseline.
