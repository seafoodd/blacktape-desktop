# Dependency policy

This file defines dependency restrictions and the verification procedure. It is not a complete allowlist of existing
dependencies. [DECISIONS.md](DECISIONS.md) records ownership decisions; [RULES.md](RULES.md) explains how to make new
ones. The target is an acyclic graph of independently meaningful subsystems, not an acyclic graph of every Rust symbol.

## Established boundaries

The notation `A -> B` means A uses B, not that A owns or invokes B at runtime.

| Boundary                    | Policy                                                                                                                                                    | Status                                                                               |
|-----------------------------|-----------------------------------------------------------------------------------------------------------------------------------------------------------|--------------------------------------------------------------------------------------|
| Root `types`                | No dependency on feature modules; keep foundational music types independent.                                                                              | Established; no outgoing internal module edge reported after the playback type move. |
| `infra`                     | Depend only on generic infrastructure, the standard library and appropriate external libraries; no feature or domain dependencies.                        | Established; the cache extraction is implemented in the supplied diff.               |
| `search -> library_index`   | Do not restore this dependency. Use `infra::cache` for generic caching. A future requirement for library-aware search needs an explicit ownership review. | Established; absence of this direction verified by the user.                         |
| `library_index -> search`   | Existing use is permitted for now, subject to the general dependency rules.                                                                               | Not a permanent unrestricted allowlist.                                              |
| `platforms -> search`       | Remove the reverse dependency on search orchestration. Keep provider-facing contracts with their appropriate owner.                                       | Accepted direction for the target architecture; migration proposed, not verified.    |
| `audio -> discord_presence` | Move optional integration coupling outside core playback.                                                                                                 | Target boundary; legacy coupling still needs investigation.                          |

For established restrictions, a violation blocks new work unless the user explicitly authorizes an architectural policy
change. For target boundaries with existing violations, remove them incrementally and do not expand the existing
coupling. Do not assume that a direction absent from this table is automatically allowed.

## Legacy debt (historical, not a machine baseline)

The supplied original `dependencies.dot` and `dependencies-full.dot` snapshots agree on 27 top-level Rust modules, 65
distinct directed relationships between them, ten bidirectional pairs and one strongly connected group containing 13
top-level modules. These are historical measurements; the graphs predate the two user-verified fixes. The following
original pairs are a migration inventory, not a current list of all cycles:

| Original pair                | Status                                                                          |
|------------------------------|---------------------------------------------------------------------------------|
| `types` / `audio`            | Reverse edge removed; user verified root `types` has no detected outgoing edge. |
| `search` / `library_index`   | Reverse edge removed; user verified no `search -> library_index` edge.          |
| `search` / `platforms`       | Provider contract migration proposed; verify current source.                    |
| `download` / `resolver`      | Investigate.                                                                    |
| `download` / `torrent`       | Investigate.                                                                    |
| `metadata` / `platforms`     | Investigate.                                                                    |
| `download` / `metadata`      | Investigate.                                                                    |
| `download` / `platforms`     | Investigate.                                                                    |
| `download` / `library_index` | Investigate.                                                                    |
| `audio` / `discord_presence` | Investigate.                                                                    |

Removing a bidirectional pair does not prove that all indirect cycles involving those modules are gone. Regenerate the
graph from the current checkout before making another structural change. Do not use the historical counts or pairs as an
accepted baseline.

## Required verification until a checker exists

Run from `src-tauri`, before and after an architectural change, with the same toolchain, target, features and
cargo-modules version. Save generated graphs in a scratch directory or outside tracked source files. For example, in
PowerShell:

```powershell
cargo modules dependencies --lib --no-externs --no-sysroot | Set-Content -Encoding utf8 dependencies-before.dot
# Perform the focused structural change.
cargo modules dependencies --lib --no-externs --no-sysroot | Set-Content -Encoding utf8 dependencies-after.dot
```

Check that cargo-modules succeeded and that each DOT file is complete before analyzing it. The full graph is preferred
because filtering out symbols can conceal details. A reduced graph is useful for navigation, not a substitute for
verification.

Analyze the DOT graphs with a parser or a script that handles their actual syntax. Use `uses` edges, not `owns` edges;
deduplicate identical relationships. Identify top-level module declarations from the graph and map each symbol to its
owning top-level module. Exclude same-subsystem edges from the top-level cycle check. Handle crate-root composition
symbols separately; review root-to-feature and feature-to-root coupling explicitly rather than silently discarding it or
treating containment as a cycle. When symbol IDs are ambiguous or unsupported, report the limitation and inspect the
relevant source. For a separately documented internal boundary, perform the equivalent check at that boundary.

Calculate strongly connected components (SCCs). A top-level component of two or more vertices is a cyclic group. An edge
is cyclic when its endpoints belong to the same cyclic group. Record the cyclic edges and group membership before and
after. The change passes the cycle check only if:

- No previously noncyclic edge becomes cyclic and no new cyclic edge appears.
- No existing cyclic group gains members or merges with another group.
- No established forbidden direction is introduced or restored.
- The edges the task intended to eliminate are absent, and relevant runtime coupling has also been addressed.

An ordinary new acyclic edge can be allowed when ownership and direction are appropriate. A planned module rename or
split requires an explicit old-to-new mapping for comparison; ambiguous comparisons must be resolved from source or
escalated. Do not manipulate grouping or rename modules solely to make a check pass.

Analyze production and test dependencies separately. Cover relevant platform-specific and feature-gated code; a graph
for the default target is evidence only for that configuration. Inspect source for unrepresented configurations, macros,
re-exports and runtime/event dependencies. Run the repository's required compilation, formatting and test checks. Report
configuration coverage, missing tools, incomplete output, and any manual checks. A static graph is not proof of complete
architectural independence.

## Planned automated enforcement (not implemented here)

Build a reproducible architecture check using the full dependency graph and the above boundary definitions. Start with a
fresh, reviewed baseline from the actual repository. Record toolchain, cargo-modules version, target and features.
Represent each existing cyclic directed edge and forbidden-direction exception explicitly. Keep the baseline versioned,
not regenerated as an unconditional part of CI.

The checker must fail for newly cyclic edges, expanded/merged SCCs, newly forbidden edges, restored violations, graph
extraction/parsing failures, and invalid or unapproved baseline changes. A clean result must not depend on a partial
graph. Removing an existing violation is allowed; remove its exception so it cannot return. A baseline change that adds
an exception or relaxes a boundary requires explicit user approval and review. Legitimate renames require a reviewed
mapping; do not blindly whitelist a renamed module. Compare against the protected base policy in CI so a PR cannot
silently approve its own new exceptions. The exact tooling and CI integration remain to be designed and tested.

Until the checker exists, use the manual procedure above. Do not claim an architecture check was run by citing a
hypothetical command or tool.
