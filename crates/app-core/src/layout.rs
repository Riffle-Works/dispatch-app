//! Layout files: which mods sit where in the window, and optionally the theme.
//!
//! ```json
//! {
//!   "theme": "dark",
//!   "root": {"row": [
//!     {"mod": "sessions", "width": 300},
//!     {"column": [
//!       {"stack": ["board", "task", "terminal"]},
//!       {"mod": "statusbar", "height": 28}
//!     ]}
//!   ]}
//! }
//! ```
//!
//! A node is a `row` or `column` of nodes, a `mod` (one panel), or a `stack`
//! (several mods in one place, one shown at a time; `panel.show` picks which).
//! Any node may say `width` or `height` in points, fixed, or `grow`, its share
//! of what is left (default 1). `"card": true` draws a node as a card, inset
//! and rounded, its children without dividers. `"plain": true` lays out a
//! row or column without the dividers between its children. `"with": "<mod>"`
//! draws a node only while that mod is shown (the Overseer's side columns
//! give way when the middle shows another view). `theme` names a theme (or a
//! base with token overrides) for this layout alone; without it the `theme`
//! setting picks.

use serde_json::{Map, Value};

use crate::theme::Theme;

#[derive(Debug, Clone, PartialEq)]
pub struct Layout {
    /// The layout's own theme, as written (a name or `{base, tokens}`), if any.
    pub theme: Option<Value>,
    pub root: Node,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Node {
    pub kind: Kind,
    pub size: Size,
    /// Drawn as a card: inset from the window's edges, rounded, on the
    /// theme's panel, its children side by side without dividers.
    pub card: bool,
    /// Laid out without dividers between its children.
    pub plain: bool,
    /// Drawn only while this mod is shown.
    pub with: Option<String>,
}

#[derive(Debug, Clone, PartialEq)]
pub enum Kind {
    Row(Vec<Node>),
    Column(Vec<Node>),
    Mod(String),
    Stack(Vec<String>),
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Size {
    pub width: Option<f32>,
    pub height: Option<f32>,
    pub grow: f32,
}

impl Default for Size {
    fn default() -> Self {
        Size {
            width: None,
            height: None,
            grow: 1.0,
        }
    }
}

impl Layout {
    /// Reads a layout file's JSON. Errors say where in the file they are.
    pub fn parse(text: &str) -> Result<Layout, String> {
        let v: Value = serde_json::from_str(text).map_err(|e| format!("not JSON: {e}"))?;
        let Value::Object(o) = &v else {
            return Err("a layout is a JSON object with `root` and optionally `theme`".into());
        };
        if let Some(k) = o
            .keys()
            .find(|k| !matches!(k.as_str(), "theme" | "root" | "about"))
        {
            return Err(format!(
                "a layout has no `{k}` (it has `theme`, `root` and `about`)"
            ));
        }
        let theme = o.get("theme").filter(|t| !t.is_null()).cloned();
        Theme::check_spec(theme.as_ref().unwrap_or(&Value::Null))
            .map_err(|e| format!("theme: {e}"))?;
        let root = node(o.get("root").ok_or("a layout needs `root`")?, "root")?;
        Ok(Layout { theme, root })
    }

    /// Every mod the layout places, in order, each once.
    pub fn mods(&self) -> Vec<String> {
        let mut out = Vec::new();
        self.root.walk(&mut |n| match &n.kind {
            Kind::Mod(m) => out.push(m.clone()),
            Kind::Stack(ms) => out.extend(ms.iter().cloned()),
            _ => {}
        });
        let mut seen = std::collections::BTreeSet::new();
        out.retain(|m| seen.insert(m.clone()));
        out
    }

    /// The `with` of the node that places `name` as a plain mod: the mod
    /// that must be shown for it to be drawn.
    pub fn with_of(&self, name: &str) -> Option<String> {
        let mut found = None;
        self.root.walk_with(None, &mut |n, with| {
            if found.is_none()
                && let Kind::Mod(m) = &n.kind
                && m == name
            {
                found = with.map(str::to_owned);
            }
        });
        found
    }

