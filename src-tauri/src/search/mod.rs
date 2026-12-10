use crate::infra::text::normalize;
use crate::platforms::search_types::{ItemType, SearchSuggestion};
use crate::types::Platform;
use std::collections::HashSet;
use std::error::Error;
use std::time::Duration;
use tokio::task::JoinSet;

pub struct SourceResults {
    pub items: Vec<SearchSuggestion>,
    pub complete: bool,
}

impl SourceResults {
    pub fn complete(items: Vec<SearchSuggestion>) -> Self {
        Self {
            items,
            complete: true,
        }
    }
}

// Keep requests on the heap: progress/cache/deadline wrappers otherwise multiply
// large platform future states on Tokio worker stacks in debug builds.
pub(crate) async fn search_dropdown(
    platform: Platform,
    query: &str,
) -> Result<SourceResults, String> {
    match platform {
        Platform::Youtube => Box::pin(crate::platforms::youtube::search_with_fallback(query))
            .await
            .map(SourceResults::complete)
            .map_err(|error| error.to_string()),
        Platform::Bandcamp => Box::pin(crate::platforms::bandcamp::search::search(query))
            .await
            .map(SourceResults::complete)
            .map_err(|error| error.to_string()),
        Platform::Soundcloud => {
            Box::pin(crate::platforms::soundcloud::search::search_outcome(query))
                .await
                .map(|(items, complete)| SourceResults { items, complete })
                .map_err(|error| error.to_string())
        }
        Platform::Local => Err("Local files cannot be searched remotely".into()),
    }
}

#[cfg(test)]
mod dispatch_tests;

pub(crate) mod cache;
#[cfg(test)]
mod cache_tests;

pub mod full;
pub mod progress;
pub mod ranking;
#[cfg(test)]
mod simulation_tests;

type SearchResult = Result<Vec<SearchSuggestion>, Box<dyn Error + Send + Sync>>;

/// Shorter queries are not sent to MusicBrainz from the search dropdown: they are mostly half-typed words.
const MUSICBRAINZ_MIN_QUERY_CHARS: usize = 3;

pub fn is_long_enough_for_musicbrainz(query: &str) -> bool {
    query.trim().chars().count() >= MUSICBRAINZ_MIN_QUERY_CHARS
}

/// Publishes accumulated suggestions as sources finish, including MusicBrainz when it answers first.
pub async fn collect_suggestions(
    mut fast: JoinSet<SearchResult>,
    mut slow: JoinSet<Vec<SearchSuggestion>>,
    mut on_partial: impl FnMut(&[SearchSuggestion]),
) -> Vec<SearchSuggestion> {
    let mut found = Vec::new();
    while !fast.is_empty() || !slow.is_empty() {
        let before = found.len();
        tokio::select! {
            Some(result) = fast.join_next(), if !fast.is_empty() => {
                match result {
                    Ok(Ok(results)) => found.extend(results),
                    Ok(Err(error)) => tracing::warn!("Platform search error: {error}"),
                    Err(error) => tracing::error!("Search task join failed: {error}"),
                }
            }
            Some(result) = slow.join_next(), if !slow.is_empty() => {
                match result {
                    Ok(results) => found.extend(results),
                    Err(error) => tracing::error!("Search task join failed: {error}"),
                }
            }
        }
        if found.len() > before && (!fast.is_empty() || !slow.is_empty()) {
            on_partial(&found);
        }
    }
    found
}

#[cfg(test)]
#[path = "partial_tests.rs"]
mod partial_tests;

