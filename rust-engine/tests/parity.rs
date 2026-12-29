// SPDX-License-Identifier: AGPL-3.0-only
use logvar_engine::comments::{align, group};
use serde_json::{Value, json};

fn reference() -> Value {
    serde_json::from_str(include_str!("reference.json")).unwrap()
}

#[test]
fn js_grouping() {
    for case in reference()["groups"].as_array().unwrap() {
        let actual = group(
            case["input"].as_array().unwrap(),
            case["minutes"].as_u64().unwrap() as u32,
            case["multi"].as_bool().unwrap(),
        )
        .unwrap();
        assert_eq!(actual, *case["expected"].as_array().unwrap());
    }
}

#[test]
fn js_alignment() {
    for case in reference()["alignment"].as_array().unwrap() {
        let actual = align(
            case["base"].as_array().unwrap(),
            case["input"].as_array().unwrap(),
        );
        assert_eq!(actual, *case["expected"].as_array().unwrap());
    }
}

#[test]
fn malformed_rows_are_errors() {
    for bad in [
        json!({"m":"x"}),
        json!({"p":"1,1"}),
        json!({"m":"x","p":"NaN,1"}),
        json!({"m":"x","p":"-1,1"}),
    ] {
        assert!(group(&[bad], 0, true).is_err());
    }
}

#[test]
fn js_xml() {
    for case in reference()["xml"].as_array().unwrap() {
        let actual = logvar_engine::comments::xml(case["input"].as_array().unwrap(), 0).unwrap();
        assert_eq!(actual, case["expected"].as_str().unwrap());
    }
}
