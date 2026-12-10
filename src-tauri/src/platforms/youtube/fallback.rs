use super::{search as youtube, search_fast as youtube_fast};
use crate::platforms::search_types::{ItemType, SearchSuggestion};
use std::error::Error;
use std::future::Future;
use std::time::Duration;

/// Time budget for the fast InnerTube path before the legacy rustypipe path takes over (D6).
const FAST_PATH_TIMEOUT: Duration = Duration::from_millis(3500);

type SearchResult = Result<Vec<SearchSuggestion>, Box<dyn Error + Send + Sync>>;

/// YouTube search with the fast InnerTube path first and the legacy rustypipe path as fallback (D6).
/// The fast path is given `FAST_PATH_TIMEOUT`; see `with_fallback` for the exact rules.
pub(crate) async fn search_with_fallback(query: &str) -> SearchResult {
    with_fallback(
        Box::pin(youtube_fast::search(query)),
        Box::pin(youtube::search(query)),
        FAST_PATH_TIMEOUT,
    )
    .await
    .map_err(|e| friendly_youtube_search_error(e.as_ref()).into())
}

/// Converts raw transport/rate-limit errors from YouTube search into user-facing messages
/// without leaking internal InnerTube endpoint URLs.
fn friendly_youtube_search_error(err: &(dyn Error + Send + Sync + 'static)) -> String {
    if err
        .downcast_ref::<youtube_fast::RateLimitedError>()
        .is_some()
    {
        return err.to_string();
    }
    let msg = err.to_string();
    let lower = msg.to_ascii_lowercase();
    if lower.contains("403")
        || lower.contains("429")
        || lower.contains("rate limit")
        || lower.contains("too many requests")
    {
        return "YouTube Music temporarily blocked search requests from this IP (rate limit). Try again later or switch VPN/network.".to_string();
    }
    if lower.contains("error sending request for url")
        || lower.contains("timed out")
        || lower.contains("timeout")
        || lower.contains("connection")
        || lower.contains("dns")
    {
        return "Couldn't reach YouTube Music (connection timed out or blocked). Try again or check your VPN/network.".to_string();
    }
    msg
}

/// Runs `fast` under `timeout`. Its result is returned as-is unless it is an error, a timeout, or
/// contains no Track/Album/Artist item (see `should_fallback`); then the reason is logged and `slow`
/// is awaited and its result returned unchanged. `slow` is not polled when `fast` succeeds.
async fn with_fallback<F, G>(fast: F, slow: G, timeout: Duration) -> SearchResult
where
    F: Future<Output = SearchResult>,
    G: Future<Output = SearchResult>,
{
    let reason = match tokio::time::timeout(timeout, fast).await {
        Ok(result) if !should_fallback(&result) => return result,
        Ok(Ok(_)) => "no track, album or artist results".to_string(),
        Ok(Err(e)) => format!("error: {e}"),
        Err(_) => format!("timeout after {} ms", timeout.as_millis()),
    };
    tracing::warn!("youtube_fast fallback: {reason}");
    slow.await
}

/// True when the fast path result is unusable: an error (other than an IP rate limit), or no item
/// that is a Track, Album or Artist (an empty list, or only `Unknown` items). Non-empty partial
/// results and rate-limit blocks are NOT fallback cases.
fn should_fallback(result: &SearchResult) -> bool {
    match result {
        Err(e) => e.downcast_ref::<youtube_fast::RateLimitedError>().is_none(),
        Ok(items) => !items.iter().any(|item| {
            matches!(
                item.item_type,
                ItemType::Track | ItemType::Album | ItemType::Artist
            )
        }),
    }
}

#[cfg(test)]
mod fallback_tests {
    use super::*;
    use crate::types::Platform;
    use std::mem::size_of_val;

    #[test]
    fn fallback_future_stays_within_tokio_stack_budget() {
        let future = search_with_fallback("future size fixture");
        let size = size_of_val(&future);
        assert!(
            size <= 4 * 1024,
            "YouTube fallback future is {size} bytes; limit is 4096 bytes"
        );
    }
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::Arc;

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

    fn ok_items(items: Vec<SearchSuggestion>) -> SearchResult {
        Ok(items)
    }

    fn err(msg: &str) -> SearchResult {
        Err(msg.into())
    }

    fn runtime() -> tokio::runtime::Runtime {
        tokio::runtime::Builder::new_current_thread()
            .enable_time()
            .build()
            .expect("runtime")
    }

    #[test]
    fn should_fallback_on_error() {
        assert!(should_fallback(&err("network down")));
    }

    #[test]
    fn should_fallback_on_empty_list() {
        assert!(should_fallback(&ok_items(vec![])));
    }

    #[test]
    fn should_fallback_when_only_unknown_items() {
        let items = vec![
            suggestion(ItemType::Unknown, "Video"),
            suggestion(ItemType::Unknown, "Playlist"),
        ];
        assert!(should_fallback(&ok_items(items)));
    }

    #[test]
    fn should_not_fallback_on_track_album_or_artist() {
        for t in [ItemType::Track, ItemType::Album, ItemType::Artist] {
            assert!(!should_fallback(&ok_items(vec![suggestion(t, "x")])));
        }
    }

    #[test]
    fn should_not_fallback_when_unknown_mixed_with_track() {
        let items = vec![
            suggestion(ItemType::Unknown, "Video"),
            suggestion(ItemType::Track, "One More Time"),
        ];
        assert!(!should_fallback(&ok_items(items)));
    }

    #[test]
    fn should_fallback_keeps_unicode_names_irrelevant() {
        // Name content must not influence the decision; only the item type does.
        assert!(should_fallback(&ok_items(vec![suggestion(
            ItemType::Unknown,
            "Сигур Рос 日本語 🎵"
        )])));
        assert!(!should_fallback(&ok_items(vec![suggestion(
            ItemType::Track,
            "Сигур Рос 日本語 🎵"
        )])));
    }

    #[test]
    fn fast_success_is_returned_and_fallback_not_polled() {
        let rt = runtime();
        let slow_polled = Arc::new(AtomicBool::new(false));
        let flag = slow_polled.clone();
        let result = rt.block_on(with_fallback(
            async { ok_items(vec![suggestion(ItemType::Track, "Fast")]) },
            async move {
                flag.store(true, Ordering::SeqCst);
                ok_items(vec![suggestion(ItemType::Track, "Slow")])
            },
            Duration::from_secs(1),
        ));
        let items = result.expect("fast result");
        assert_eq!(items.len(), 1);
        assert_eq!(items[0].name, "Fast");
        assert!(!slow_polled.load(Ordering::SeqCst));
    }

    #[test]
    fn fast_error_falls_back_to_slow() {
        let rt = runtime();
        let items = rt
            .block_on(with_fallback(
                async { err("fast broke") },
                async { ok_items(vec![suggestion(ItemType::Album, "Legacy")]) },
                Duration::from_secs(1),
            ))
            .expect("fallback result");
        assert_eq!(items[0].name, "Legacy");
    }

    #[test]
    fn fast_empty_falls_back_to_slow() {
        let rt = runtime();
        let items = rt
            .block_on(with_fallback(
                async { ok_items(vec![]) },
                async { ok_items(vec![suggestion(ItemType::Artist, "Legacy")]) },
                Duration::from_secs(1),
            ))
            .expect("fallback result");
        assert_eq!(items[0].name, "Legacy");
    }

    #[test]
    fn fast_timeout_falls_back_and_cancels_fast() {
        let rt = runtime();
        let started = std::time::Instant::now();
        let items = rt
            .block_on(with_fallback(
                async {
                    tokio::time::sleep(Duration::from_secs(30)).await;
                    ok_items(vec![suggestion(ItemType::Track, "Too late")])
                },
                async { ok_items(vec![suggestion(ItemType::Track, "Legacy")]) },
                Duration::from_millis(20),
            ))
            .expect("fallback result");
        assert_eq!(items[0].name, "Legacy");
        assert!(started.elapsed() < Duration::from_secs(10));
    }

    #[test]
    fn fast_partial_result_within_timeout_is_kept() {
        let rt = runtime();
        let items = rt
            .block_on(with_fallback(
                async {
                    tokio::time::sleep(Duration::from_millis(5)).await;
                    ok_items(vec![suggestion(ItemType::Track, "Partial")])
                },
                async { ok_items(vec![suggestion(ItemType::Track, "Legacy")]) },
                Duration::from_secs(2),
            ))
            .expect("fast result");
        assert_eq!(items[0].name, "Partial");
    }

    #[test]
    fn fallback_error_is_returned_unchanged() {
        let rt = runtime();
        let result = rt.block_on(with_fallback(
            async { err("fast broke") },
            async { err("legacy broke") },
            Duration::from_secs(1),
        ));
        let msg = result.err().expect("error").to_string();
        assert_eq!(msg, "legacy broke");
    }

    #[test]
    fn fast_error_with_empty_fallback_returns_empty_ok() {
        let rt = runtime();
        let result = rt.block_on(with_fallback(
            async { err("fast broke") },
            async { ok_items(vec![]) },
            Duration::from_secs(1),
        ));
        assert!(result.expect("ok").is_empty());
    }

    #[test]
    fn rate_limited_error_does_not_poll_fallback() {
        let rt = runtime();
        let slow_polled = Arc::new(AtomicBool::new(false));
        let flag = slow_polled.clone();
        let result = rt.block_on(with_fallback(
            async { Err(Box::new(youtube_fast::RateLimitedError) as Box<dyn Error + Send + Sync>) },
            async move {
                flag.store(true, Ordering::SeqCst);
                ok_items(vec![suggestion(ItemType::Track, "Slow")])
            },
            Duration::from_secs(1),
        ));
        assert!(!slow_polled.load(Ordering::SeqCst));
        let msg = result.err().expect("rate limit error").to_string();
        assert!(msg.contains("rate limit"));
    }

    #[test]
    fn friendly_youtube_search_error_hides_raw_innertube_url() {
        let raw: Box<dyn Error + Send + Sync> =
            "error sending request for url (https://music.youtube.com/youtubei/v1/search?prettyPrint=false)".into();
        let friendly = friendly_youtube_search_error(raw.as_ref());
        assert!(!friendly.contains("youtubei"));
        assert!(friendly.contains("Couldn't reach YouTube Music"));

        let forbidden: Box<dyn Error + Send + Sync> =
            "HTTP status client error (403 Forbidden)".into();
        assert!(friendly_youtube_search_error(forbidden.as_ref()).contains("rate limit"));
    }
}
