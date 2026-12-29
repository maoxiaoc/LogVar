// SPDX-License-Identifier: AGPL-3.0-only
//! Normalize the embedded service's decoded sources, preserving original cid order.
use crate::{
    blocked::BlockedWords,
    chinese::Converter,
    comments::{fixed, group},
};
use regex::Regex;
use serde_json::{Value, json};
use std::sync::LazyLock;

pub struct Options<'a> {
    pub blocked: &'a BlockedWords,
    pub converter: Option<&'a Converter>,
    pub minutes: u32,
    pub likes: bool,
    pub limit_k: f64,
    pub scroll: bool,
    pub white: bool,
}

fn numeric(value: &Value) -> Option<f64> {
    value
        .as_f64()
        .or_else(|| value.as_str()?.trim().parse().ok())
        .filter(|n| n.is_finite() && *n >= 0.0)
}

fn field(value: &Value, default: u32) -> String {
    match value {
        Value::String(s) if !s.is_empty() => s.clone(),
        Value::Number(n) if n.as_f64() != Some(0.0) => n.to_string(),
        _ => default.to_string(),
    }
}

fn normalize(item: &Value, platform: &str, cid: usize) -> Result<Option<Value>, &'static str> {
    let (time, mode, color, message) = if item.get("progress").is_some()
        && item.get("mode").is_some()
        && item.get("content").is_some()
    {
        (
            numeric(&item["progress"]).map(|v| v / 1000.0),
            field(&item["mode"], 1),
            field(&item["color"], 16777215),
            &item["content"],
        )
    } else if item.get("timepoint").is_some() {
        (
            numeric(&item["timepoint"]),
            field(&item["ct"], 0),
            field(&item["color"], 16777215),
            &item["content"],
        )
    } else if let Some(p) = item["p"].as_str() {
        let parts: Vec<_> = p.split(',').collect();
        let get = |idx: usize| parts.get(idx).copied().filter(|s| !s.is_empty());
        let color = match parts.len() {
            4 => get(2),
            8.. => get(3),
            _ => get(3).or_else(|| get(2)),
        };
        (
            parts[0].trim().parse().ok(),
            get(1).unwrap_or("0").to_string(),
            color.unwrap_or("16777215").to_string(),
            &item["m"],
        )
    } else {
        return Ok(None);
    };
    let time = time
        .filter(|v| v.is_finite() && *v >= 0.0)
        .ok_or("invalid time")?;
    let mut label = item["_sourceLabel"]
        .as_str()
        .filter(|s| !s.is_empty())
        .unwrap_or(platform)
        .to_string();
    if let Some(extra) = item["realTimeSource"]
        .as_str()
        .filter(|s| !s.is_empty() && !label.contains(s))
    {
        label.push('＆');
        label.push_str(extra);
    }
    let mut row = json!({"cid":cid,"p":format!("{},{mode},{color},[{label}]",fixed(time,2)),"m":message.as_str().ok_or("missing message")?});
    if let Some(like) = item.get("like") {
        if !like.is_number() && !like.is_null() {
            return Err("invalid like count");
        }
        row["like"] = like.clone();
    }
    if let Some(gradient) = item
        .get("color_v2")
        .filter(|v| !v.is_null() && **v != false && **v != 0 && **v != "")
    {
        row["color_v2"] = gradient.clone();
    }
    Ok(Some(row))
}

fn decorate(row: &mut Value) {
    let Some(likes) = row["like"].as_f64().filter(|v| *v >= 5.0) else {
        return;
    };
    let label = row["p"].as_str().unwrap().rsplit(',').next().unwrap();
    let low = matches!(label, "[hanjutv]" | "[sohu]" | "[bilibili1]" | "[migu]")
        || label.contains("韩小圈")
        || label.contains("极速版");
    let icon = if likes >= if low { 100.0 } else { 1000.0 } {
        "🔥"
    } else {
        "\u{fe0f}♡"
    };
    let count = if likes >= 10000.0 {
        format!("{}w", fixed(likes / 10000.0, 1))
    } else if likes >= 1000.0 {
        format!("{}k", fixed(likes / 1000.0, 1))
    } else {
        likes.to_string()
    };
    row["m"] = format!("{}\u{200a}{icon}{count}", row["m"].as_str().unwrap()).into();
    row.as_object_mut().unwrap().remove("like");
}

fn expand(input: &Value) -> Result<Vec<Value>, &'static str> {
    if let Some(xml) = input.as_str() {
        static D: LazyLock<Regex> =
            LazyLock::new(|| Regex::new(r#"<d p="([^"]+)">([^<]+)</d>"#).unwrap());
        return Ok(D
            .captures_iter(xml)
            .map(|c| json!({"p":&c[1],"m":&c[2]}))
            .collect());
    }
    if let Some(tuples) = input["danmuku"].as_array() {
        return Ok(tuples
            .iter()
            .map(|item| {
                let mode = match item[1].as_str() {
                    Some("top") => 4,
                    Some("bottom") => 5,
                    _ => 1,
                };
                let color = item[2]
                    .as_str()
                    .and_then(|s| u32::from_str_radix(s.trim_start_matches('#'), 16).ok())
                    .unwrap_or(16777215);
                json!({"timepoint":item[0],"ct":mode,"color":color,"content":item[4]})
            })
            .collect());
    }
    Err("unsupported comment envelope")
}

pub fn convert(
    input: &Value,
    platform: &str,
    options: &Options<'_>,
) -> Result<Vec<Value>, &'static str> {
    if !options.limit_k.is_finite() || options.limit_k < 0.0 {
        return Err("invalid count limit");
    }
    let expanded;
    let items = if let Some(items) = input.as_array() {
        items
    } else {
        expanded = expand(input)?;
        &expanded
    };
    let mut rows = Vec::with_capacity(items.len());
    let mut cid = 1;
    let mut multi = false;
    for item in items {
        let Some(mut row) = normalize(item, platform, cid)? else {
            continue;
        };
        cid += 1;
        multi |= row["p"].as_str().unwrap().contains(['&', '＆']);
        if let Some(converter) = options.converter {
            row["m"] = converter.convert(row["m"].as_str().unwrap()).into();
        }
        if !options.blocked.matches(row["m"].as_str().unwrap()) {
            rows.push(row);
        }
    }
    let mut grouped = group(&rows, options.minutes, multi)?;
    drop(rows);
    let target = options.limit_k * 1000.0;
    if target > 0.0 && target < (grouped.len() as f64) {
        let interval = grouped.len() as f64 / target;

        for i in 0..target.ceil() as usize {
            let index = (i as f64 * interval).floor() as usize;
            if index >= grouped.len() {
                return Err("invalid sample index");
            }
            grouped.swap(i, index);
        }
        grouped.truncate(target.ceil() as usize);
    }
    for row in &mut grouped {
        if options.likes {
            decorate(row);
        }
        if options.scroll || options.white {
            let mut parts: Vec<_> = row["p"].as_str().unwrap().split(',').collect();
            if options.scroll && matches!(parts[1], "4" | "5") {
                parts[1] = "1";
            }
            if options.white {
                parts[2] = "16777215";
            }
            row["p"] = parts.join(",").into();
        }
    }
    Ok(grouped)
}
