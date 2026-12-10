//! Inputs and individual results shared by platform search adapters.

use crate::types::Platform;
use serde::{Deserialize, Serialize};

#[derive(Debug, Serialize, Deserialize, Eq, PartialEq, Clone)]
pub enum ItemType {
    Album,
    Artist,
    Track,
    Unknown,
}

#[derive(Debug, Serialize, Clone)]
pub struct SearchSuggestion {
    pub item_type: ItemType,
    pub name: String,
    pub band_name: String,
    pub album_name: Option<String>,
    pub item_url_path: String,
    pub img: String,

    pub subscriber_count: Option<u64>,
    /// What `subscriber_count` counts: `"subscribers"` or `"monthly_audience"`; None when unknown/not applicable.
    pub audience_kind: Option<&'static str>,
    /// Page url of the album a TRACK belongs to (YouTube Music), so the UI can open the album from a track.
    pub album_url: Option<String>,
    pub view_count: Option<u64>,
    pub year: Option<i32>,
    pub duration: Option<u32>,
    pub platform: Platform,
}

/// Which kind of item a `search_full` request is for. Serialized as "Track" | "Album" | "Artist"
/// (same strings as `ItemType`, so the frontend can reuse its `ItemType` enum).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum SearchKind {
    Track,
    Album,
    Artist,
}

/// Profile card data for an artist (best matching artist of the query). Fields a platform cannot provide
/// are `None` / empty. Serialized with snake_case field names.
#[derive(Debug, Clone, Default, Serialize)]
pub struct ArtistProfile {
    pub platform: Option<Platform>,
    pub name: String,
    /// Canonical artist url: YouTube `https://youtube.com/browse/{UC..}`, Bandcamp `https://x.bandcamp.com`.
    pub url: String,
    /// Square avatar when the platform gives one. YouTube Music: `None` (the header image is a wide banner;
    /// the frontend falls back to the `img` of the search item). Bandcamp: `og:image`.
    pub avatar: Option<String>,
    /// Wide header image (YouTube Music immersive header). Optional decoration.
    pub banner: Option<String>,
    /// YouTube: header "7.21M" subscribers parsed to a number; Bandcamp/SoundCloud: `None`.
    pub subscribers: Option<u64>,
    /// SoundCloud follower count; other platforms `None`.
    pub followers: Option<u64>,
    /// YouTube: "67.4M monthly audience" parsed; Bandcamp: `None`.
    pub monthly_audience: Option<u64>,
    /// Bio text (YouTube description / Bandcamp bio when present), trimmed, may be long.
    pub description: Option<String>,
    /// Bandcamp "Minneapolis, Minnesota"; YouTube `None`.
    pub location: Option<String>,
    /// YouTube "Top songs" shelf (<= 5), `item_type = Track`, `band_name` = artist names, `album_name` set,
    /// `view_count` from "1.2B plays". No duration. Bandcamp: empty.
    pub top_songs: Vec<SearchSuggestion>,
    /// YouTube "Albums" carousel (<= 10) / Bandcamp grid entries `album-*`; `item_type = Album`, year if known.
    pub albums: Vec<SearchSuggestion>,
    /// YouTube "Singles & EPs" carousel (<= 10), `item_type = Album`. Bandcamp grid entries `track-*` as
    /// `item_type = Track`. Page renders them as a second row.
    pub singles: Vec<SearchSuggestion>,
}
