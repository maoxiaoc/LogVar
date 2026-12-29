// SPDX-License-Identifier: AGPL-3.0-only
use logvar_engine::{
    blocked::BlockedWords,
    chinese::Converter,
    pipeline::{Options, convert},
};
use serde_json::{Value, json};

#[test]
fn decoded_inputs_match_js() {
    let cases: Vec<Value> = serde_json::from_str(include_str!("pipeline.json")).unwrap();
    for (i, case) in cases.iter().enumerate() {
        let env = &case["env"];
        let blocked = BlockedWords::new(env["BLOCKED_WORDS"].as_str().unwrap_or("")).unwrap();
        let options = Options {
            blocked: &blocked,
            converter: None,
            minutes: env["GROUP_MINUTE"].as_str().unwrap_or("1").parse().unwrap(),
            likes: env["LIKE_SWITCH"] != "false",
            limit_k: env["DANMU_LIMIT"].as_str().unwrap_or("0").parse().unwrap(),
            scroll: env["CONVERT_TOP_BOTTOM_TO_SCROLL"] == "true",
            white: env["CONVERT_COLOR"] == "white",
        };
        let rows = convert(&case["input"], case["platform"].as_str().unwrap(), &options).unwrap();
        assert_eq!(Value::Array(rows), case["expected"], "case {i}");
    }
}

#[test]
fn convert_before_filter_and_preserve_cid() {
    let converter = Converter::load(r#"[["劇 剧"]]"#.as_bytes()).unwrap();
    let options = Options {
        blocked: &BlockedWords::new("剧透").unwrap(),
        converter: Some(&converter),
        minutes: 0,
        likes: true,
        limit_k: 0.0,
        scroll: false,
        white: false,
    };
    let rows = convert(
        &json!([{"p":"0,1,1","m":"劇透"},{"p":"1,1,1","m":"看劇"}]),
        "qq",
        &options,
    )
    .unwrap();
    assert_eq!(rows[0]["m"], "看剧");
    assert_eq!(rows[0]["cid"], 2);
}
