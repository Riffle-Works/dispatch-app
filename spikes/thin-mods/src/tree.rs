//! Turns a mod's plain element tree into GPUI elements.
//!
//! The vocabulary is deliberately tiny: `col`, `row`, `text`, `dot`, and the
//! style keys below. Growing it is the ongoing cost of owning the layer;
//! gpui-shell instead generates its style surface from GPUI's own reflection.

use gpui::{AnyElement, Div, IntoElement, ParentElement, Styled, div, px, rgb};
use serde_json::Value;

fn hex(v: &Value) -> Option<u32> {
    u32::from_str_radix(v.as_str()?.trim_start_matches('#'), 16).ok()
}

fn style(mut d: Div, s: &Value) -> Div {
    if let Some(v) = s["p"].as_f64() {
        d = d.p(px(v as f32));
    }
    if let Some(v) = s["gap"].as_f64() {
        d = d.gap(px(v as f32));
    }
    if let Some(v) = s["w"].as_f64() {
        d = d.w(px(v as f32)).flex_none();
    }
    if let Some(v) = s["size"].as_f64() {
        d = d.text_size(px(v as f32));
    }
    if let Some(c) = hex(&s["bg"]) {
        d = d.bg(rgb(c));
    }
    if let Some(c) = hex(&s["color"]) {
        d = d.text_color(rgb(c));
    }
    if s["grow"].as_bool() == Some(true) {
        d = d.flex_1();
    }
    d
}

pub fn element(v: &Value) -> AnyElement {
    let s = &v["style"];
    let children = || v["children"].as_array().into_iter().flatten().map(element);
    match v["el"].as_str() {
        Some("row") => style(div().flex().flex_row().items_center(), s).children(children()).into_any_element(),
        Some("text") => style(div().overflow_hidden(), s).child(v["text"].as_str().unwrap_or("").to_owned()).into_any_element(),
        Some("dot") => style(div().size(px(8.)).rounded(px(4.)).flex_none(), s).into_any_element(),
        _ => style(div().flex().flex_col(), s).children(children()).into_any_element(),
    }
}
