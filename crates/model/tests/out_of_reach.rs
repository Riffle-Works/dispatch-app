//! Following a core on another machine that cannot be reached: the app is
//! told which machine it is, and no core is started on this one instead.
#![cfg(unix)]

use std::os::unix::fs::PermissionsExt;
use std::sync::mpsc;
use std::time::Duration;

use core_client::{CorePaths, Place};
use model::{CoreState, FeedMsg, follow_at};

#[test]
fn a_machine_out_of_reach_is_down_by_name_and_no_core_starts_here() {
    let dir = tempfile::tempdir().unwrap();
    let bin = dir.path().join("dispatch-core");
    let asked = dir.path().join("asked");
    let script = format!(
        "#!/bin/sh\necho \"$*\" >> '{}'\necho 'ssh: connect to host box: timed out' >&2\nexit 255\n",
        asked.display()
    );
    std::fs::write(&bin, script).unwrap();
    std::fs::set_permissions(&bin, std::fs::Permissions::from_mode(0o755)).unwrap();

    let place = Place::On {
        machine: "box".into(),
        bin: bin.clone(),
        paths: CorePaths::new(dir.path(), "work"),
    };
    let (tx, rx) = mpsc::channel();
    let (_handle, _thread) = follow_at(place, vec![bin], move |msg| tx.send(msg).is_ok());
    let state = || match rx.recv_timeout(Duration::from_secs(20)).unwrap() {
        FeedMsg::State(state) => state,
        other => panic!("{other:?}"),
    };
    assert!(matches!(state(), CoreState::Looking));
    match state() {
        CoreState::Down { error, machine } => {
            assert_eq!(machine.as_deref(), Some("box"));
            assert_eq!(error, "ssh: connect to host box: timed out");
        }
        other => panic!("{other:?}"),
    }
    assert_eq!(
        std::fs::read_to_string(asked).unwrap(),
        "connect --on box\n"
    );
}
