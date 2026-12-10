use super::{full::search_page, search_dropdown};
use crate::{platforms::search_types::SearchKind, types::Platform};
use std::mem::size_of_val;

#[tokio::test]
async fn search_dispatch_rejects_local_without_dispatching_network_work() {
    assert!(search_dropdown(Platform::Local, "query").await.is_err());
    assert!(
        search_page(Platform::Local, "query", SearchKind::Track, None)
            .await
            .is_err()
    );
}

const MAX_FUTURE_BYTES: usize = 4 * 1024;

#[test]
fn search_dispatch_futures_stay_within_tokio_stack_budget() {
    for platform in [Platform::Youtube, Platform::Bandcamp, Platform::Soundcloud] {
        let dropdown = search_dropdown(platform, "future size fixture");
        let dropdown_size = size_of_val(&dropdown);
        eprintln!("{platform:?} dropdown future: {dropdown_size} bytes");
        assert!(
            dropdown_size <= MAX_FUTURE_BYTES,
            "{platform:?} dropdown future is {dropdown_size} bytes; limit is {MAX_FUTURE_BYTES}"
        );

        let page = search_page(platform, "future size fixture", SearchKind::Track, None);
        let page_size = size_of_val(&page);
        eprintln!("{platform:?} page future: {page_size} bytes");
        assert!(
            page_size <= MAX_FUTURE_BYTES,
            "{platform:?} page future is {page_size} bytes; limit is {MAX_FUTURE_BYTES}"
        );
    }
}
