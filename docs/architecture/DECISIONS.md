# Architecture decisions

Keep this record concise and factual. Record accepted choices, their rationale and verification evidence. Label
unimplemented or unverified proposals explicitly. Update entries when a migration is confirmed or a later decision
supersedes them; retain enough history to explain the change. The current implementation guide
remains [ARCHITECTURE.md](../ARCHITECTURE.md).

## A001 — Feature-oriented modular monolith

**Status:** Accepted policy.

Organize Rust and frontend code by coherent responsibilities. Use intentional interfaces, narrow visibility and an
acyclic subsystem dependency graph. Prefer concrete implementations and direct dependencies in the correct direction.
Avoid unnecessary layers, crates and dependency inversion. Existing cycles are legacy debt and will be resolved
incrementally rather than by an unrestricted rewrite.

**Rationale:** Clear ownership and predictable navigation are more important than superficial directory uniformity or a
particular architectural pattern.

## A002 — Playback types belong to audio

**Status:** Implemented and dependency direction verified by the user; application tests are not independently verified
here.

Move `PlayerState` from root `types.rs` and `RepeatMode` from `audio/player.rs` into `audio/types.rs`. Keep their
definitions and serialization unchanged. Expose them through the audio boundary as needed. Root `types.rs` retains
general music types for now and must not import audio or other features.

**Rationale:** The two types represent playback state, not foundational music concepts. The original `types -> audio`
edge came from `PlayerState` referencing `RepeatMode`. Moving both to their owner avoids making the global module depend
on playback implementation.

**Evidence:** After the change, the user ran
`cargo modules dependencies --lib --no-externs --no-sysroot --no-fns --no-traits --no-types` and found no outgoing edge
from root `types` using `Select-String`.

**Deferred:** Do not move `Playlist`, `ArtistSummary`, `DownloadType` or remaining root types until their semantics and
consumers have been reviewed.

## A003 — Generic TTL caching belongs to infrastructure

**Status:** Implemented in the supplied diff and dependency direction verified by the user; application tests are not
independently verified here.

Own `TtlCache<V>` in `infra/cache.rs`. Keep its implementation and expiration tests together; expose it within the crate
only. Search and library indexing import the cache from `infra`, not each other. Each consumer retains its own TTL
policy. Preserve expiry from insertion, time injection, replacement and pruning behavior.

**Rationale:** The cache uses only standard-library collections and time types; it has no library-specific behavior. The
original ownership forced search to depend on library indexing for generic infrastructure.

**Evidence:** The supplied diff moves the implementation and cache tests, introduces `infra`, and updates consumers.
After the change, the user regenerated the reduced module graph and reported an empty search for
`search -> library_index` edges.

## A004 — Provider search contracts belong outside orchestration

**Status:** Implemented. The production and unit-test Windows dependency graphs have no `platforms -> search` edge.
The remaining indirect cycle through `library_index -> search -> platforms` is recorded in both configurations.

`platforms/search_types.rs` owns `ItemType`, `SearchSuggestion`, `SearchKind` and `ArtistProfile`. Platform adapters
implement provider requests, parsing and artist-profile dispatch. YouTube owns the fallback between its fast and legacy
search transports. SoundCloud reports whether its dropdown requests all succeeded.

`search` owns dropdown and page dispatch, source completeness and cache eligibility, request budgets, ranking,
aggregation and progress. `SearchCursor`, `Fetched`, `PlatformWarning`, `PlatformCopy`, `FullSearchPage` and
`SourceResults` are search contracts. The serialized IPC shapes are preserved.

`infra::text` owns the text normalization used for comparisons in search, MusicBrainz, resolver and torrent code. Each
consumer owns its matching and ranking rules.

## A005 — Enforce architectural invariants mechanically

**Status:** Implemented for the Windows backend library and its unit-test configuration.

CI checks dependency cycles and forbidden directions against the recorded legacy baseline. Remove exception entries as
migrations land. Semantic ownership, runtime coupling and uncovered configurations still require source review.

**Rationale:** Instructions guide decisions but cannot guarantee compliance. Compile-time visibility, tests and a CI
gate provide stronger enforcement for mechanically detectable requirements. See [DEPENDENCIES.md](DEPENDENCIES.md) for
the intended acceptance criteria.
