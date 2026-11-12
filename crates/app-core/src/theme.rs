//! Themes: the colours, type sizes and radii mods draw with, named by role.
//!
//! A theme is a file, `themes/<name>.json`: `tokens` (colours by role),
//! `text` (the type scale in points), `radius` and `space`. `dark` and `light`
//! ship; the person's `themes/dark.json` is laid over the shipped one key by
//! key, like `settings.json`, so it holds only what they changed. A theme of
//! their own (`themes/dusk.json`) names the shipped theme it starts from with
//! `"base"`. A status is coloured only through a tone, never a raw hue, and the
//! accent is never a status.
//!
//! A layout may pick a theme with `"theme": "light"`, or a base with
//! overrides, `{"base": "dark", "tokens": {"accent": "#ff6600"}}`; without
//! one, the `theme` setting picks.

use serde_json::{Map, Value, json};

use crate::settings::merge;

#[derive(Debug, Clone, PartialEq)]
pub struct Theme {
    /// The theme's name: `dark`, `light` or one of the person's.
    pub name: String,
    /// `dark` or `light`: the shipped theme it starts from.
    pub appearance: String,
    /// Every colour, by role, as `#rrggbb` or `#rrggbbaa`.
    pub tokens: Map<String, Value>,
    /// The type scale, in points: `small`, `body`, `title`, `heading`.
    pub text: Map<String, Value>,
    /// Corner radii in points: `control`, `panel`.
    pub radius: Map<String, Value>,
    /// The spacing grid in points.
    pub space: f64,
}

/// The themes the app ships.
pub const SHIPPED: [&str; 2] = ["dark", "light"];

/// Each tone, the token it is marked with, and the token its words are
/// written in.
pub const TONES: &[(&str, &str, &str)] = &[
    ("signal", "signal", "signalInk"),
    ("working", "working", "workingInk"),
    ("done", "done", "doneInk"),
    ("failure", "failure", "failureInk"),
    ("idle", "idle", "muted"),
];

/// Every status word a session, run or task can have, and its tone. A word
/// not here is drawn `idle`. Only what waits on the person is `signal`.
pub const STATUS: &[(&str, &str)] = &[
    // Sessions (the core's words).
    ("working", "working"),
    ("blocked", "signal"),
    ("done", "done"),
    ("idle", "idle"),
    ("error", "failure"),
    ("stalled", "signal"),
    ("ended", "idle"),
    // Runs.
    ("starting", "working"),
    ("reviewing", "working"),
    ("fixing", "working"),
    ("verifying", "working"),
    ("ready", "done"),
    ("queued", "working"),
    ("merging", "working"),
    ("landed", "done"),
    ("merged", "done"),
    ("failed", "failure"),
    ("stopped", "idle"),
    ("needs-person", "signal"),
    // A run that asked its person something and waits for the answer.
    ("waiting", "signal"),
    // Tasks.
    ("draft", "idle"),
    ("triage", "idle"),
    ("backlog", "idle"),
    ("todo", "idle"),
    ("in-progress", "working"),
    ("review", "done"),
    ("canceled", "idle"),
    ("dropped", "idle"),
];

/// A shipped theme file's JSON, as built into the binary.
fn shipped_value(name: &str) -> Option<Value> {
    crate::shipped::file(&format!("themes/{name}.json"))
        .and_then(|b| serde_json::from_slice(b).ok())
}

impl Theme {
    /// A shipped theme as it ships, with nothing of the person's.
    pub fn named(name: &str) -> Option<Theme> {
        Theme::from_file(name, name, &shipped_value(name)?).ok()
    }

    /// Builds the theme a layout or the `theme` setting asks for. `spec` is a
    /// name, or `{"base": name, "tokens": {...}}`; `personal` reads the
    /// person's `themes/<name>.json` (`{}` when they have none).
    pub fn resolve(
        spec: &Value,
        personal: &dyn Fn(&str) -> Result<Value, String>,
    ) -> Result<Theme, String> {
        match spec {
            Value::Null => Theme::load("dark", personal),
            Value::String(name) => Theme::load(name, personal),
            Value::Object(o) => {
                let base = o.get("base").and_then(Value::as_str).unwrap_or("dark");
                let mut theme = Theme::load(base, personal)?;
                for (k, c) in o
                    .get("tokens")
                    .and_then(Value::as_object)
                    .into_iter()
                    .flatten()
                {
                    theme.tokens.insert(k.clone(), json!(color_of(k, c)?));
                }
                Ok(theme)
            }
            _ => Err(SPEC.into()),
        }
    }

