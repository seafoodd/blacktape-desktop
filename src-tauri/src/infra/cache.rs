use std::collections::HashMap;
use std::time::{Duration, Instant};

/// An in-memory cache with a fixed time to live for each entry, measured from insertion.
/// Entries expire when their age reaches the TTL, and writes prune expired entries.
/// Callers supply the current time, so expiration can be tested without waiting.
pub(crate) struct TtlCache<V: Clone> {
    ttl: Duration,
    entries: HashMap<String, (Instant, V)>,
}

impl<V: Clone> TtlCache<V> {
    pub(crate) fn new(ttl: Duration) -> Self {
        Self {
            ttl,
            entries: HashMap::new(),
        }
    }

    pub(crate) fn get(&self, key: &str, now: Instant) -> Option<V> {
        let (stored_at, value) = self.entries.get(key)?;
        (now.saturating_duration_since(*stored_at) < self.ttl).then(|| value.clone())
    }

    pub(crate) fn put(&mut self, key: String, value: V, now: Instant) {
        let ttl = self.ttl;
        self.entries
            .retain(|_, (at, _)| now.saturating_duration_since(*at) < ttl);
        self.entries.insert(key, (now, value));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ttl_cache_returns_fresh_and_drops_expired_entries() {
        let start = Instant::now();
        let mut cache = TtlCache::new(Duration::from_secs(3600));
        cache.put("k".to_string(), 5, start);
        assert_eq!(cache.get("k", start + Duration::from_secs(10)), Some(5));
        assert_eq!(cache.get("k", start + Duration::from_secs(3599)), Some(5));
        assert_eq!(cache.get("k", start + Duration::from_secs(3600)), None);
        assert_eq!(cache.get("other", start), None);
    }

    #[test]
    fn ttl_cache_put_replaces_and_prunes() {
        let start = Instant::now();
        let mut cache = TtlCache::new(Duration::from_secs(60));
        cache.put("old".to_string(), 1, start);
        cache.put("k".to_string(), 2, start + Duration::from_secs(100));
        cache.put("k".to_string(), 3, start + Duration::from_secs(110));
        assert_eq!(cache.get("k", start + Duration::from_secs(111)), Some(3));
        assert_eq!(
            cache.get("old", start + Duration::from_secs(1)),
            None,
            "pruned on the later put"
        );
    }
}
