//! `keys.json`: what every key does.
//!
//! A key file maps a key, or a sequence of keys separated by spaces (`g t`),
//! to a command: `"cmd-k": "palette.open"`, or with arguments,
//! `"cmd-1": {"command": "layout.use", "args": {"name": "default"}}`, or
//! `null` to unbind a shipped key. The person's file is laid over the shipped
//! one key by key.
//!
//! One key is not in any file and nothing can rebind it: `ESCAPE_KEY` always
//! returns to the default layout, so a key file that binds everything away is
//! still escapable.

use std::collections::BTreeMap;

use serde_json::{Map, Value};

/// The key nothing can rebind.
pub const ESCAPE_KEY: &str = "cmd-escape";
/// What it runs.
pub const ESCAPE_COMMAND: &str = "layout.reset";

/// Modifiers in the order a key is written.
const MODIFIERS: [&str; 5] = ["ctrl", "alt", "shift", "cmd", "fn"];

/// One key press: its modifiers and its key, written canonically as
/// `ctrl-alt-shift-cmd-k`.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct Stroke(String);

impl Stroke {
    /// Parses `cmd-shift-k`, `Shift+Cmd+K` or `k`. Modifier names may be
    /// `cmd`/`super`/`meta`, `ctrl`/`control`, `alt`/`option`/`opt`.
    pub fn parse(text: &str) -> Result<Stroke, String> {
        let text = text.trim();
        if text.is_empty() {
            return Err("an empty key".into());
        }
        let parts: Vec<&str> = if text == "-" || text == "+" {
            vec![text]
        } else {
            split_parts(text)
        };
        let (key, mods) = parts.split_last().ok_or("an empty key")?;
        let mut held = [false; MODIFIERS.len()];
        for m in mods {
            let i = match m.to_ascii_lowercase().as_str() {
                "ctrl" | "control" => 0,
                "alt" | "option" | "opt" => 1,
                "shift" => 2,
                "cmd" | "super" | "meta" | "command" => 3,
                "fn" => 4,
                other => return Err(format!("`{other}` in `{text}` is not a modifier")),
            };
            held[i] = true;
        }
        let key = key.to_ascii_lowercase();
        let key = match key.as_str() {
            "esc" => "escape".to_owned(),
            "return" => "enter".to_owned(),
            " " => "space".to_owned(),
            _ => key,
        };
        let mut out = String::new();
        for (i, m) in MODIFIERS.iter().enumerate() {
            if held[i] {
                out.push_str(m);
                out.push('-');
            }
        }
        out.push_str(&key);
        Ok(Stroke(out))
    }

    /// A stroke from the window's own key event: the modifiers held, by
    /// name, and the key.
    pub fn from_parts(held: &[&str], key: &str) -> Stroke {
        let mut out = String::new();
        for m in MODIFIERS {
            if held.contains(&m) {
                out.push_str(m);
                out.push('-');
            }
        }
        out.push_str(&key.to_ascii_lowercase());
        Stroke(out)
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }

    /// Whether the stroke holds ctrl or cmd: such keys work while typing.
    pub fn is_chord(&self) -> bool {
        self.0.starts_with("ctrl-") || self.0.contains("cmd-")
    }
}

/// Splits on `-` or `+`, keeping a trailing `-`/`+` as the key (`cmd--`).
fn split_parts(text: &str) -> Vec<&str> {
    let mut parts: Vec<&str> = text.split(['-', '+']).collect();
    if parts.len() >= 2 && parts[parts.len() - 1].is_empty() && parts[parts.len() - 2].is_empty() {
        parts.pop();
        let last = parts.len() - 1;
        parts[last] = &text[text.len() - 1..];
    }
    parts
}

/// What a key runs.
#[derive(Debug, Clone, PartialEq)]
pub struct Binding {
    pub command: String,
    pub args: Value,
}

/// The bindings in force: the shipped file with the person's laid over it.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Keymap {
    bindings: BTreeMap<Vec<Stroke>, Binding>,
}

/// What a key press means, given the keys pressed before it.
#[derive(Debug, Clone, PartialEq)]
pub enum Resolved {
    Run(Binding),
    /// The keys so far begin a longer sequence: wait for the next one.
    Pending,
    None,
}

impl Keymap {
    /// The shipped keys with the person's on top. Errors name the key.
    pub fn resolve(shipped: &Value, personal: &Value) -> Result<Keymap, String> {
        let mut map = Keymap::default();
        for file in [shipped, personal] {
            let Value::Object(entries) = file else {
                return Err("a key file must be a JSON object of key: command".into());
            };
            map.layer(entries)?;
        }
        Ok(map)
    }

    fn layer(&mut self, entries: &Map<String, Value>) -> Result<(), String> {
        for (keys, target) in entries {
            if keys.starts_with("//") {
                continue;
            }
            let seq = keys
                .split_whitespace()
                .map(Stroke::parse)
                .collect::<Result<Vec<_>, _>>()?;
            if seq.is_empty() {
                return Err("an empty key".into());
            }
            let binding = match target {
                Value::Null => {
                    self.bindings.remove(&seq);
                    continue;
                }
                Value::String(c) => Binding {
                    command: c.clone(),
                    args: Value::Object(Map::new()),
                },
                Value::Object(o) => Binding {
                    command: o
                        .get("command")
                        .and_then(Value::as_str)
                        .ok_or_else(|| format!("`{keys}` names no command"))?
                        .to_owned(),
                    args: o
                        .get("args")
                        .cloned()
                        .unwrap_or_else(|| Value::Object(Map::new())),
                },
                _ => return Err(format!("`{keys}` must name a command, an object or null")),
            };
            self.bindings.insert(seq, binding);
        }
        Ok(())
    }

