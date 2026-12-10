use super::{album_metadata, album_tracks, artist_profile, track_candidates};
use crate::types::Platform;

#[tokio::test]
async fn every_platform_adapter_rejects_local_without_dispatching_network_work() {
    assert!(artist_profile(Platform::Local, "artist").await.is_err());
    assert!(
        album_metadata(Platform::Local, "https://example.test/album")
            .await
            .is_err()
    );
    assert!(
        track_candidates(Platform::Local, "artist", "track", 180_000)
            .await
            .is_err()
    );
    assert!(album_tracks(Platform::Local, "artist", "album")
        .await
        .is_err());
}
