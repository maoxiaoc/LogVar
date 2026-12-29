// SPDX-License-Identifier: AGPL-3.0-only
//! Android merge-util and danmu-util compatibility on decoded comment records.
use serde_json::{Value, json};
use std::collections::HashMap;

fn stamp(row: &Value) -> Option<f64> {
    row["p"]
        .as_str()?
        .split(',')
        .next()?
        .trim()
        .parse::<f64>()
        .ok()
        .filter(|v| v.is_finite())
}

fn time(row: &Value) -> f64 {
    stamp(row)
        .or_else(|| row["t"].as_f64())
        .or_else(|| row["progress"].as_f64().map(|v| v / 1000.0))
        .unwrap_or_default()
}

fn normalized(row: &Value) -> String {
    let text = ["m", "text", "content"]
        .iter()
        .find_map(|k| row[*k].as_str())
        .unwrap_or_default();
    text.replace(
        |c: char| c.is_whitespace() || ".,!?\"'(){}[]<>;:，。！？、（）【】《》；：~～".contains(c),
        "",
    )
    .to_lowercase()
}

fn number(value: f64) -> Value {
    if value.fract() == 0.0 && value.abs() < (1u64 << 53) as f64 {
        Value::from(value as i64)
    } else {
        Value::from(value)
    }
}

/// Align one non-dandan source against the dandan reference, preserving shared inputs.
pub fn align(base: &[Value], source: &[Value]) -> Vec<Value> {
    let mut earliest = HashMap::<String, f64>::new();
    for row in base {
        let text = normalized(row);
        if !text.is_empty() {
            let t = time(row);
            earliest
                .entry(text)
                .and_modify(|v| *v = v.min(t))
                .or_insert(t);
        }
    }
    let mut votes = HashMap::<i64, (usize, usize)>::new();
    let mut matches = 0;
    for (index, row) in source.iter().enumerate() {
        if let Some(reference) = earliest.get(&normalized(row)) {
            matches += 1;
            // Math.round breaks ties towards positive infinity.
            let offset = (time(row) - reference + 0.5).floor() as i64;
            let entry = votes.entry(offset).or_insert((0, index));
            entry.0 += 1;
        }
    }
    // JS Map retains the first offset seen when the final counts tie.
    let Some((offset, (count, _))) = votes
        .into_iter()
        .max_by_key(|(_, (count, index))| (*count, std::cmp::Reverse(*index)))
    else {
        return source.to_vec();
    };
    let total = base.len().min(source.len());
    if offset == 0 || matches * 5 < total * 4 || count * 20 < total || count * 20 < matches * 3 {
        return source.to_vec();
    }
    source
        .iter()
        .cloned()
        .map(|mut row| {
            let t = (time(&row) - offset as f64).max(0.0);
            if let Some((_, rest)) = row["p"].as_str().and_then(|p| p.split_once(',')) {
                row["p"] = format!("{},{rest}", fixed(t, 2)).into();
            }
            if !row["t"].is_null() {
                row["t"] = number(t);
            }
            if row["progress"].is_number() {
                row["progress"] = number((t * 1000.0).round());
            }
            row
        })
        .collect()
}

struct Group<'a> {
    first: &'a Value,
    text: &'a str,
    earliest: f64,
    likes: f64,
    count: usize,
    gradient: Option<&'a Value>,
    labels: Vec<&'a str>,
}

fn tag(p: &str) -> Option<(&str, &str)> {
    p.strip_suffix(']')?.rsplit_once('[')
}

impl Group<'_> {
    fn finish(self) -> Value {
        let p = self.first["p"].as_str().unwrap();
        let sources = self.labels.len().max(1);
        let displayed = (self.count + sources / 2) / sources;
        let mut row = json!({
            "p":match tag(p) {
                Some((prefix,_)) => format!("{prefix}[{}]",self.labels.join("＆")),
                None => p.to_owned(),
            },
            "m":if displayed>1 {format!("{}\u{200a}x\u{200a}{displayed}",self.text)} else {self.text.to_owned()},
            "t":number(self.earliest), "like":number(self.likes)
        });
        if let Some(cid) = self.first.get("cid") {
            row["cid"] = cid.clone();
        }
        if let Some(gradient) = self.gradient {
            row["color_v2"] = gradient.clone();
        }
        row
    }
}

