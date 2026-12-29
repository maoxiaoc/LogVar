// SPDX-License-Identifier: AGPL-3.0-only
use logvar_engine::chinese::Converter;
use std::fs;

fn main() {
    for mode in ["simplified", "traditional"] {
        let data = fs::read(format!("target/opencc/{mode}.json")).unwrap();
        let converter = Converter::load(&data).unwrap();
        let cases: Vec<(String, String)> =
            serde_json::from_slice(&fs::read(format!("target/opencc/{mode}.checks")).unwrap())
                .unwrap();
        for (input, expected) in &cases {
            assert_eq!(&converter.convert(input), expected);
        }
        println!("{mode}: {} groups passed", cases.len());
    }
}