/// Fetches canonical album releases from MusicBrainz `release-group` API (under a strict timeout),
/// preferring primary studio albums and high-edition canonical entries, deduplicating `(artist, title)`
/// pairs, and converting them into `SearchSuggestion` items prefixed with `canonical:rg:<mbid>`.
pub async fn fetch_canonical_album_suggestions_result(
    client: &crate::metadata::MusicBrainzClient,
    query: &str,
    platform: Platform,
    limit: usize,
    timeout: Duration,
) -> Result<Vec<SearchSuggestion>, String> {
    let answer = tokio::time::timeout(timeout, client.search_release_groups(query))
        .await
        .unwrap_or_else(|_| {
            Err(format!(
                "MusicBrainz request timed out after {}s. Please try again.",
                timeout.as_secs()
            ))
        });
    let mut groups = match answer {
        Ok(groups) => groups,
        Err(error) => client.saved_release_groups(query).await.ok_or(error)?,
    };
    groups.retain(|rg| !crate::platforms::musicbrainz::is_bootleg_only_group(&rg.releases));
    // Prefer full studio Albums over EPs over Singles, no secondary types, and high release counts.
    groups.sort_by(|a, b| {
        let primary_rank = |p: Option<&str>| match p {
            Some(s) if s.eq_ignore_ascii_case("Album") => 2u8,
            Some(s) if s.eq_ignore_ascii_case("EP") => 1u8,
            _ => 0u8,
        };
        let a_primary = a.secondary_types.is_empty();
        let b_primary = b.secondary_types.is_empty();
        let a_type = primary_rank(a.primary_type.as_deref());
        let b_type = primary_rank(b.primary_type.as_deref());
        let a_weight = a.score.unwrap_or(0) + (a.count.unwrap_or(0).min(25) * 3);
        let b_weight = b.score.unwrap_or(0) + (b.count.unwrap_or(0).min(25) * 3);
        b_primary
            .cmp(&a_primary)
            .then_with(|| b_type.cmp(&a_type))
            .then_with(|| b_weight.cmp(&a_weight))
            .then_with(|| b.count.unwrap_or(0).cmp(&a.count.unwrap_or(0)))
    });
    let has_album_or_ep = groups.iter().any(|rg| {
        rg.primary_type
            .as_deref()
            .is_some_and(|p| p.eq_ignore_ascii_case("Album") || p.eq_ignore_ascii_case("EP"))
    });
    let mut deduped = Vec::new();
    let mut seen = HashSet::new();
    for rg in groups {
        let count = rg.count.unwrap_or(0);
        let is_single = rg
            .primary_type
            .as_deref()
            .is_some_and(|p| p.eq_ignore_ascii_case("Single"));
        // Singles with only 1 edition are tracks, not multi-source studio albums: skip them when
        // actual Albums/EPs exist so they never hijack top Album slots (e.g. "plastic death").
        if is_single && count < 2 && has_album_or_ep {
            continue;
        }
        let is_primary_studio = rg.secondary_types.is_empty()
            && rg.primary_type.as_deref().map_or(true, |p| {
                p.eq_ignore_ascii_case("Album") || p.eq_ignore_ascii_case("EP")
            });
        let summary = rg.into_canonical_summary();
        if summary.title.trim().is_empty() || summary.artist.trim().is_empty() {
            continue;
        }
        let key = (normalize(&summary.artist), normalize(&summary.title));
        if !key.0.is_empty() && !key.1.is_empty() && !seen.insert(key) {
            continue;
        }
        // Encode edition prominence into internal view_count proxy (not displayed in UI) so
        // widely released studio albums (>= 3 editions) defeat 1-edition homonyms and compilations.
        let prominence_proxy = if count >= 3 && is_primary_studio {
            Some((count as u64).saturating_mul(25_000))
        } else if count >= 2 {
            Some((count as u64).saturating_mul(2_000))
        } else {
            None
        };
        deduped.push(SearchSuggestion {
            item_type: ItemType::Album,
            name: summary.title,
            band_name: summary.artist,
            album_name: None,
            item_url_path: format!("canonical:{}", summary.id),
            img: summary.cover_url.unwrap_or_default(),
            subscriber_count: None,
            audience_kind: None,
            album_url: None,
            view_count: prominence_proxy,
            year: summary.year.map(|y| y as i32),
            duration: None,
            platform,
        });
        if deduped.len() >= limit {
            break;
        }
    }
    Ok(deduped)
}

#[cfg(test)]
pub async fn fetch_canonical_album_suggestions(
    query: &str,
    cache_dir: Option<std::path::PathBuf>,
    platform: Platform,
    limit: usize,
    timeout: Duration,
) -> Vec<SearchSuggestion> {
    let client = crate::metadata::MusicBrainzClient::new(cache_dir);
    fetch_canonical_album_suggestions_result(&client, query, platform, limit, timeout)
        .await
        .unwrap_or_default()
}

#[cfg(test)]
mod collect_suggestions_tests {
    use super::*;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::{Arc, Mutex};
    use tokio::sync::oneshot;

