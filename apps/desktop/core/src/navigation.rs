//! Pure navigation rules used by the native window and checked by ordinary core CI.

/// Only plain Vitals OS paths open in the window, never another origin or encoded markup.
pub fn safe_path(path: &str) -> Option<String> {
    let path = path.trim();
    if !path.starts_with('/') || path.starts_with("//") || path.len() > 600
        || !path.chars().all(|c| c.is_ascii_alphanumeric() || "/-_.~?=&%:+,#".contains(c)) {
        return None;
    }
    // Url::parse escapes markup before this check. Permit escaped identifier characters,
    // but reject markup, controls, separators and nested escaping just like their plain form.
    let bytes = path.as_bytes();
    let query_start = path.find('?');
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' {
            let hi = (*bytes.get(i + 1)? as char).to_digit(16)?;
            let lo = (*bytes.get(i + 2)? as char).to_digit(16)?;
            let decoded = (hi * 16 + lo) as u8;
            let query_space = decoded == b' ' && query_start.is_some_and(|start| i > start);
            if !decoded.is_ascii_alphanumeric() && !b"-_.~".contains(&decoded) && !query_space { return None; }
            i += 3;
        } else { i += 1; }
    }
    Some(path.to_string())
}

/// The calls the quick panel makes for the person's day and its tasks, with the window's web session. `acts` says whether
/// something is sent with the call. Everything else stays closed to the panel.
pub fn day_door(path: &str, acts: bool) -> bool {
    if matches!((path, acts), ("me/day", false) | ("tasks/my-day", false) | ("tasks/my-day/act", true)) { return true; }
    let Some(rest) = path.strip_prefix("tasks/") else { return false };
    let (task, what) = match rest.split_once('/') { Some((task, what)) => (task, Some(what)), None => (rest, None) };
    let named = task.len() == 36 && task.char_indices().all(|(i, c)| if matches!(i, 8 | 13 | 18 | 23) { c == '-' } else { c.is_ascii_hexdigit() });
    named && matches!((what, acts), (None, false) | (Some("versions"), _) | (Some("start" | "blocked"), true))
}

/// A link of a task (footage, script, references) that may open in the person's own browser: a public web address, never
/// another scheme, this computer, a name inside the office network or an address with a sign-in in it.
pub fn outside_link(raw: &str) -> Option<String> {
    let raw = raw.trim();
    if raw.is_empty() || raw.len() > 2000 || raw.chars().any(|c| c.is_control() || c.is_whitespace()) { return None; }
    let url = url::Url::parse(raw).ok()?;
    if !matches!(url.scheme(), "https" | "http") || !url.username().is_empty() || url.password().is_some() { return None; }
    let Some(url::Host::Domain(host)) = url.host() else { return None };
    let host = host.trim_end_matches('.');
    if !host.contains('.') || [".localhost", ".local", ".internal"].iter().any(|end| host.ends_with(end)) { return None; }
    Some(url.to_string())
}

#[derive(Debug, PartialEq)]
pub enum Link { Page(String), Settings(Option<String>), Panel }