    /// The stack that holds `name`, by the stack's first mod, if one does.
    pub fn stack_of(&self, name: &str) -> Option<Vec<String>> {
        let mut found = None;
        self.root.walk(&mut |n| {
            if let Kind::Stack(ms) = &n.kind
                && found.is_none()
                && ms.iter().any(|m| m == name)
            {
                found = Some(ms.clone());
            }
        });
        found
    }
}

impl Node {
    fn walk(&self, f: &mut dyn FnMut(&Node)) {
        f(self);
        if let Kind::Row(c) | Kind::Column(c) = &self.kind {
            for n in c {
                n.walk(f);
            }
        }
    }

    /// Walks the tree with the innermost `with` that holds each node.
    fn walk_with<'a>(&'a self, with: Option<&'a str>, f: &mut dyn FnMut(&Node, Option<&str>)) {
        let with = self.with.as_deref().or(with);
        f(self, with);
        if let Kind::Row(c) | Kind::Column(c) = &self.kind {
            for n in c {
                n.walk_with(with, f);
            }
        }
    }
}

fn node(v: &Value, at: &str) -> Result<Node, String> {
    let Value::Object(o) = v else {
        return Err(format!(
            "{at}: a node is an object with `row`, `column`, `mod` or `stack`"
        ));
    };
    let size = size(o, at)?;
    let kinds: Vec<&str> = ["row", "column", "mod", "stack"]
        .into_iter()
        .filter(|k| o.contains_key(*k))
        .collect();
    let [kind] = kinds.as_slice() else {
        return Err(format!(
            "{at}: a node needs exactly one of `row`, `column`, `mod` or `stack`"
        ));
    };
    if let Some(k) = o.keys().find(|k| {
        !matches!(
            k.as_str(),
            "row"
                | "column"
                | "mod"
                | "stack"
                | "width"
                | "height"
                | "grow"
                | "card"
                | "plain"
                | "with"
        )
    }) {
        return Err(format!("{at}: a node has no `{k}`"));
    }
    let kind = match *kind {
        "row" | "column" => {
            let items = o[*kind]
                .as_array()
                .ok_or_else(|| format!("{at}.{kind}: a list of nodes"))?;
            if items.is_empty() {
                return Err(format!("{at}.{kind}: an empty {kind}"));
            }
            let children = items
                .iter()
                .enumerate()
                .map(|(i, c)| node(c, &format!("{at}.{kind}[{i}]")))
                .collect::<Result<Vec<_>, _>>()?;
            if *kind == "row" {
                Kind::Row(children)
            } else {
                Kind::Column(children)
            }
        }
        "mod" => Kind::Mod(mod_name(&o["mod"], &format!("{at}.mod"))?),
        _ => {
            let items = o["stack"]
                .as_array()
                .ok_or_else(|| format!("{at}.stack: a list of mod names"))?;
            if items.is_empty() {
                return Err(format!("{at}.stack: an empty stack"));
            }
            Kind::Stack(
                items
                    .iter()
                    .enumerate()
                    .map(|(i, m)| mod_name(m, &format!("{at}.stack[{i}]")))
                    .collect::<Result<_, _>>()?,
            )
        }
    };
    let card = match o.get("card") {
        None => false,
        Some(Value::Bool(b)) => *b,
        Some(_) => return Err(format!("{at}.card: true or false")),
    };
    let plain = match o.get("plain") {
        None => false,
        Some(Value::Bool(b)) => *b,
        Some(_) => return Err(format!("{at}.plain: true or false")),
    };
    let with = o
        .get("with")
        .map(|w| mod_name(w, &format!("{at}.with")))
        .transpose()?;
    Ok(Node {
        kind,
        size,
        card,
        plain,
        with,
    })
}

fn size(o: &Map<String, Value>, at: &str) -> Result<Size, String> {
    let num = |k: &str| -> Result<Option<f32>, String> {
        match o.get(k) {
            None => Ok(None),
            Some(v) => match serde_json::from_value::<f32>(v.clone()) {
                Ok(n) if n.is_finite() && n >= 0.0 => Ok(Some(n)),
                _ => Err(format!("{at}.{k}: a number of points, 0 or more")),
            },
        }
    };
    Ok(Size {
        width: num("width")?,
        height: num("height")?,
        grow: num("grow")?.unwrap_or(1.0),
    })
}

/// A mod's name is its folder's name: letters, digits, `-` and `_`.
pub fn mod_name(v: &Value, at: &str) -> Result<String, String> {
    let name = v.as_str().ok_or_else(|| format!("{at}: a mod's name"))?;
    if valid_name(name) {
        Ok(name.to_owned())
    } else {
        Err(format!(
            "{at}: `{name}` is not a mod name (letters, digits, `-` and `_`)"
        ))
    }
}

/// Whether `name` can be a mod's or a layout's file name.
pub fn valid_name(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 64
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_shipped_layouts_parse() {
        for (path, bytes) in crate::shipped::SHIPPED
            .iter()
            .filter(|(p, _)| p.starts_with("layouts/"))
        {
            let layout = Layout::parse(std::str::from_utf8(bytes).unwrap())
                .unwrap_or_else(|e| panic!("{path}: {e}"));
            assert!(!layout.mods().is_empty(), "{path} places no mods");
        }
    }

    #[test]
    fn a_layout_reads_rows_columns_stacks_and_sizes() {
        let l = Layout::parse(
            r#"{"theme": "light", "root": {"row": [{"mod": "a", "width": 200}, {"column": [{"stack": ["b", "c"], "grow": 3}, {"mod": "d", "height": 24}]}]}}"#,
        )
        .unwrap();
        assert_eq!(l.mods(), ["a", "b", "c", "d"]);
        assert_eq!(l.stack_of("c"), Some(vec!["b".into(), "c".into()]));
        assert_eq!(l.stack_of("a"), None);
        let Kind::Row(row) = &l.root.kind else {
            panic!()
        };
        assert_eq!(row[0].size.width, Some(200.0));
        let Kind::Column(col) = &row[1].kind else {
            panic!()
        };
        assert!((col[0].size.grow - 3.0).abs() < f32::EPSILON);
    }

    #[test]
    fn a_node_can_be_plain_and_shown_with_another_mod() {
        let l = Layout::parse(
            r#"{"root": {"row": [{"mod": "side", "with": "main"}, {"stack": ["main", "other"]}], "plain": true}}"#,
        )
        .unwrap();
        assert!(l.root.plain);
        assert_eq!(l.with_of("side").as_deref(), Some("main"));
        assert_eq!(l.with_of("main"), None);
        assert!(
            Layout::parse(r#"{"root": {"mod": "a", "with": "b c"}}"#)
                .unwrap_err()
                .contains("root.with")
        );
    }

    #[test]
    fn errors_say_where_they_are() {
        let e = |t: &str| Layout::parse(t).unwrap_err();
        assert!(e("{").starts_with("not JSON"));
        assert!(
            e(r#"{"root": {"row": [{"mod": "a"}, {"mod": "b c"}]}}"#).contains("root.row[1].mod")
        );
        assert!(e(r#"{"root": {"row": [], "mod": "a"}}"#).contains("exactly one"));
        assert!(e(r#"{"root": {"column": []}}"#).contains("empty column"));
        assert!(e(r#"{"root": {"mod": "a", "wdith": 3}}"#).contains("no `wdith`"));
        assert!(e(r#"{"root": {"mod": "a"}, "them": "dark"}"#).contains("no `them`"));
        assert!(e(r#"{"root": {"mod": "a", "width": -1}}"#).contains("root.width"));
    }
}
