use crate::Song;
use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize, Debug, Clone, Copy, PartialEq, Eq)]
pub enum RepeatMode {
    Off,
    Track,
    Queue,
}

#[derive(Serialize, Clone, Debug)]
pub struct PlayerState {
    pub current_song: Option<Song>,
    pub is_playing: bool,
    pub progress: f32,
    pub volume: f32,
    pub shuffle_mode: bool,
    pub repeat_mode: RepeatMode,
    pub queue: Vec<Song>,
    /// Position of the current song in `queue` (play order).
    pub queue_cursor: Option<usize>,
    /// Index of the current song in the list playback was started from (differs from
    /// `queue_cursor` when shuffled). Lets the UI tell duplicates of one song apart.
    pub source_index: Option<usize>,
    /// The current song is a remote stream, not a library file.
    pub streaming: bool,
    /// The current stream song is still being opened.
    pub stream_loading: bool,
}
