// SPDX-License-Identifier: AGPL-3.0-only
//! Read the same ordered OpenCC dictionary groups used by Android zh-util.js.
//! Generated data is separate from the Rust library and loaded once per setting.
use std::collections::HashMap;

struct Dictionary {
    values: HashMap<String, String>,
    longest: usize,
}

pub struct Converter(Vec<Dictionary>);

impl Converter {
    pub fn load(bytes: &[u8]) -> Result<Self, &'static str> {
        let groups: Vec<Vec<String>> =
            serde_json::from_slice(bytes).map_err(|_| "invalid OpenCC data")?;
        if groups.is_empty() {
            return Err("missing OpenCC conversion chain");
        }
        let mut stages = Vec::new();
        for group in groups {
            let mut values = HashMap::new();
            let mut longest = 0;
            // First dictionary in a group takes precedence, longest prefix wins.
            for dict in group.into_iter().rev() {
                for entry in dict.split('|') {
                    let (key, value) = entry
                        .split_once(' ')
                        .filter(|(k, _)| !k.is_empty())
                        .ok_or("invalid dictionary entry")?;
                    longest = longest.max(key.len());
                    values.insert(key.to_owned(), value.to_owned());
                }
            }
            if values.is_empty() {
                return Err("empty OpenCC stage");
            }
            stages.push(Dictionary { values, longest });
        }
        Ok(Self(stages))
    }
    pub fn convert(&self, text: &str) -> String {
        self.0
            .iter()
            .fold(text.to_owned(), |current, stage| stage.convert(&current))
    }
}

// Preserve complete ideographic description sequences when there is no dictionary hit.
fn unmatched(s: &str) -> usize {
    let first = s.chars().next().unwrap();
    let mut pending = 1;
    for (offset, c) in s.char_indices() {
        pending -= 1;
        pending += match c {
            '\u{2ff0}'..='\u{2ff1}' | '\u{2ff4}'..='\u{2fff}' => 2,
            '\u{2ff2}'..='\u{2ff3}' => 3,
            _ => 0,
        };
        if pending == 0 {
            return offset + c.len_utf8();
        }
    }
    first.len_utf8()
}

impl Dictionary {
    fn convert(&self, mut rest: &str) -> String {
        let mut out = String::with_capacity(rest.len());
        while !rest.is_empty() {
            let prefix = &rest[..rest.floor_char_boundary(self.longest.min(rest.len()))];
            let hit = prefix.char_indices().rev().find_map(|(i, c)| {
                let end = i + c.len_utf8();
                self.values
                    .get(&prefix[..end])
                    .map(|replacement| (end, replacement))
            });
            let consumed = if let Some((n, value)) = hit {
                out.push_str(value);
                n
            } else {
                let n = unmatched(rest);
                out.push_str(&rest[..n]);
                n
            };
            rest = &rest[consumed..];
        }
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn precedence_and_stages() {
        let data = r#"[["春 春|春天 花","春天 雨"],["花 朵"]]"#;
        let converter = Converter::load(data.as_bytes()).unwrap();
        assert_eq!(converter.convert("春天🌸春"), "朵🌸春");
        assert!(Converter::load(b"[]").is_err());
        assert!(Converter::load(b"[[\"invalid\"]]").is_err());
    }
}
