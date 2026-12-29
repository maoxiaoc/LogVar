// SPDX-License-Identifier: AGPL-3.0-only
//! Compile at configuration time. Never print rule text or intercepted messages.
use regex::{Regex, RegexBuilder};

#[derive(Default)]
pub struct BlockedWords(Vec<Rule>);
enum Rule {
    Text(String),
    Pattern(Regex),
}

fn regex_end(s: &str) -> Option<usize> {
    let mut chars = s.char_indices().skip(1);
    while let Some((idx, c)) = chars.next() {
        match c {
            '\\' => {
                chars.next();
            }
            '/' => {
                let tail = s[idx + 1..]
                    .trim_start_matches(|c: char| c.is_ascii_lowercase())
                    .trim_start();
                if tail.is_empty() || tail.starts_with(',') {
                    return Some(s.len() - tail.len());
                }
            }
            _ => {}
        }
    }
    None
}

/// Commas inside an escaped or flagged regular expression are not delimiters.
pub fn split(raw: &str) -> Vec<String> {
    let normalized = raw.replace('，', ",");
    let mut rest = normalized.as_str();
    let mut start = 0;
    let mut result = Vec::new();
    while !rest.is_empty() {
        let pos = normalized.len() - rest.len();
        if rest.starts_with('/')
            && let Some(end) = regex_end(rest)
        {
            rest = &rest[end..];
            continue;
        }
        if rest.starts_with(',') {
            let item = normalized[start..pos].trim();
            if !item.is_empty() {
                result.push(item.to_owned());
            }
            start = pos + 1;
        }
        rest = &rest[rest.chars().next().unwrap().len_utf8()..];
    }
    let last = normalized[start..].trim();
    if !last.is_empty() {
        result.push(last.to_owned());
    }
    result
}

fn compile(token: String) -> Result<Rule, &'static str> {
    let Some((body, flags)) = token
        .strip_prefix('/')
        .and_then(|s| s.rsplit_once('/'))
        .filter(|(body, flags)| !body.is_empty() && flags.chars().all(|c| c.is_ascii_lowercase()))
    else {
        return Ok(Rule::Text(token));
    };
    let mut seen = String::new();
    for c in flags.chars().filter(|c| !matches!(c, 'g' | 'y')) {
        if !matches!(c, 'd' | 'i' | 's' | 'm' | 'u' | 'v') || seen.contains(c) {
            return Ok(Rule::Text(token));
        }
        seen.push(c);
    }
    if flags.contains('v')
        || body.contains("(?=")
        || body.contains("(?!")
        || body.contains("(?<=")
        || body.contains("(?<!")
        || body.contains("\\k<")
        || body.contains("\\p{")
        || body.contains("\\P{")
    {
        return Err("requires JavaScript regular expression semantics");
    }
    let mut chars = body.chars();
    let mut pattern = String::new();
    while let Some(c) = chars.next() {
        if c != '\\' {
            pattern.push(c);
            continue;
        }
        match chars.next() {
            Some('/') => pattern.push('/'),
            Some('d') => pattern.push_str("[0-9]"),
            Some('D') => pattern.push_str("[^0-9]"),
            Some('w') => pattern.push_str("[A-Za-z0-9_]"),
            Some('W') => pattern.push_str("[^A-Za-z0-9_]"),
            Some('b') => pattern.push_str("(?-u:\\b)"),
            Some('B') => pattern.push_str("(?-u:\\B)"),
            Some('1'..='9') => return Err("unsupported backreference"),
            Some(other) => {
                pattern.push('\\');
                pattern.push(other);
            }
            None => return Ok(Rule::Text(token)),
        }
    }
    let result = RegexBuilder::new(&pattern)
        .case_insensitive(flags.contains('i'))
        .multi_line(flags.contains('m'))
        .dot_matches_new_line(flags.contains('s'))
        .size_limit(1024 * 1024)
        .build();
    match result {
        Ok(re) => Ok(Rule::Pattern(re)),
        Err(regex::Error::CompiledTooBig(_)) => {
            Err("regular expression exceeds compilation budget")
        }
        Err(_) => Ok(Rule::Text(token)),
    }
}

impl BlockedWords {
    pub fn new(raw: &str) -> Result<Self, &'static str> {
        if raw.len() > 65536 {
            return Err("blocked word settings exceed budget");
        }
        let rules = split(raw);
        if rules.iter().filter(|s| s.starts_with('/')).count() > 128 {
            return Err("too many regular expressions");
        }
        Ok(Self(
            rules.into_iter().map(compile).collect::<Result<_, _>>()?,
        ))
    }
    pub fn matches(&self, text: &str) -> bool {
        self.0.iter().any(|rule| match rule {
            Rule::Text(s) => text.contains(s),
            Rule::Pattern(re) => re.is_match(text),
        })
    }
}