/// Group normalized p/m records. Reject malformed rows before changing any result.
pub fn group(input: &[Value], minutes: u32, multi: bool) -> Result<Vec<Value>, &'static str> {
    let mut rows = Vec::with_capacity(input.len());
    for row in input {
        let p = row["p"].as_str().ok_or("missing p")?;
        let m = row["m"].as_str().ok_or("missing m")?;
        let t = row["t"]
            .as_f64()
            .or_else(|| stamp(row))
            .filter(|v| *v >= 0.0)
            .ok_or("invalid time")?;
        rows.push((t, p, m, row));
    }
    if minutes == 0 && !multi {
        return Ok(rows
            .into_iter()
            .map(|(t, _, _, row)| {
                let mut out = row.clone();
                out["t"] = number(t);
                out
            })
            .collect());
    }
    if minutes == 0 {
        rows.sort_by(|a, b| a.0.total_cmp(&b.0));
    }
    let mut anchors = HashMap::new();
    let mut indices = HashMap::new();
    let mut groups = Vec::new();
    for (t, p, m, row) in rows {
        let bucket = if minutes == 0 {
            let anchor = anchors.entry(m.trim()).or_insert(t);
            if t - *anchor > 0.010000001 {
                *anchor = t;
            }
            anchor.to_bits()
        } else {
            (t / (f64::from(minutes) * 60.0)).floor().to_bits()
        };
        let text = m.split_once(" X").map_or(m, |pair| pair.0).trim();
        let index = *indices.entry((bucket, text)).or_insert_with(|| {
            groups.push(Group {
                first: row,
                text,
                earliest: t,
                likes: 0.0,
                count: 0,
                gradient: None,
                labels: vec![],
            });
            groups.len() - 1
        });
        let g = &mut groups[index];
        g.count += 1;
        g.earliest = g.earliest.min(t);
        g.likes += row["like"].as_f64().unwrap_or_default();
        g.gradient = g.gradient.or_else(|| row.get("color_v2"));
        if let Some((_, labels)) = tag(p) {
            for label in labels.split(['&', '＆']).map(str::trim) {
                if !label.is_empty() && !g.labels.contains(&label) {
                    g.labels.push(label);
                }
            }
        }
    }
    // JS Object.keys enumerates canonical array indices before other text.
    groups.sort_by(|a, b| {
        a.earliest
            .total_cmp(&b.earliest)
            .then_with(|| message_index(a.text).cmp(&message_index(b.text)))
    });
    Ok(groups.into_iter().map(Group::finish).collect())
}

fn message_index(text: &str) -> u32 {
    if text.starts_with('+') || (text.starts_with('0') && text.len() > 1) {
        return u32::MAX;
    }
    text.parse().unwrap_or(u32::MAX)
}

// For a binary float, exact decimal half ties at d places are odd
// multiples of 1/2^(d+1). JS toFixed rounds those up for positive times.
pub(crate) fn fixed(t: f64, digits: usize) -> String {
    let divisor = 1u32 << (digits + 1);
    let fraction = t.fract() * f64::from(divisor);
    let value = if fraction % 2.0 == 1.0 {
        t.trunc()
            + (fraction * 5u32.pow(digits as u32) as f64 / 2.0).round()
                / 10u32.pow(digits as u32) as f64
    } else {
        t
    };
    format!("{value:.digits$}")
}

/// Bilibili-compatible XML for normalized Android p/m comments. The caller
/// supplies the first 11-digit record identifier for this response.
pub fn xml(input: &[Value], first_id: u64) -> Result<String, &'static str> {
    use std::fmt::Write;
    const MODULUS: u64 = 100_000_000_000;
    let mut out = String::from("<?xml version=\"1.0\" ?>\n<i>\n");
    for (index, row) in input.iter().enumerate() {
        let mut fields = row["p"].as_str().ok_or("missing p")?.split(',');
        let t = fields
            .next()
            .and_then(|v| v.trim().parse::<f64>().ok())
            .filter(|v| v.is_finite() && *v >= 0.0)
            .ok_or("invalid time")?;
        let mode = fields.next().filter(|v| !v.is_empty()).unwrap_or("1");
        let color = fields
            .next()
            .filter(|v| !v.is_empty())
            .unwrap_or("16777215");
        let id = (first_id % MODULUS + index as u64) % MODULUS;
        write!(
            out,
            "    <d p=\"{},{},25,{},1751533608,0,0,{id:011}\">",
            fixed(t, 1),
            escape(mode, true),
            escape(color, true)
        )
        .unwrap();
        out.push_str(&escape(row["m"].as_str().ok_or("missing m")?, false));
        out.push_str("</d>\n");
    }
    out.push_str("</i>");
    Ok(out)
}

fn escape(text: &str, attribute: bool) -> String {
    let mut out = String::with_capacity(text.len());
    for c in text.chars() {
        match c {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' if attribute => out.push_str("&quot;"),
            '\'' if attribute => out.push_str("&apos;"),
            _ => out.push(c),
        }
    }
    out
}
