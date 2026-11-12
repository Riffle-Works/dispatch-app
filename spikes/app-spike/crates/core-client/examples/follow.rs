//! Subscribes to a real core, adds and removes a project, and prints the mirror.
//! Run with `DISPATCH_CORE_HOME=/tmp/... DISPATCH_SESSION=app-spike DISPATCH_CORE_BIN=...`.

use std::time::{Duration, Instant};

use core_client::{Client, Mirror, Notification};

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let bin = std::env::var("DISPATCH_CORE_BIN").unwrap_or_else(|_| "dispatch-core".into());
    let t = Instant::now();
    let client = Client::connect_or_start(bin.as_ref())?;
    println!("connected-ms {}", t.elapsed().as_millis());
    let status = client.core_status()?;
    println!("core {} {} session={} pid={} seq={}", status.name, status.version, status.session, status.pid, status.seq);
    let notes = client.take_notifications().unwrap();
    let mut mirror = Mirror::from_snapshot(client.events_subscribe()?);
    println!("snapshot seq={} projects={}", mirror.seq, mirror.projects.len());

    let dir = std::env::temp_dir().join(format!("app-spike-follow-{}", std::process::id()));
    std::fs::create_dir_all(&dir)?;
    let added = client.project_add(dir.to_string_lossy().into_owned(), Some("follow-demo".into()))?;
    client.project_remove(added.id.clone())?;
    match client.project_add("/definitely/not/here".into(), None) {
        Err(e) => println!("expected error: {e}"),
        Ok(_) => println!("unexpected success"),
    }
    let deadline = Instant::now() + Duration::from_secs(2);
    while Instant::now() < deadline {
        match notes.recv_timeout(Duration::from_millis(200)) {
            Ok(Notification::Event { seq, event }) => {
                let changed = mirror.apply(seq, &event).map_err(|e| format!("{e:?}"))?;
                println!("event seq={seq} changed={changed} projects={}", mirror.projects.len());
            }
            Ok(other) => println!("{other:?}"),
            Err(_) => {}
        }
        if mirror.seq >= status.seq + 2 {
            break;
        }
    }
    std::fs::remove_dir_all(&dir).ok();
    Ok(())
}
