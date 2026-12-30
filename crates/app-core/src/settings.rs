//! `settings.json`: the person's theme, fonts, zoom, sounds, window title and
//! chosen layout.
//!
//! The shipped `settings.json` holds every default; the person's own file
//! holds only what they changed, and wins key by key (objects merge, anything
//! else replaces). A file that does not parse keeps the last good settings and
//! says why beside itself, like every other file in the app folder.

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

/// The settings the app acts on. Mods read the merged JSON, so a setting a
/// mod invents needs nothing here.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    /// The layout the window opens with, by name.
    pub layout: String,
    /// The theme, by name (`themes/<name>.json`), unless the layout names one.
    pub theme: String,
    /// Scales every size a mod draws through `dispatch.px` and the window's text.
    pub zoom: f32,
    pub font: Fonts,
    pub sounds: Sounds,
    pub core: CoreSettings,
    pub window: WindowSettings,
    pub motion: Motion,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowSettings {
    /// The window's title. `DISPATCH_APP_TITLE` wins over it.
    pub title: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Motion {
    /// Whether mods keep still: `true`, `false`, or `"system"` to follow the
    /// system's reduce-motion setting.
    pub reduce: Value,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Fonts {
    /// The font for words.
    pub ui: String,
    /// The font for ids, paths, commands and terminals.
    pub mono: String,
    /// Text size in points, before zoom.
    pub size: f32,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Sounds {
    pub on: bool,
    /// A system sound's name, played when something starts waiting on you:
    /// a session blocks, or the Overseer flags something.
    pub blocked: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CoreSettings {
    /// A core program to use before looking anywhere else.
    pub bin: Option<String>,
    /// The machine whose core the window works with, as this machine's core
    /// names it; none for this machine's own.
    #[serde(default)]
    pub machine: Option<String>,
}

/// The smallest and largest zoom the app accepts.
pub const ZOOM_RANGE: (f32, f32) = (0.5, 3.0);

impl Settings {
    /// Settings from the shipped defaults with the person's changes on top.
    pub fn resolve(shipped: &Value, personal: &Value) -> Result<Settings, String> {
        let merged = merge(shipped, personal);
        let mut s: Settings = serde_json::from_value(merged).map_err(|e| e.to_string())?;
        if !s.zoom.is_finite() || s.zoom <= 0.0 {
            return Err(format!("zoom must be a positive number, not {}", s.zoom));
        }
        s.zoom = s.zoom.clamp(ZOOM_RANGE.0, ZOOM_RANGE.1);
        if !matches!(&s.motion.reduce, Value::Bool(_)) && s.motion.reduce != "system" {
            return Err(format!(
                "motion.reduce must be true, false or \"system\", not {}",
                s.motion.reduce
            ));
        }
        if !(6.0..=48.0).contains(&s.font.size) {
            return Err(format!(
                "font.size must be between 6 and 48, not {}",
                s.font.size
            ));
        }
        Ok(s)
    }

    /// The window's title: `$DISPATCH_APP_TITLE` when set, else `window.title`.
    pub fn title(&self, env: Option<&str>) -> String {
        env.map(str::trim)
            .filter(|t| !t.is_empty())
            .map_or_else(|| self.window.title.clone(), str::to_owned)
    }

    /// A size in points at this zoom.
    pub fn px(&self, points: f32) -> f32 {
        points * self.zoom
    }
}

/// The settings a command (from a mod, a key or `dispatch-app run`) may change.
/// Anything that names a program, a folder, a URL or a token (`core.bin`,
/// and `core.machine`, which has a command of its own, and
/// whatever is added later) changes only by the person editing settings.json:
/// mods have no other way to run a program, and must not get one here.
pub const SETTABLE: &[&str] = &[
    "layout",
    "theme",
    "window.title",
    "motion.reduce",
    "zoom",
    "font.ui",
    "font.mono",
    "font.size",
    "sounds.on",
    "sounds.blocked",
    "sidebar.pinned",
];

/// Refuses a settings path a command may not change.
pub fn check_settable(path: &str) -> Result<(), String> {
    if SETTABLE.contains(&path) {
        Ok(())
    } else {
        Err(format!(
            "`{path}` cannot be changed by a command; edit settings.json yourself. Commands may change: {}",
            SETTABLE.join(", ")
        ))
    }
}

/// `over` on top of `base`: objects merge key by key, anything else replaces.
pub fn merge(base: &Value, over: &Value) -> Value {
    match (base, over) {
        (Value::Object(b), Value::Object(o)) => {
            let mut out = b.clone();
            for (k, v) in o {
                let merged = out.get(k).map_or_else(|| v.clone(), |old| merge(old, v));
                out.insert(k.clone(), merged);
            }
            Value::Object(out)
        }
        (_, Value::Null) => base.clone(),
        _ => over.clone(),
    }
}

/// Sets `path` (dots between keys, such as `font.size`) in a personal settings
/// object, making objects on the way.
pub fn set_path(personal: &mut Value, path: &str, value: Value) -> Result<(), String> {
    if path.is_empty() || path.split('.').any(str::is_empty) {
        return Err(format!("`{path}` is not a settings path"));
    }
    if !personal.is_object() {
        *personal = Value::Object(Map::new());
    }
    let mut at = personal;
    let mut keys = path.split('.').peekable();
    while let Some(key) = keys.next() {
        let Value::Object(map) = at else {
            return Err(format!(
                "`{path}` goes through a value that is not an object"
            ));
        };
        if keys.peek().is_none() {
            map.insert(key.to_owned(), value);
            return Ok(());
        }
        at = map
            .entry(key.to_owned())
            .or_insert_with(|| Value::Object(Map::new()));
        if !at.is_object() {
            *at = Value::Object(Map::new());
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    fn shipped() -> Value {
        serde_json::from_slice(crate::shipped::file("settings.json").unwrap()).unwrap()
    }

    #[test]
    fn the_shipped_settings_resolve_on_their_own() {
        let s = Settings::resolve(&shipped(), &json!({})).unwrap();
        assert_eq!(s.layout, "default");
        assert_eq!(
            (s.theme.as_str(), s.window.title.as_str()),
            ("dark", "Dispatch")
        );
        assert!((s.zoom - 1.0).abs() < f32::EPSILON);
    }

    #[test]
    fn personal_values_win_key_by_key() {
        let s = Settings::resolve(&shipped(), &json!({"zoom": 1.5, "font": {"size": 15}})).unwrap();
        assert!((s.zoom - 1.5).abs() < f32::EPSILON);
        assert!((s.font.size - 15.0).abs() < f32::EPSILON);
        assert_eq!(
            s.font.mono,
            Settings::resolve(&shipped(), &json!({})).unwrap().font.mono
        );
        assert!((s.px(10.0) - 15.0).abs() < f32::EPSILON);
    }

    #[test]
    fn bad_values_are_refused_and_zoom_is_kept_in_range() {
        assert!(Settings::resolve(&shipped(), &json!({"zoom": "big"})).is_err());
        assert!(Settings::resolve(&shipped(), &json!({"zoom": -1})).is_err());
        assert!(Settings::resolve(&shipped(), &json!({"font": {"size": 200}})).is_err());
        let s = Settings::resolve(&shipped(), &json!({"zoom": 9})).unwrap();
        assert!((s.zoom - ZOOM_RANGE.1).abs() < f32::EPSILON);
    }

    #[test]
    fn the_title_is_the_settings_unless_the_environment_names_one() {
        let s =
            Settings::resolve(&shipped(), &json!({"window": {"title": "Ada's Dispatch"}})).unwrap();
        assert_eq!(s.title(None), "Ada's Dispatch");
        assert_eq!(s.title(Some("Bob's Dispatch")), "Bob's Dispatch");
        assert_eq!(s.title(Some("  ")), "Ada's Dispatch");
        assert!(
            Settings::resolve(&shipped(), &json!({"motion": {"reduce": "sometimes"}})).is_err()
        );
    }

    #[test]
    fn commands_may_change_looks_but_never_the_core_program() {
        assert!(check_settable("zoom").is_ok());
        assert!(check_settable("font.size").is_ok());
        assert!(check_settable("sidebar.pinned").is_ok());
        for p in ["core.bin", "core", "font", "sounds", "anything.else", ""] {
            assert!(check_settable(p).is_err(), "{p}");
        }
    }

    #[test]
    fn a_path_sets_one_value_and_makes_objects_on_the_way() {
        let mut p = json!({"zoom": 2});
        set_path(&mut p, "font.size", json!(14)).unwrap();
        set_path(&mut p, "zoom", json!(1.25)).unwrap();
        assert_eq!(p, json!({"zoom": 1.25, "font": {"size": 14}}));
        assert!(set_path(&mut p, "a..b", json!(1)).is_err());
    }
}
