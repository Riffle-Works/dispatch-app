//! The sessions list drawn natively in Rust: the baseline a mod is compared with.

use gpui::{Context, Entity, IntoElement, ParentElement, Render, Styled, Window, div, px, rgb};

use crate::model::Model;

pub struct ListView {
    pub model: Entity<Model>,
}

pub fn status_color(status: &str) -> u32 {
    match status {
        "blocked" => 0xe5534b,
        "working" => 0xd29922,
        "done" => 0x57ab5a,
        _ => 0x768390,
    }
}

impl Render for ListView {
    fn render(&mut self, _window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let m = self.model.read(cx);
        let projects = m.core.as_ref().map(|c| c.projects.clone()).unwrap_or_default();
        let header = |t: String| div().text_size(px(11.)).text_color(rgb(0x768390)).py_1().child(t);
        div()
            .flex()
            .flex_col()
            .size_full()
            .p_3()
            .gap_1()
            .text_size(px(13.))
            .child(header(match (&m.core, &m.core_error) {
                (_, Some(e)) => format!("CORE DOWN: {e}"),
                (Some(c), _) => format!("PROJECTS (dispatch-core, seq {})", c.seq),
                _ => "PROJECTS (connecting)".into(),
            }))
            .children(projects.into_iter().map(|p| div().child(format!("{}  {}", p.name, p.path))))
            .child(header(match (&m.stub, &m.stub_error) {
                (_, Some(e)) => format!("STUB DOWN: {e}"),
                (Some(s), _) => format!("SESSIONS (stub, seq {})", s.seq),
                _ => "SESSIONS (connecting)".into(),
            }))
            .children(m.sessions().iter().map(|s| {
                div()
                    .flex()
                    .gap_2()
                    .items_center()
                    .child(div().size(px(8.)).rounded(px(4.)).bg(rgb(status_color(&s.status))))
                    .child(div().w(px(90.)).child(s.label.clone()))
                    .child(div().w(px(60.)).text_color(rgb(0x768390)).child(s.agent.clone()))
                    .child(div().w(px(70.)).child(s.status.clone()))
                    .child(div().w(px(70.)).child(format!("${:.3}", s.cost_usd)))
                    .child(div().flex_1().overflow_hidden().text_color(rgb(0x9da7b3)).child(s.last_line.clone()))
            }))
    }
}
