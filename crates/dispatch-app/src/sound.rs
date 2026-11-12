//! A sound when a session starts waiting on the person. The app plays it
//! because it can happen while no mod is watching (herdr's second question).

use std::path::PathBuf;

use app_core::settings::Settings;
use model::Change;

/// The sound to play for a change, if the person wants one.
pub fn for_change(change: &Change, settings: &Settings) -> Option<PathBuf> {
    if change.newly_blocked.is_empty() || !settings.sounds.on {
        return None;
    }
    let name = settings.sounds.blocked.as_deref()?;
    if name.is_empty() || name.contains('/') || name.contains("..") {
        return None;
    }
    Some(PathBuf::from(format!("/System/Library/Sounds/{name}.aiff")))
}

/// Plays a sound file without waiting for it.
pub fn play(path: &std::path::Path) {
    if !path.is_file() {
        return;
    }
    if let Ok(mut child) = std::process::Command::new("/usr/bin/afplay")
        .arg(path)
        .spawn()
    {
        std::thread::spawn(move || child.wait().ok());
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    fn settings(over: &serde_json::Value) -> Settings {
        let shipped: serde_json::Value =
            serde_json::from_slice(app_core::shipped::file("settings.json").unwrap()).unwrap();
        Settings::resolve(&shipped, over).unwrap()
    }

    #[test]
    fn a_session_turning_blocked_plays_the_chosen_sound_unless_sounds_are_off() {
        let blocked = Change {
            newly_blocked: vec!["s1".into()],
            ..Change::default()
        };
        assert_eq!(
            for_change(&blocked, &settings(&json!({}))),
            Some(PathBuf::from("/System/Library/Sounds/Glass.aiff"))
        );
        assert_eq!(
            for_change(&blocked, &settings(&json!({"sounds": {"on": false}}))),
            None
        );
        assert_eq!(
            for_change(&blocked, &settings(&json!({"sounds": {"blocked": ""}}))),
            None
        );
        assert_eq!(
            for_change(&blocked, &settings(&json!({"sounds": {"blocked": "../x"}}))),
            None
        );
        assert_eq!(for_change(&Change::default(), &settings(&json!({}))), None);
    }
}