    fn suggestion(item_type: ItemType, name: &str) -> SearchSuggestion {
        SearchSuggestion {
            item_type,
            name: name.to_string(),
            band_name: "Artist".to_string(),
            album_name: None,
            item_url_path: String::new(),
            img: String::new(),
            subscriber_count: None,
            audience_kind: None,
            album_url: None,
            view_count: None,
            year: None,
            duration: None,
            platform: Platform::Youtube,
        }
    }

    #[test]
    fn musicbrainz_needs_three_characters_after_trim() {
        assert!(!is_long_enough_for_musicbrainz("ab"));
        assert!(!is_long_enough_for_musicbrainz("  ab  "));
        assert!(is_long_enough_for_musicbrainz("abc"));
        assert!(is_long_enough_for_musicbrainz("мир"));
        assert!(!is_long_enough_for_musicbrainz("ок"));
    }

    #[tokio::test]
    async fn partial_callback_runs_while_slow_source_is_pending() {
        let (release_slow, slow_waits) = oneshot::channel::<()>();
        let mut release_slow = Some(release_slow);
        let mut fast: JoinSet<SearchResult> = JoinSet::new();
        fast.spawn(async { Ok(vec![suggestion(ItemType::Track, "Fast")]) });
        let mut slow: JoinSet<Vec<SearchSuggestion>> = JoinSet::new();
        slow.spawn(async move {
            // Only finishes once on_partial has run, so the callback is guaranteed to see it pending.
            slow_waits
                .await
                .expect("on_partial must release the slow source");
            vec![suggestion(ItemType::Album, "Slow")]
        });

        let partial_names = Arc::new(Mutex::new(Vec::new()));
        let partial_names_in_callback = partial_names.clone();
        let found = collect_suggestions(fast, slow, move |partial| {
            *partial_names_in_callback.lock().unwrap() =
                partial.iter().map(|s| s.name.clone()).collect::<Vec<_>>();
            let _ = release_slow
                .take()
                .expect("callback should run once")
                .send(());
        })
        .await;

        assert_eq!(*partial_names.lock().unwrap(), vec!["Fast".to_string()]);
        let mut names: Vec<&str> = found.iter().map(|s| s.name.as_str()).collect();
        names.sort_unstable();
        assert_eq!(names, vec!["Fast", "Slow"]);
    }

    #[tokio::test]
    async fn partial_callback_not_called_without_slow_source() {
        let mut fast: JoinSet<SearchResult> = JoinSet::new();
        fast.spawn(async { Ok(vec![suggestion(ItemType::Track, "Fast")]) });
        let slow: JoinSet<Vec<SearchSuggestion>> = JoinSet::new();
        let called = Arc::new(AtomicBool::new(false));
        let called_in_callback = called.clone();

        let found = collect_suggestions(fast, slow, move |_| {
            called_in_callback.store(true, Ordering::SeqCst);
        })
        .await;

        assert!(!called.load(Ordering::SeqCst));
        assert_eq!(found.len(), 1);
    }

    #[tokio::test]
    async fn partial_callback_not_called_when_all_sources_return_nothing() {
        let mut fast: JoinSet<SearchResult> = JoinSet::new();
        fast.spawn(async { Ok(vec![]) });
        fast.spawn(async { Err("fast source down".into()) });
        let mut slow: JoinSet<Vec<SearchSuggestion>> = JoinSet::new();
        slow.spawn(async { Vec::new() });
        let called = Arc::new(AtomicBool::new(false));
        let called_in_callback = called.clone();

        let found = collect_suggestions(fast, slow, move |_| {
            called_in_callback.store(true, Ordering::SeqCst);
        })
        .await;

        assert!(!called.load(Ordering::SeqCst));
        assert!(found.is_empty());
    }

    #[tokio::test]
    async fn failing_fast_source_keeps_results_of_other_sources() {
        let mut fast: JoinSet<SearchResult> = JoinSet::new();
        fast.spawn(async { Err("boom".into()) });
        fast.spawn(async { Ok(vec![suggestion(ItemType::Artist, "Survivor")]) });
        let slow: JoinSet<Vec<SearchSuggestion>> = JoinSet::new();

        let found = collect_suggestions(fast, slow, |_| {}).await;

        assert_eq!(found.len(), 1);
        assert_eq!(found[0].name, "Survivor");
    }
}
