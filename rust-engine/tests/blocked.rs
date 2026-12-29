// SPDX-License-Identifier: AGPL-3.0-only
use logvar_engine::blocked::{BlockedWords, split};
use serde_json::Value;

#[test]
fn js_blocked_words() {
    let cases: Vec<Value> = serde_json::from_str(include_str!("blocked.json")).unwrap();
    for case in cases {
        let raw = case["raw"].as_str().unwrap();
        let rules = BlockedWords::new(raw).unwrap();
        assert_eq!(serde_json::json!(split(raw)), case["tokens"]);
        let actual: Vec<_> = case["messages"]
            .as_array()
            .unwrap()
            .iter()
            .map(|m| rules.matches(m.as_str().unwrap()))
            .collect();
        assert_eq!(serde_json::json!(actual), case["expected"], "{raw}");
    }
}

#[test]
fn unsupported_rules_require_fallback() {
    for raw in ["/(?=abc)/", r"/(a)\1/", r"/\p{Script=Han}/u", "/a/v"] {
        assert!(BlockedWords::new(raw).is_err());
    }
    assert!(BlockedWords::new(&"a".repeat(65537)).is_err());
}
