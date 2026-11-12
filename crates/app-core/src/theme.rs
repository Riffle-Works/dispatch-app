//! Themes: the colours mods draw with, named by role, from today's desktop
//! design system (`docs/ARCHITECTURE.md` in the old repo, "Desktop design
//! system"). Dark is redefined, not inverted. A status is coloured only
//! through a tone, never a raw hue, and the purple accent is never a status.
//!
//! A layout picks `"theme": "dark"` or `"light"`, or a base with overrides:
//! `{"base": "dark", "tokens": {"accent": "#ff6600"}}`.

use serde_json::{Map, Value, json};

#[derive(Debug, Clone, PartialEq)]
pub struct Theme {
    /// `dark` or `light`: which base the tokens came from.
    pub base: String,
    /// Every token, as `#rrggbb` or `#rrggbbaa`.
    pub tokens: Map<String, Value>,
}

/// The tokens both themes define, back to front.
const DARK: &[(&str, &str)] = &[
    ("bg", "#1c1c1b"),
    ("bgSide", "#1a1a19"),
    ("surface", "#20201f"),
    ("surface2", "#272726"),
    ("surface3", "#2e2e2c"),
    ("sunken", "#1c1c1b"),
    ("overlay", "#00000080"),
    ("divider", "#272725"),
    ("border", "#2f2e2c"),
    ("borderStrong", "#3d3c39"),
    ("controlBorder", "#7c7974"),
    ("text", "#eceae5"),
    ("text2", "#b5b2ab"),
    ("text3", "#9e9a93"),
    ("text4", "#77746e"),
    ("textInv", "#1a1a19"),
    ("accent", "#9747ff"),
    ("accentInk", "#b385ff"),
    ("focusRing", "#b385ff"),
    ("red", "#e57d70"),
    ("amber", "#d8a443"),
    ("green", "#5cba86"),
    ("blue", "#72a5ea"),
    ("gray", "#8f8b84"),
];

const LIGHT: &[(&str, &str)] = &[
    ("bg", "#fbfaf8"),
    ("bgSide", "#f4f3f0"),
    ("surface", "#ffffff"),
    ("surface2", "#f6f5f2"),
    ("surface3", "#eeede9"),
    ("sunken", "#f7f6f3"),
    ("overlay", "#18161347"),
    ("divider", "#f0eeea"),
    ("border", "#e9e7e2"),
    ("borderStrong", "#dad7d0"),
    ("controlBorder", "#8c8880"),
    ("text", "#1d1c1a"),
    ("text2", "#57544e"),
    ("text3", "#6b6760"),
    ("text4", "#8c8880"),
    ("textInv", "#ffffff"),
    ("accent", "#9747ff"),
    ("accentInk", "#7c33ea"),
    ("focusRing", "#9747ff"),
    ("red", "#b03b2f"),
    ("amber", "#88590d"),
    ("green", "#247149"),
    ("blue", "#2f63ae"),
    ("gray", "#8a867e"),
];

/// Each tone and the hue token it is drawn with.
pub const TONES: &[(&str, &str)] = &[
    ("danger", "red"),
    ("warning", "amber"),
    ("success", "green"),
    ("info", "blue"),
    ("muted", "gray"),
];

/// Every status word a session, run or task can have, and its tone. A word
/// not here is drawn muted. `done`, `landed` and `merged` are `neutral`: the
/// filled mark, never green beside a red.
pub const STATUS: &[(&str, &str)] = &[
    // Sessions (the core's words).
    ("working", "info"),
    ("blocked", "warning"),
    ("done", "neutral"),
    ("idle", "muted"),
    ("error", "danger"),
    ("stalled", "warning"),
    ("ended", "muted"),
    // Runs.
    ("starting", "info"),
    ("reviewing", "info"),
    ("fixing", "info"),
    ("verifying", "info"),
    ("ready", "success"),
    ("queued", "info"),
    ("merging", "info"),
    ("landed", "neutral"),
    ("failed", "danger"),
    ("stopped", "muted"),
    ("needs-person", "warning"),
    // A run that asked its person something and waits for the answer.
    ("waiting", "warning"),
    // Tasks.
    ("draft", "muted"),
    ("triage", "muted"),
    ("backlog", "muted"),
    ("todo", "muted"),
    ("in-progress", "info"),
    ("review", "success"),
    ("canceled", "muted"),
    ("dropped", "muted"),
];

impl Theme {
    pub fn named(base: &str) -> Option<Theme> {
        let table = match base {
            "dark" => DARK,
            "light" => LIGHT,
            _ => return None,
        };
        let tokens = table
            .iter()
            .map(|(k, v)| ((*k).to_owned(), json!(v)))
            .collect();
        Some(Theme {
            base: base.to_owned(),
            tokens,
        })
    }