pub fn parse_link(raw: &str) -> Option<Link> {
    if raw.chars().any(|c| c.is_control()) { return None; }
    let url = url::Url::parse(raw).ok()?;
    if url.scheme() != "pulse" || !url.username().is_empty() || url.password().is_some() || url.port().is_some() { return None; }
    if !url.path().is_empty() { safe_path(url.path())?; }
    let host = url.host_str().unwrap_or("");
    let rest = url.path().trim_matches('/');
    match host {
        "settings" => Some(Link::Settings((!rest.is_empty()).then(|| rest.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '-').take(32).collect()))),
        "panel" => Some(Link::Panel),
        "" | "open" | "home" if rest.is_empty() => Some(Link::Page("/".into())),
        _ => {
            let base = if host == "open" { format!("/{rest}") } else if rest.is_empty() { format!("/{host}") } else { format!("/{host}/{rest}") };
            let full = match url.query() { Some(q) => format!("{base}?{q}"), None => base };
            safe_path(&full).map(Link::Page)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn pulse_pages_settings_and_panel_keep_their_routes() {
        assert_eq!(parse_link("pulse://chats?channel=abc"), Some(Link::Page("/chats?channel=abc".into())));
        assert_eq!(parse_link("pulse://open/me/requests"), Some(Link::Page("/me/requests".into())));
        assert_eq!(parse_link("pulse://settings/notifications"), Some(Link::Settings(Some("notifications".into()))));
        assert_eq!(parse_link("pulse://settings"), Some(Link::Settings(None)));
        assert_eq!(parse_link("pulse://panel"), Some(Link::Panel));
        assert_eq!(parse_link("pulse://"), Some(Link::Page("/".into())));
        assert_eq!(safe_path("/chats?channel=%61bc").as_deref(), Some("/chats?channel=%61bc"));
        assert_eq!(safe_path("/me?section=Your%20month").as_deref(), Some("/me?section=Your%20month"));
        assert_eq!(safe_path("/me%20path"), None);
    }
    #[test]
    fn encoded_markup_controls_and_other_origins_are_rejected() {
        for raw in ["https://pulse.example/chats", "pulse://chats/<x>", "pulse://chats/%3cx%3e", "pulse://chats/%253Cx%253E", "pulse://chats/%00", "pulse://chats/%0a", "pulse://chats/\nabc", "pulse://open/%2f%2fevil.example", "pulse://chats/%5c", "pulse://chats/%", "pulse://chats/%xy", "pulse://user@chats", "pulse://chats:80", "pulse://settings/%3cx%3e"] {
            assert_eq!(parse_link(raw), None, "{raw}");
        }
        for path in ["//evil.example/x", "https://evil.example", "/me<script>", "me"] { assert_eq!(safe_path(path), None, "{path}"); }
    }
    #[test]
    fn the_panel_reaches_the_day_and_its_tasks_and_nothing_else() {
        let id = "3f2b8c1e-5d4a-4b6f-9a7c-0123456789ab";
        for (path, acts) in [("me/day".to_string(), false), ("tasks/my-day".into(), false), ("tasks/my-day/act".into(), true), (format!("tasks/{id}"), false), (format!("tasks/{id}/versions"), false),
            (format!("tasks/{id}/versions"), true), (format!("tasks/{id}/start"), true), (format!("tasks/{id}/blocked"), true)] {
            assert!(day_door(&path, acts), "{path} {acts}");
        }
        for (path, acts) in [("me/day".to_string(), true), ("tasks/my-day/act".into(), false), (format!("tasks/{id}"), true), (format!("tasks/{id}/start"), false), (format!("tasks/{id}/blocked"), false),
            (format!("tasks/{id}/delete"), true), (format!("tasks/{id}/versions/1"), true), (format!("tasks/{id}/"), false), (format!("tasks/{id}?x=1"), false), (format!("tasks/{id}/../../people"), false),
            ("tasks/".into(), false), ("tasks/../people".into(), false), ("tasks/3f2b8c1e-5d4a-4b6f-9a7c-0123456789a%".into(), false), ("tasks/3f2b8c1e5d4a4b6f9a7c0123456789ab----".into(), false), ("people".into(), false), ("".into(), false)] {
            assert!(!day_door(&path, acts), "{path} {acts}");
        }
    }
    #[test]
    fn a_task_opens_public_web_links_only() {
        assert_eq!(outside_link("https://drive.google.com/drive/folders/abc?usp=sharing").as_deref(), Some("https://drive.google.com/drive/folders/abc?usp=sharing"));
        assert_eq!(outside_link(" http://example.com/a.mp4 ").as_deref(), Some("http://example.com/a.mp4"));
        assert_eq!(outside_link("https://example.com/%22x").as_deref(), Some("https://example.com/%22x"));
        for raw in ["", "example.com/a", "file:///etc/hosts", "javascript:alert(1)", "pulse://settings", "ms-settings:privacy", "https://user@example.com/", "https://user:pass@example.com/", "https://localhost/", "https://127.0.0.1/", "https://2130706433/",
            "https://[::1]/", "https://nas/", "https://nas.local/", "https://nas.local./", "https://db.internal/", "https://a.localhost/", "https://example.com/a b", "https://example.com/\nb"] {
            assert_eq!(outside_link(raw), None, "{raw}");
        }
        assert_eq!(outside_link(&format!("https://example.com/{}", "a".repeat(2000))), None);
    }
}