    /// What `pressed` (the keys of a sequence so far, the newest last) runs.
    /// The escape key is answered before any binding is read.
    pub fn lookup(&self, pressed: &[Stroke]) -> Resolved {
        if pressed.last().is_some_and(|k| k.as_str() == ESCAPE_KEY) {
            return Resolved::Run(Binding {
                command: ESCAPE_COMMAND.into(),
                args: Value::Object(Map::new()),
            });
        }
        if let Some(b) = self.bindings.get(pressed) {
            return Resolved::Run(b.clone());
        }
        let longer = self
            .bindings
            .keys()
            .any(|k| k.len() > pressed.len() && k[..pressed.len()] == *pressed);
        if longer {
            Resolved::Pending
        } else {
            Resolved::None
        }
    }

    /// Every binding, as `(keys, command, args)`, for `dispatch-app keys` and mods.
    pub fn list(&self) -> Vec<(String, String, Value)> {
        let mut out: Vec<(String, String, Value)> = self
            .bindings
            .iter()
            .map(|(k, b)| {
                let keys = k.iter().map(Stroke::as_str).collect::<Vec<_>>().join(" ");
                (keys, b.command.clone(), b.args.clone())
            })
            .collect();
        out.push((
            ESCAPE_KEY.into(),
            ESCAPE_COMMAND.into(),
            Value::Object(Map::new()),
        ));
        out
    }

    /// The commands bound, for checking them against the command list.
    pub fn commands(&self) -> impl Iterator<Item = &Binding> {
        self.bindings.values()
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    fn s(k: &str) -> Stroke {
        Stroke::parse(k).unwrap()
    }

    #[test]
    fn strokes_are_written_one_way() {
        assert_eq!(s("Shift+Cmd+K").as_str(), "shift-cmd-k");
        assert_eq!(s("cmd-shift-k"), s("shift-cmd-k"));
        assert_eq!(s("super-1").as_str(), "cmd-1");
        assert_eq!(s("cmd--").as_str(), "cmd--");
        assert_eq!(s("cmd-=").as_str(), "cmd-=");
        assert_eq!(s("esc").as_str(), "escape");
        assert_eq!(Stroke::from_parts(&["cmd", "shift"], "K"), s("cmd-shift-k"));
        assert!(Stroke::parse("hyper-k").is_err());
        assert!(s("cmd-k").is_chord() && !s("g").is_chord() && !s("shift-g").is_chord());
    }

    #[test]
    fn the_person_overrides_and_unbinds_shipped_keys() {
        let shipped = json!({"cmd-k": "palette.open", "cmd-1": {"command": "layout.use", "args": {"name": "default"}}});
        let personal = json!({"cmd-k": "zoom.in", "cmd-1": null});
        let map = Keymap::resolve(&shipped, &personal).unwrap();
        assert_eq!(
            map.lookup(&[s("cmd-k")]),
            Resolved::Run(Binding {
                command: "zoom.in".into(),
                args: json!({})
            })
        );
        assert_eq!(map.lookup(&[s("cmd-1")]), Resolved::None);
    }

    #[test]
    fn sequences_wait_for_their_next_key() {
        let map = Keymap::resolve(
            &json!({"g t": {"command": "panel.show", "args": {"mod": "board"}}}),
            &json!({}),
        )
        .unwrap();
        assert_eq!(map.lookup(&[s("g")]), Resolved::Pending);
        assert!(
            matches!(map.lookup(&[s("g"), s("t")]), Resolved::Run(b) if b.args == json!({"mod": "board"}))
        );
        assert_eq!(map.lookup(&[s("g"), s("x")]), Resolved::None);
    }

    #[test]
    fn a_key_file_that_binds_everything_away_is_still_escapable() {
        // Every key a person could write, the escape key included, bound to nothing useful.
        let mut hostile = Map::new();
        for k in [
            "cmd-escape",
            "escape",
            "cmd-shift-escape",
            "ctrl-cmd-escape",
        ] {
            hostile.insert(k.into(), json!("app.quit"));
        }
        for c in 'a'..='z' {
            for m in ["", "cmd-", "ctrl-", "cmd-shift-", "alt-"] {
                hostile.insert(format!("{m}{c}"), Value::Null);
            }
        }
        let map = Keymap::resolve(&json!({}), &Value::Object(hostile)).unwrap();
        assert_eq!(
            map.lookup(&[s("cmd-escape")]),
            Resolved::Run(Binding {
                command: ESCAPE_COMMAND.into(),
                args: json!({})
            })
        );
        // Even in the middle of a sequence.
        let map = Keymap::resolve(&json!({"g t": "app.quit"}), &json!({})).unwrap();
        assert!(
            matches!(map.lookup(&[s("g"), s("cmd-escape")]), Resolved::Run(b) if b.command == ESCAPE_COMMAND)
        );
    }

    #[test]
    fn errors_name_the_key() {
        let e = Keymap::resolve(&json!({}), &json!({"hyper-k": "x"})).unwrap_err();
        assert!(e.contains("hyper"), "{e}");
        let e = Keymap::resolve(&json!({}), &json!({"cmd-k": 3})).unwrap_err();
        assert!(e.contains("cmd-k"), "{e}");
        assert!(Keymap::resolve(&json!([]), &json!({})).is_err());
    }
}