    /// A layout's `theme` value; `null` is dark.
    pub fn from_value(v: &Value) -> Result<Theme, String> {
        match v {
            Value::Null => Ok(Theme::named("dark").expect("dark exists")),
            Value::String(name) => {
                Theme::named(name).ok_or_else(|| format!("no theme `{name}` (`dark` or `light`)"))
            }
            Value::Object(o) => {
                let base = o.get("base").and_then(Value::as_str).unwrap_or("dark");
                let mut theme = Theme::named(base).ok_or_else(|| format!("no theme `{base}`"))?;
                for (k, c) in o
                    .get("tokens")
                    .and_then(Value::as_object)
                    .into_iter()
                    .flatten()
                {
                    let c = c
                        .as_str()
                        .filter(|c| is_color(c))
                        .ok_or_else(|| format!("tokens.{k}: a colour such as `#9747ff`"))?;
                    theme.tokens.insert(k.clone(), json!(c));
                }
                Ok(theme)
            }
            _ => Err("`dark`, `light` or {\"base\", \"tokens\"}".into()),
        }
    }

    fn token(&self, name: &str) -> &str {
        self.tokens
            .get(name)
            .and_then(Value::as_str)
            .unwrap_or("#ff00ff")
    }

    /// What mods read through `theme()`: the tokens, each tone's colours, and
    /// which tone each status word takes.
    pub fn to_json(&self) -> Value {
        let mut tones = Map::new();
        for (tone, hue) in TONES {
            let c = self.token(hue);
            tones.insert(
                (*tone).to_owned(),
                json!({
                    "tone": c,
                    "ink": c,
                    "soft": format!("{}1f", &c[..7]),
                    "line": format!("{}61", &c[..7]),
                }),
            );
        }
        let accent = self.token("accent");
        tones.insert("accent".into(), json!({
            "tone": accent, "ink": self.token("accentInk"), "soft": format!("{}1a", &accent[..7]), "line": format!("{}61", &accent[..7]),
        }));
        tones.insert("neutral".into(), json!({
            "tone": self.token("text3"), "ink": self.token("text2"), "soft": self.token("surface3"), "line": self.token("borderStrong"),
        }));
        let status: Map<String, Value> = STATUS
            .iter()
            .map(|(w, t)| ((*w).to_owned(), json!(t)))
            .collect();
        json!({ "base": self.base, "tokens": self.tokens, "tones": tones, "status": status })
    }
}

fn is_color(c: &str) -> bool {
    c.starts_with('#') && matches!(c.len(), 7 | 9) && c[1..].chars().all(|h| h.is_ascii_hexdigit())
}

/// WCAG contrast between two `#rrggbb` colours.
pub fn contrast(a: &str, b: &str) -> f64 {
    let lum = |c: &str| {
        let ch = |i: usize| {
            let v = f64::from(u8::from_str_radix(&c[i..i + 2], 16).unwrap_or(0)) / 255.0;
            if v <= 0.039_28 {
                v / 12.92
            } else {
                ((v + 0.055) / 1.055).powf(2.4)
            }
        };
        0.2126 * ch(1) + 0.7152 * ch(3) + 0.0722 * ch(5)
    };
    let (x, y) = (lum(a), lum(b));
    (x.max(y) + 0.05) / (x.min(y) + 0.05)
}

#[cfg(test)]
mod tests {
    use super::*;

    const SURFACES: [&str; 5] = ["bg", "bgSide", "surface", "surface2", "sunken"];

    #[test]
    fn words_hold_four_and_a_half_to_one_and_marks_three_on_every_surface() {
        for base in ["dark", "light"] {
            let t = Theme::named(base).unwrap();
            for s in SURFACES {
                for text in ["text", "text2", "text3", "accentInk"] {
                    let c = contrast(t.token(text), t.token(s));
                    assert!(c >= 4.5, "{base}: {text} on {s} is {c:.2}:1");
                }
                for mark in [
                    "controlBorder",
                    "red",
                    "amber",
                    "green",
                    "blue",
                    "gray",
                    "focusRing",
                ] {
                    let c = contrast(t.token(mark), t.token(s));
                    assert!(c >= 3.0, "{base}: {mark} on {s} is {c:.2}:1");
                }
            }
        }
    }

    #[test]
    fn every_status_has_a_tone_the_theme_draws_and_the_accent_is_none() {
        let tones = Theme::named("dark").unwrap().to_json()["tones"].clone();
        for (word, tone) in STATUS {
            assert!(tones.get(tone).is_some(), "{word}: no tone {tone}");
            assert_ne!(*tone, "accent", "{word} uses the accent");
        }
    }

    #[test]
    fn a_layout_can_override_tokens_but_not_with_nonsense() {
        let t =
            Theme::from_value(&json!({"base": "light", "tokens": {"accent": "#ff6600"}})).unwrap();
        assert_eq!((t.base.as_str(), t.token("accent")), ("light", "#ff6600"));
        assert!(Theme::from_value(&json!({"tokens": {"accent": "orange"}})).is_err());
        assert!(Theme::from_value(&json!("sepia")).is_err());
        assert_eq!(Theme::from_value(&Value::Null).unwrap().base, "dark");
    }
}
