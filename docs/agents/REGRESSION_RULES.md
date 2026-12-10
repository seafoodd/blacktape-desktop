# Subsystem regression rules

Read the sections relevant to the task, including affected consumers. These constraints preserve known application
behavior. Add a regression test that fails without each bug fix; record a new rule here when the lesson generalizes to
future work. Keep repository-wide security, process safety and architecture policy in their owning documents rather than
duplicating them here. Use [ARCHITECTURE.md](../ARCHITECTURE.md) to locate current implementation and tests.

## RuTracker and account navigation

- Bound and make cancellable every automatic RuTracker wait. Give the manual browser login exclusive control of
  navigation until it ends; background requests must not replace the login form or CAPTCHA.
- Account for page-loading time separately from human interaction. Distinguish explicit server errors, connectivity
  failures and timeouts.

## Library identity, canonical releases and torrent selection

- Keep local library album identity separate from remote release metadata. When filling missing tracks, preserve the
  exact destination artist and title.
- Use pinned-edition track indices for canonical releases. Map platform-preview rows to the correct edition indices
  because preview rows may be skipped. For a MusicBrainz release-group download, preserve the resolved edition UUID in
  the saved album link when available (see the implementation guide).
- Treat a shared torrent URL as the identity of a swarm, not as the identity of an individual selected or owned track.
- Use the same decoded metadata for download tags, filenames, canonical slugs and embedded cover keys. Rebuild legacy
  slugs from stored metadata while preserving existing song paths and album link keys.

## Artist navigation and library UI

- Route every artist album refresh through the same guarded store action as navigation. Show the empty-album state only
  after the active request succeeds. Reject stale responses from previous navigation or refreshes.
- Use React keys that distinguish exact stored library album identities. Case-folded search/matching keys can collide
  for separately stored albums.

## Download task identity, cancellation and outcomes

- Keep a download visible and retryable when its cancellation command fails. When matching a download control to a URL,
  prefer a running task over completed history.
- Treat transfer progress and persistence as distinct stages. A transfer reaching 100% is complete only after its
  library save succeeds. Derive task success from confirmed saves; preserve individual track failures in the frontend.
- Subscribe to download events before loading the active-task snapshot. Buffer events during recovery and replay them
  after the snapshot so final outcomes cannot be missed.

## Provider requests, search and caching

- Cache platform search or release candidates only after all requested sources succeed. Keep incomplete results visible
  and retryable; do not treat partial data as a complete cached response.
- Keep platform dispatch futures small. Pin large request futures on the heap before adding cache, progress and deadline
  wrappers. Verify debug builds on Tokio worker stacks as well as relevant unit tests.
- Apply the network and secret-handling requirements in [AGENTS.md](../../AGENTS.md), including URL/redirect validation,
  bounds and the exact SoundCloud client-ID origin restriction.

## Torrent fixtures

Use private torrent metadata and loopback-only discovery for integration fixtures. Keep public trackers and DHT out of
test swarms; external or other test clients can be mistaken for seeders and prevent retry coverage. This reinforces the
mandatory test isolation rule in AGENTS.md.

## Hover controls and browser interaction

When replacing progress text with a hover action, keep their centers aligned. Prevent the hidden text from intercepting
pointer events. Verify the actual hover target and click in a browser rather than relying only on opacity or rendered
markup.
