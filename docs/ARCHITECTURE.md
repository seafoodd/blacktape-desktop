# Blacktape architecture

Blacktape is a Tauri desktop music player. The React and TypeScript frontend renders the library, search, player, and
download views. Zustand stores manage frontend state. Rust owns playback, filesystem operations, the local SQLite
database, platform integration, and download execution.

The frontend enters through [`src/main.tsx`](../src/main.tsx) and [`App.tsx`](../src/App.tsx). The Rust application is
wired in [`src-tauri/src/lib.rs`](../src-tauri/src/lib.rs), which initializes the player and database and starts the
download worker. The webview sends commands via Tauri `invoke` and subscribes to events for state changes that happen in
Rust.

## Architecture policy

This guide describes implementation and navigation. Use [AGENTS.md](../AGENTS.md) for mandatory repository
instructions, [architecture rules](architecture/RULES.md) for structural
decisions, [dependency policy](architecture/DEPENDENCIES.md) for boundaries and verification,
and [decisions](architecture/DECISIONS.md) for accepted ownership and migration status. Read the
relevant [regression rules](agents/REGRESSION_RULES.md) before changing an affected subsystem. Historical plans and
implementation logs are not active instructions.

## Where to start

| Area                                  | Frontend entry points                                                                                                                                                            | Rust ownership                                                                                                                                                                               |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Playback and queue                    | [Player feature](../src/features/player), [audio store](../src/shared/store/audioStore.ts), [bridge wrappers](../src/shared/lib/audio.ts)                                        | [Audio commands](../src-tauri/src/audio/commands.rs), [player](../src-tauri/src/audio/player.rs), [queue operations](../src-tauri/src/audio/queue_ops.rs)                                    |
| Remote track playback                 | [Stream store](../src/features/preview/model/streamStore.ts), [player feature](../src/features/player)                                                                           | [Preview commands](../src-tauri/src/preview/commands.rs), [stream resolution](../src-tauri/src/preview/resolve.rs), [HTTP and segmented sources](../src-tauri/src/preview)                   |
| Local library                         | [Library feature](../src/features/library), [library store](../src/shared/store/libraryStore.ts), [artist albums page](../src/pages/artist-albums/ArtistAlbums.tsx)              | [Scanner](../src-tauri/src/scan.rs), [database](../src-tauri/src/db/db.rs), [schema and migrations](../src-tauri/src/db/schema.rs)                                                           |
| Search                                | [Search feature](../src/features/search), [results store](../src/features/search/model/searchPageStore.ts), [results page](../src/pages/search-results)                          | [Suggestions](../src-tauri/src/search/mod.rs), [full search](../src-tauri/src/search/full.rs), [platform adapters](../src-tauri/src/platforms)                                               |
| Release previews and library matching | [Album preview store](../src/features/album-preview/model/albumPreviewStore.ts), [library index store](../src/shared/store/libraryIndexStore.ts)                                 | [Canonical metadata](../src-tauri/src/metadata), [platform album previews](../src-tauri/src/download/album_preview.rs), [library index commands](../src-tauri/src/library_index/commands.rs) |
| Downloads                             | [Download store](../src/shared/store/downloadStore.ts), [event helpers](../src/shared/store/downloadEvents.ts), [torrent inspection feature](../src/features/torrent-inspection) | [Task registry and worker](../src-tauri/src/download/queue.rs), [download orchestrator](../src-tauri/src/download/orchestrator.rs), [torrent subsystem](../src-tauri/src/torrent)            |
| Playlists, favorites, and trash       | [Playlist store](../src/shared/store/playlistStore.ts), [favorites feature](../src/features/favorites), [trash page](../src/pages/trash)                                         | [Playlist commands](../src-tauri/src/playlists), [favorite commands](../src-tauri/src/favorites), [trash operations](../src-tauri/src/trash.rs)                                              |
| Windows and navigation                | [Main layout](../src/layouts/MainLayout.tsx), [navigation store](../src/features/navigation/model/navigationStore.ts), [settings window](../src/layouts/settingsWindow.ts)       | [Window configuration](../src-tauri/tauri.conf.json), [window effects](../src-tauri/src/window_effects.rs)                                                                                   |
| Accounts and app updates              | [Accounts feature](../src/features/accounts), [update store](../src/features/updater/model/updateStore.ts)                                                                       | [Auth](../src-tauri/src/auth), [RuTracker](../src-tauri/src/torrent/rutracker.rs), [updater capability](../src-tauri/capabilities/updater.json)                                              |

## Cross-layer flows

### Playback

