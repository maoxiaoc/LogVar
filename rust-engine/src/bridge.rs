// SPDX-License-Identifier: AGPL-3.0-only
//! Local in-process adapter during the transition. No files, network or tokens.
use crate::{
    blocked::BlockedWords,
    comments,
    pipeline::{Options, convert},
    playback,
};
use serde_json::Value;
use std::{
    ffi::{CString, c_char},
    panic::catch_unwind,
};

fn dispatch(input: &Value) -> Option<Value> {
    let data = &input["data"];
    match input["op"].as_str()? {
        "title" => Some(Value::from(playback::search_title(
            data["title"].as_str()?,
            data["series"].as_str()?,
            data["movie"].as_bool()?,
            data["playback"].as_bool()?,
        ))),
        "align" => Some(Value::Array(comments::align(
            input["base"].as_array()?,
            data.as_array()?,
        ))),
        "convert" => {
            let minutes = u32::try_from(input["minutes"].as_u64()?).ok()?;
            // Regex rules stay in JS until ECMAScript parity is complete.
            let raw = input["blocked"].as_str()?;
            if raw.contains('/') {
                return None;
            }
            let blocked = BlockedWords::new(raw).ok()?;
            let options = Options {
                minutes,
                blocked: &blocked,
                converter: None,
                likes: input["likes"].as_bool()?,
                limit_k: input["limit"].as_f64()?,
                scroll: input["scroll"].as_bool()?,
                white: input["white"].as_bool()?,
            };
            Some(Value::Array(
                convert(data, input["platform"].as_str()?, &options).ok()?,
            ))
        }
        _ => None,
    }
}

// SAFETY: the C caller owns a readable buffer of length len for this call.
// A null return asks the caller to execute the original JS implementation.
#[unsafe(no_mangle)]
unsafe extern "C" fn logvar_process(bytes: *const u8, len: usize) -> *mut c_char {
    if bytes.is_null() || len == 0 || len > 4 * 1024 * 1024 {
        return std::ptr::null_mut();
    }
    catch_unwind(|| {
        let bytes = unsafe { std::slice::from_raw_parts(bytes, len) };
        let input: Value = serde_json::from_slice(bytes).ok()?;
        let output = dispatch(&input)?;
        let json = serde_json::to_vec(&output).ok()?;
        Some(CString::new(json).ok()?.into_raw())
    })
    .ok()
    .flatten()
    .unwrap_or(std::ptr::null_mut())
}

// SAFETY: this accepts each non-null pointer from logvar_process exactly once.
#[unsafe(no_mangle)]
unsafe extern "C" fn logvar_free(result: *mut c_char) {
    if !result.is_null() {
        drop(unsafe { CString::from_raw(result) });
    }
}