    /// Says whether a layout's `theme` has the right shape, before any file is read.
    pub fn check_spec(spec: &Value) -> Result<(), String> {
        match spec {
            Value::Null | Value::String(_) => Ok(()),
            Value::Object(o) => {
                if o.get("base").is_some_and(|b| !b.is_string()) {
                    return Err("base: a theme's name".into());
                }
                for (k, c) in o
                    .get("tokens")
                    .and_then(Value::as_object)
                    .into_iter()
                    .flatten()
                {
                    color_of(k, c)?;
                }
                Ok(())
            }
            _ => Err(SPEC.into()),
        }
    }

    /// The theme `name`: the shipped file (or, for one of the person's, the
    /// shipped file its `base` names, with the person's file of that name)
    /// and the person's own file over it.
    fn load(name: &str, personal: &dyn Fn(&str) -> Result<Value, String>) -> Result<Theme, String> {
        let mine = personal(name).map_err(|e| format!("themes/{name}.json: {e}"))?;
        if let Some(shipped) = shipped_value(name) {
            return Theme::from_file(name, name, &merge(&shipped, &mine))
                .map_err(|e| format!("themes/{name}.json: {e}"));
        }
        if mine.as_object().is_none_or(Map::is_empty) {
            return Err(format!(
                "no theme `{name}`: `dark`, `light`, or a file themes/{name}.json in the app folder"
            ));
        }
        let base = mine.get("base").and_then(Value::as_str).unwrap_or("dark");
        let Some(shipped) = shipped_value(base) else {
            return Err(format!(
                "themes/{name}.json: base `{base}` is not a shipped theme (`dark` or `light`)"
            ));
        };
        let theirs = personal(base).map_err(|e| format!("themes/{base}.json: {e}"))?;
        Theme::from_file(name, base, &merge(&merge(&shipped, &theirs), &mine))
            .map_err(|e| format!("themes/{name}.json: {e}"))
    }

    /// A theme from a whole (merged) file, checking every value.
    fn from_file(name: &str, appearance: &str, v: &Value) -> Result<Theme, String> {
        let Value::Object(o) = v else {
            return Err("a theme is a JSON object".into());
        };
        if let Some(k) = o.keys().find(|k| {
            !matches!(
                k.as_str(),
                "about" | "base" | "tokens" | "text" | "radius" | "space" | "//"
            )
        }) {
            return Err(format!(
                "a theme has no `{k}` (it has `tokens`, `text`, `radius`, `space`, `base` and `about`)"
            ));
        }
        let mut tokens = Map::new();
        for (k, c) in o
            .get("tokens")
            .and_then(Value::as_object)
            .into_iter()
            .flatten()
        {
            tokens.insert(k.clone(), json!(color_of(k, c)?));
        }
        let points = |key: &str| -> Result<Map<String, Value>, String> {
            let mut out = Map::new();
            for (k, n) in o.get(key).and_then(Value::as_object).into_iter().flatten() {
                let n = n
                    .as_f64()
                    .filter(|n| (0.0..=999.0).contains(n))
                    .ok_or_else(|| format!("{key}.{k}: a size in points"))?;
                out.insert(k.clone(), json!(n));
            }
            Ok(out)
        };
        let space = match o.get("space") {
            None => 4.0,
            Some(n) => n
                .as_f64()
                .filter(|n| (1.0..=32.0).contains(n))
                .ok_or("space: the grid's step in points")?,
        };
        Ok(Theme {
            name: name.to_owned(),
            appearance: appearance.to_owned(),
            tokens,
            text: points("text")?,
            radius: points("radius")?,
            space,
        })
    }

    /// A colour token, magenta when it is missing so a gap shows.
    pub fn token(&self, name: &str) -> &str {
        self.tokens
            .get(name)
            .and_then(Value::as_str)
            .unwrap_or("#ff00ff")
    }

    /// What mods read through `theme()`: the tokens, each tone's colours,
    /// which tone each status word takes, and the scale.
    pub fn to_json(&self) -> Value {
        let mut tones = Map::new();
        let mut tone = |name: &str, mark: &str, ink: &str| {
            let c = self.token(mark);
            tones.insert(
                name.to_owned(),
                json!({
                    "tone": c,
                    "ink": self.token(ink),
                    "soft": format!("{}1f", &c[..7]),
                    "line": format!("{}66", &c[..7]),
                }),
            );
        };
        for (name, mark, ink) in TONES {
            tone(name, mark, ink);
        }
        tone("accent", "accent", "accentInk");
        let status: Map<String, Value> = STATUS
            .iter()
            .map(|(w, t)| ((*w).to_owned(), json!(t)))
            .collect();
        json!({
            "name": self.name,
            "appearance": self.appearance,
            "tokens": self.tokens,
            "tones": tones,
            "status": status,
            "text": self.text,
            "radius": self.radius,
            "space": self.space,
        })
    }
}

const SPEC: &str = "`dark`, `light`, a theme of yours, or {\"base\", \"tokens\"}";

