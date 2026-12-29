// SPDX-License-Identifier: AGPL-3.0-only
use regex::Regex;
use std::sync::LazyLock;

/// Android playback-title.js: preserve URLs, series IDs and movie titles.
pub fn search_title<'a>(title: &'a str, series: &'a str, movie: bool, playback: bool) -> &'a str {
    static DIRECT: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"(?i)^https?://|^[0-9]{18,20}$").unwrap());
    static EP: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"\s+第\s*[0-9]+\s*[集话](?:\s*[-—:：].*)?$").unwrap());
    static YEAR: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"\s*[(（](?:19|20)[0-9]{2}[)）]\s*$").unwrap());
    let title = title.trim();
    let series = series.trim();
    let default = if title.is_empty() { series } else { title };
    if movie || !playback || DIRECT.is_match(title) {
        return default;
    }
    let name = if series.is_empty() { default } else { series };
    let no_ep = EP.find(name).map_or(name, |m| &name[..m.start()]);
    let result = YEAR
        .find(no_ep)
        .map_or(no_ep, |m| &no_ep[..m.start()])
        .trim();
    if result.is_empty() { name } else { result }
}
