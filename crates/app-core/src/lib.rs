//! The app's core, without the drawing: the app folder and its shipped files,
//! layouts, themes, commands, keys and settings. Everything here takes values
//! and returns values, so it tests without a window.

pub mod attachments;
pub mod commands;
pub mod home;
pub mod hub;
pub mod keys;
pub mod layout;
pub mod settings;
pub mod shipped;
pub mod theme;

pub use home::{AppHome, Origin};