The frontend sends a queue and starting index through the `start_playback` command. The Rust `AudioPlayer` owns the live
queue and playback state. Its `player-state` event updates the frontend audio store. Start in [
`audio/commands.rs`](../src-tauri/src/audio/commands.rs) for command behavior and [
`audioStore.test.ts`](../src/shared/store/audioStore.test.ts) for the frontend state contract.

### Library scan and artist navigation

`scan_music` connects the filesystem and tag scanner to the library database. SQLite stores the library index and app
settings in `blacktape.db`. The library folder contains the audio files. To change stored data, inspect the schema
migrations and the database queries that read older rows.

On startup, [database initialization](../src-tauri/src/db/db.rs) backfills older song slugs from the stored metadata.
The pass reads songs in batches and commits the derived slugs and its completion flag together. A failed pass retries
on the next startup. Existing file paths and album links keep their identity.

Artist navigation sets the selected tab and calls `refreshAlbums` in the library store. That action calls the
`get_artist_albums` command and guards the response against later navigation or refreshes. The page can show an empty
album list after the active request succeeds. Follow [
`libraryStore.artistRefresh.test.ts`](../src/shared/store/libraryStore.artistRefresh.test.ts) for the stale response and
retry behavior.

### Search and release selection

The library store handles suggestion search. The full search page uses `searchPageStore` to fetch track, album, and
artist sections with independent cursors. Its [bridge helper](../src/shared/lib/search/searchFull.ts) calls Rust
`search_full`. The store handles source progress, partial results, and retries. Use [
`searchPageStore.partial.test.ts`](../src/features/search/model/searchPageStore.partial.test.ts) and [
`searchPageStore.paginationRetry.test.ts`](../src/features/search/model/searchPageStore.paginationRetry.test.ts) when
changing those paths.

Rust search suggestions and refreshed library previews share the [TTL cache](../src-tauri/src/infra/cache.rs).
The cache uses only the Rust standard library, and each consumer sets its own expiration policy.

Rust search owns dropdown and page dispatch, page cursors, ranking, and the treatment of partial results. Platform
adapters own individual request and result contracts, provider paging, artist profiles, and YouTube's transport
fallback. Search, MusicBrainz, resolver, and torrent matching share the [text normalizer](../src-tauri/src/infra/text.rs).
See [A004](architecture/DECISIONS.md#a004--provider-search-contracts-belong-outside-orchestration).

Canonical release metadata, platform previews, and local album identity serve different parts of the flow. The
[Choose version modal](../src/features/library/ui/ChooseVersionModal.tsx) browses source candidates and previews
editions by
disc before saving the selected link. Keep the exact destination artist and title when filling gaps in the library.
For a MusicBrainz release-group download, save the
resolved edition UUID in the album link when one is available. Map preview rows to the pinned edition's track indices
when constructing a selection. Read
the [album preview tests](../src/features/album-preview/model/albumPreviewStore.test.ts) and
the [download start tests](../src/shared/store/downloadStore.startDownload.test.ts) for examples of the frontend
contracts.

### Download and library save

The frontend submits `download` from the download store. Rust queues it and records task and track state in
`TaskRegistry`. The worker dispatches transfer and post-processing. The save path moves the media into place and writes
the library row before emitting `download-track-saved`. Final task events include track outcomes. A transfer can reach
100% while the library save is still pending or fails.

The [download post-processor](../src-tauri/src/download/post_processor.rs) decodes metadata once and uses it for tags,
filenames, canonical slugs, and embedded cover lookup.

On startup the frontend subscribes to download events, loads the active-task snapshot, and replays events buffered
during the snapshot. Changes to event names, payloads, or ordering affect normal operation and recovery. Follow
the [recovery test](../src/shared/store/downloadStore.recovery.test.ts), [outcome test](../src/shared/store/downloadStore.downloadOutcome.test.ts),
and [save event test](../src/shared/store/downloadStore.trackSaved.test.ts).

## Working in the codebase

- Use [AGENTS.md](../AGENTS.md) for repository rules, security constraints, and verification commands. Keep code used by
  one page or feature with that page or feature, and use the `@/` alias with explicit file extensions for frontend
  imports.
- Follow a focused store and its colocated tests for UI state changes.
  The [album preview store](../src/features/album-preview/model/albumPreviewStore.ts)
  and [its tests](../src/features/album-preview/model/albumPreviewStore.test.ts) are starting points for feature-scoped
  state.
- For a Tauri contract change, search for the command or event name across both languages. Check the Rust definition and
  registration, TypeScript consumers and payload types, and [capabilities](../src-tauri/capabilities). See
  the [capabilities test](../src-tauri/capabilities/default.test.ts) for existing permission coverage.
- For a Zustand action change, search for method calls as well as imports. A component may select the action by name,
  and other stores can call it through `getState()`.
