//! `dispatch-app`: Dispatch's window, a client of the core whose every panel
//! is a mod, and the commands that drive it from a shell.

mod api;
mod app;
mod assets;
mod cli;
mod control;
mod customize;
mod frame;
use app_core::hub;
mod mods;
mod shot;
mod sound;
mod terminal;
mod update;

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if args.is_empty() || args[0] == "open" {
        if let Err(e) = app::run() {
            eprintln!("dispatch-app: {e:#}");
            std::process::exit(1);
        }
        return;
    }
    std::process::exit(cli::main(&args));
}
