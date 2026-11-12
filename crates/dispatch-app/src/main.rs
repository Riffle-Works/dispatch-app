//! The Dispatch app.

fn main() {
    gpui_platform::application().run(|cx: &mut gpui::App| cx.quit());
}