/// A token's value, checked to be a colour.
fn color_of<'a>(name: &str, c: &'a Value) -> Result<&'a str, String> {
    c.as_str()
        .filter(|c| is_color(c))
        .ok_or_else(|| format!("tokens.{name}: a colour such as `#8fa6ff`"))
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

    const SURFACES: [&str; 3] = ["base", "panel", "raised"];

    #[test]
    fn words_hold_four_and_a_half_to_one_and_marks_three_on_every_surface() {
        for base in SHIPPED {
            let t = Theme::named(base).unwrap();
            for s in SURFACES {
                for text in [
                    "text",
                    "textSoft",
                    "muted",
                    "accentInk",
                    "signalInk",
                    "workingInk",
                    "doneInk",
                    "failureInk",
                ] {
                    let c = contrast(t.token(text), t.token(s));
                    assert!(c >= 4.5, "{base}: {text} on {s} is {c:.2}:1");
                }
            }
            for s in ["base", "panel"] {
                for mark in [
                    "control", "signal", "working", "done", "failure", "idle", "focus", "accent",
                ] {
                    let c = contrast(t.token(mark), t.token(s));
                    assert!(c >= 3.0, "{base}: {mark} on {s} is {c:.2}:1");
                }
            }
            let on_accent = contrast(t.token("onAccent"), t.token("accent"));
            assert!(
                on_accent >= 4.5,
                "{base}: onAccent on accent is {on_accent:.2}:1"
            );
            let term = contrast(t.token("terminalFg"), t.token("terminalBg"));
            assert!(term >= 4.5, "{base}: the terminal's text is {term:.2}:1");
        }
    }

    #[test]
    fn both_shipped_themes_name_the_same_tokens_and_scale() {
        let (d, l) = (
            Theme::named("dark").unwrap(),
            Theme::named("light").unwrap(),
        );
        let keys = |t: &Theme| t.tokens.keys().cloned().collect::<Vec<_>>();
        assert_eq!(keys(&d), keys(&l));
        assert_eq!((&d.text, &d.radius), (&l.text, &l.radius));
        assert_eq!(d.text["body"], json!(13.5));
    }

    #[test]
    fn every_status_has_a_tone_the_theme_draws_and_the_accent_is_none() {
        let tones = Theme::named("dark").unwrap().to_json()["tones"].clone();
        for (word, tone) in STATUS {
            assert!(tones.get(tone).is_some(), "{word}: no tone {tone}");
            assert_ne!(*tone, "accent", "{word} uses the accent");
        }
        let signal: Vec<_> = STATUS
            .iter()
            .filter(|(_, t)| *t == "signal")
            .map(|(w, _)| *w)
            .collect();
        assert_eq!(signal, ["blocked", "stalled", "needs-person", "waiting"]);
    }

    #[test]
    fn a_persons_file_is_laid_over_the_shipped_one_key_by_key() {
        let mine = |name: &str| -> Result<Value, String> {
            Ok(match name {
                "dark" => json!({"tokens": {"accent": "#ff6600"}, "text": {"body": 14}}),
                "dusk" => json!({"base": "dark", "tokens": {"base": "#101010"}}),
                _ => json!({}),
            })
        };
        let t = Theme::resolve(&json!("dark"), &mine).unwrap();
        assert_eq!(t.token("accent"), "#ff6600");
        assert_eq!(t.token("text"), Theme::named("dark").unwrap().token("text"));
        assert_eq!(
            (t.text["body"].clone(), t.text["small"].clone()),
            (json!(14.0), json!(12.0))
        );
        // A theme of the person's own starts from its base, with their changes to that base.
        let d = Theme::resolve(&json!("dusk"), &mine).unwrap();
        assert_eq!((d.name.as_str(), d.appearance.as_str()), ("dusk", "dark"));
        assert_eq!((d.token("base"), d.token("accent")), ("#101010", "#ff6600"));
    }

    #[test]
    fn a_layout_can_override_tokens_but_not_with_nonsense() {
        let none = |_: &str| Ok(json!({}));
        let t = Theme::resolve(
            &json!({"base": "light", "tokens": {"accent": "#ff6600"}}),
            &none,
        )
        .unwrap();
        assert_eq!((t.name.as_str(), t.token("accent")), ("light", "#ff6600"));
        assert!(Theme::check_spec(&json!({"tokens": {"accent": "orange"}})).is_err());
        assert!(Theme::resolve(&json!("sepia"), &none).is_err());
        assert_eq!(Theme::resolve(&Value::Null, &none).unwrap().name, "dark");
        let bad = |_: &str| Ok(json!({"tokens": {"text": "white"}}));
        assert!(
            Theme::resolve(&json!("dark"), &bad)
                .unwrap_err()
                .contains("tokens.text")
        );
        let typo = |_: &str| Ok(json!({"token": {}}));
        assert!(
            Theme::resolve(&json!("dark"), &typo)
                .unwrap_err()
                .contains("`token`")
        );
    }
}
