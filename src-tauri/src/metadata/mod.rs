pub mod commands;
pub mod fallback;
pub mod types;

pub use crate::platforms::musicbrainz::MusicBrainzClient;
pub use fallback::synthesize_canonical_from_preview;
pub use types::{
    AudioCandidate, AudioQualityTier, AudioSource, CanonicalDisc, CanonicalRelease,
    CanonicalReleaseSummary, CanonicalTrack, ReleaseEditionOption,
};
