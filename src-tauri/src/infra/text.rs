use unicode_normalization::UnicodeNormalization;

/// Normalises text for comparison. Pure.
/// Unicode NFKD -> drop combining marks (diacritics: "Beyonce\u{301}" == "beyonce"), lowercase (Unicode),
/// "&" -> "and", apostrophes removed ("Don't" -> "dont"), other punctuation/symbols become spaces
/// (keeps letters/digits of ANY script, e.g. Cyrillic, CJK), whitespace collapsed and trimmed.
/// "  Sigur   Ros!! " -> "sigur ros". Empty/whitespace/symbols only -> "".
pub(crate) fn normalize(s: &str) -> String {
    let mut buf = String::with_capacity(s.len());
    for c in s.nfkd() {
        if is_diacritic_mark(c) {
            continue;
        }
        match c {
            'æ' | 'Æ' => buf.push_str("ae"),
            'œ' | 'Œ' => buf.push_str("oe"),
            'ø' | 'Ø' => buf.push('o'),
            'đ' | 'Đ' | 'ð' | 'Ð' => buf.push('d'),
            'ł' | 'Ł' => buf.push('l'),
            'ß' => buf.push_str("ss"),
            '&' => buf.push_str(" and "),
            _ if is_apostrophe(c) => {
                // Dropped without a space so contractions stay one word.
            }
            _ if c.is_alphanumeric() => {
                for lc in c.to_lowercase() {
                    if !is_diacritic_mark(lc) {
                        buf.push(lc);
                    }
                }
            }
            _ => buf.push(' '),
        }
    }
    buf.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Combining marks left after NFKD that belong to Latin-style diacritics (and kana voicing marks).
/// Other marks (e.g. Indic vowel signs) are kept so those words stay intact.
fn is_diacritic_mark(c: char) -> bool {
    matches!(
        c as u32,
        0x0300..=0x036F
            | 0x1AB0..=0x1AFF
            | 0x1DC0..=0x1DFF
            | 0x20D0..=0x20FF
            | 0xFE20..=0xFE2F
            | 0x3099
            | 0x309A
    )
}

fn is_apostrophe(c: char) -> bool {
    matches!(c, '\'' | '`' | '\u{2018}' | '\u{2019}' | '\u{02BC}')
}

#[cfg(test)]
mod tests {
    use super::normalize;

    #[test]
    fn normalize_strips_diacritics() {
        assert_eq!(normalize("Beyoncé"), "beyonce");
        assert_eq!(normalize("Beyonce\u{301}"), "beyonce");
        assert_eq!(normalize("Ünïcödé"), "unicode");
        assert_eq!(normalize("Sigur Rós"), "sigur ros");
    }

    #[test]
    fn normalize_lowercases_unicode() {
        assert_eq!(normalize("ÉCOLE"), "ecole");
        assert_eq!(normalize("İstanbul"), "istanbul");
    }

    #[test]
    fn normalize_collapses_whitespace_and_punctuation() {
        assert_eq!(normalize("  Sigur   Ros!! "), "sigur ros");
        assert_eq!(normalize("Mr. Brightside"), "mr brightside");
        assert_eq!(normalize("AC/DC"), "ac dc");
        assert_eq!(normalize("Hello\tWorld\n"), "hello world");
    }

    #[test]
    fn normalize_ampersand_becomes_and() {
        assert_eq!(normalize("Simon & Garfunkel"), "simon and garfunkel");
        assert_eq!(normalize("Rock&Roll"), "rock and roll");
    }

    #[test]
    fn normalize_drops_apostrophes() {
        assert_eq!(normalize("Don't Stop"), "dont stop");
        assert_eq!(normalize("Don\u{2019}t"), "dont");
    }

    #[test]
    fn normalize_keeps_cyrillic_and_cjk() {
        assert_eq!(normalize("Кино"), "кино");
        assert_eq!(normalize("ПЕСНЯ 2"), "песня 2");
        assert_eq!(normalize("東京事変"), "東京事変");
    }

    #[test]
    fn normalize_applies_compatibility_forms() {
        assert_eq!(normalize("ＡＢＣ"), "abc");
        assert_eq!(normalize("ﬁne"), "fine");
    }

    #[test]
    fn normalize_empty_and_symbol_only_inputs() {
        assert_eq!(normalize(""), "");
        assert_eq!(normalize("   \t\n "), "");
        assert_eq!(normalize("!!! ???"), "");
        assert_eq!(normalize("🔥"), "");
    }

    #[test]
    fn normalize_is_idempotent() {
        for s in ["Beyoncé (feat. X) & Y", "  A&B!!  ", "Кино", "", "Don't"] {
            let once = normalize(s);
            assert_eq!(normalize(&once), once, "input {s:?}");
        }
    }
}
