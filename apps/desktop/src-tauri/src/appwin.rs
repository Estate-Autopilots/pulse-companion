//! The Vitals OS app window: the whole Vitals OS web app (production by default) in a native window, signed in with this
//! computer's device pairing. The device credential is exchanged for a Vitals OS web session cookie that Rust sets
//! directly in the window's cookie store, so no token ever appears in a URL, in page JavaScript or in history.
//! Remote Vitals OS pages get no native commands (no remote capability exists); only bundled pages talk to Rust.
use crate::companion::{self, Companion};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    path::PathBuf,
    sync::{atomic::{AtomicBool, AtomicU8, Ordering}, Mutex},
    time::{Duration, Instant},
};
use tauri::{
    webview::{Cookie, DownloadEvent, NewWindowResponse, PageLoadEvent, PageLoadPayload},
    AppHandle, Emitter, Manager, Monitor, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent,
};

pub const MAIN: &str = "main";
const COOKIE: &str = "pulse_session";
/// A second automatic sign-in inside this window is not attempted sooner than this, so signing out of Vitals OS in the
/// window (which lands on /login) is respected instead of silently signing back in.
const EXCHANGE_PAUSE: Duration = Duration::from_secs(600);
/// A page that hangs must not keep its window away: after this long the window is shown as it is, on its own ground.
const FIRST_PAGE: Duration = Duration::from_millis(1200);

/// The web session this app got for this computer's pairing. It stays in memory: no page and no file ever holds it.
#[derive(Clone)]
struct WebSession { device: String, site: String, token: String }
/// Whom this computer is signed in as: the company and the person that belong to its pairing.
#[derive(Clone)]
struct Owner { device: String, company: String, person: String }
/// A window that is being opened: its place and its first page come from two sides, and it is shown when both are there.
#[derive(Default)]
struct Coming { placed: bool, loaded: bool, full: bool }

#[derive(Default)]
pub struct AppWindow {
    /// One exchange at a time: every new web session ends the earlier ones of this computer.
    exchanging: Mutex<()>,
    last_exchange: Mutex<Option<(String, Instant)>>,
    cookie_device: Mutex<Option<String>>,
    /// What our own pages last said about their look: 0 nothing yet, 1 light, 2 dark.
    look: AtomicU8,
    /// The window shows the Vitals OS web app, not one of our own pages.
    web: AtomicBool,
    session: Mutex<Option<WebSession>>,
    owner: Mutex<Option<Owner>>,
    /// One new window at a time, and those that are not shown yet.
    building: Mutex<()>,
    coming: Mutex<HashMap<&'static str, Coming>>,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq)]
pub struct Geometry {
    pub x: i32, pub y: i32, pub width: u32, pub height: u32,
    #[serde(default)] pub maximized: bool,
    /// Pixels per point of the screen it stood on; 0 in files of older versions.
    #[serde(default)] pub scale: f64,
}

pub use pulse_desktop_core::navigation::{day_door, outside_link, parse_link, safe_path, Link};

/// A saved window rectangle is used only if it is still mostly on a connected screen.
pub fn usable(g: &Geometry, screens: &[(i32, i32, u32, u32)]) -> bool {
    if g.width < 600 || g.height < 400 || g.width > 20000 || g.height > 20000 { return false; }
    screens.iter().any(|&(x, y, w, h)| {
        let left = g.x.max(x); let top = g.y.max(y);
        let right = (g.x + g.width as i32).min(x + w as i32); let bottom = (g.y + g.height as i32).min(y + h as i32);
        right - left >= 200 && bottom - top >= 120
    })
}

/// Asked through a window, because the system tells about its screens only on the app's main thread.
fn screens(app: &AppHandle) -> Vec<Monitor> { cookie_window(app).and_then(|win| win.available_monitors().ok()).unwrap_or_default() }
fn geometry_file(app: &AppHandle) -> Option<PathBuf> { app.path().app_config_dir().ok().map(|d| d.join("app-window.json")) }
fn load_geometry(app: &AppHandle) -> Option<Geometry> {
    let g: Geometry = serde_json::from_slice(&std::fs::read(geometry_file(app)?).ok()?).ok()?;
    let screens: Vec<_> = screens(app).iter().map(|m| { let a = m.work_area(); (a.position.x, a.position.y, a.size.width, a.size.height) }).collect();
    usable(&g, &screens).then_some(g)
}
fn save_geometry(win: &WebviewWindow) {
    let app = win.app_handle();
    let Some(path) = geometry_file(app) else { return };
    if win.is_minimized().unwrap_or(false) || win.is_fullscreen().unwrap_or(false) || !win.is_visible().unwrap_or(false) { return; }
    let maximized = win.is_maximized().unwrap_or(false);
    let previous: Option<Geometry> = std::fs::read(&path).ok().and_then(|b| serde_json::from_slice(&b).ok());
    let g = if maximized {
        // Keep the last normal rectangle so un-maximizing after a restart returns to it.
        match previous { Some(p) => Geometry { maximized: true, ..p }, None => return }
    } else {
        let (Ok(pos), Ok(size)) = (win.outer_position(), win.inner_size()) else { return };
        Geometry { x: pos.x, y: pos.y, width: size.width, height: size.height, maximized: false, scale: win.scale_factor().unwrap_or(0.0) }
    };
    if previous == Some(g) { return; }
    if let Some(dir) = path.parent() { let _ = std::fs::create_dir_all(dir); }
    let _ = std::fs::write(path, serde_json::to_vec(&g).unwrap_or_default());
}
/// Puts a window where it stood last: first to its screen, so its size is measured there, and once more, because a window
/// that comes to a screen with another scale moves while it changes its size.
fn restore(win: &WebviewWindow, g: &Geometry) {
    #[cfg(target_os = "macos")]
    let (place, size) = {
        // The Mac counts in points: the same numbers mean another place on a screen with another scale.
        let scale = if g.scale > 0.0 { g.scale } else { win.scale_factor().unwrap_or(1.0) };
        (tauri::LogicalPosition::new(f64::from(g.x) / scale, f64::from(g.y) / scale), tauri::LogicalSize::new(f64::from(g.width) / scale, f64::from(g.height) / scale))
    };
    #[cfg(not(target_os = "macos"))]
    let (place, size) = (tauri::PhysicalPosition::new(g.x, g.y), tauri::PhysicalSize::new(g.width, g.height));
    let _ = win.set_position(place);
    let _ = win.set_size(size);
    let _ = win.set_position(place);
}

/// The Vitals OS site of this computer's server; none until the person enters their Vitals OS address.
fn site(app: &AppHandle) -> Option<url::Url> {
    app.state::<Companion>().base().and_then(|base| url::Url::parse(&companion::site(&base)).ok())
}
fn is_local(url: &url::Url) -> bool {
    url.scheme() == "tauri" || matches!(url.host_str(), Some("tauri.localhost")) || matches!(url.scheme(), "about" | "data" | "blob")
}
fn same_site(url: &url::Url, site: &url::Url) -> bool { url.origin() == site.origin() }

/// The script every page in the window gets: app classes for small layout touches and the keyboard paths that
/// work without native access (search, settings). It never reads or sends page data.
const INIT: &str = r#"(()=>{if(window.__pulseApp)return;const mac=/Mac/.test(navigator.platform);
const tag=()=>document.documentElement.classList.add('pulse-desktop-app',mac?'pulse-app-mac':'pulse-app-windows');
if(document.documentElement)tag();else document.addEventListener('DOMContentLoaded',tag);
const focusSearch=()=>{const f=document.querySelector('input[type=search],[role=search] input,input[name=q],input[placeholder*="Search" i],input[aria-label*="Search" i]');if(!f)return false;f.focus();f.select?.();return true;};
const search=()=>{if(focusSearch())return;if(!/^(tauri|about|data|blob):$/.test(location.protocol)&&location.hostname!=='tauri.localhost')location.href='/people#pulse-search';};
const focusLanding=()=>{if(location.hash!=='#pulse-search'||focusSearch())return;const observer=new MutationObserver(()=>{if(focusSearch())observer.disconnect();});observer.observe(document.documentElement,{childList:true,subtree:true});setTimeout(()=>observer.disconnect(),10000);};
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',focusLanding,{once:true});else focusLanding();
window.__pulseApp=Object.freeze({search,back:()=>history.back(),forward:()=>history.forward()});
addEventListener('keydown',e=>{const mod=mac?e.metaKey:e.ctrlKey;if(!mod||e.altKey)return;const k=e.key.toLowerCase();
 if(k==='k'){e.preventDefault();search();}else if(k===','){e.preventDefault();location.href='pulse://settings';}
 else if(!mac&&k==='['){e.preventDefault();history.back();}else if(!mac&&k===']'){e.preventDefault();history.forward();}},true);})();"#;

pub fn window(app: &AppHandle) -> Option<WebviewWindow> { app.get_webview_window(MAIN) }
/// All windows of the app share one cookie store. The quick panel always exists, the app window only once opened.
fn cookie_window(app: &AppHandle) -> Option<WebviewWindow> { window(app).or_else(|| app.get_webview_window(crate::PANEL)) }

/// Opens (or focuses) the app window, optionally at a Vitals OS path.
pub fn open(app: &AppHandle, path: Option<String>) {
    let path = path.and_then(|p| safe_path(&p));
    let Some(win) = window(app) else {
        beside(app, MAIN, build, move |app| go(app, path.unwrap_or_else(|| "/".into())));
        return;
    };
    if !coming(app, MAIN) { reveal(app, &win); }
    if let Some(path) = path { go(app, path); }
}

/// Makes a window beside the page or menu that asked for it: on Windows a web view cannot be made while another one waits
/// for the answer of its call; both would wait for each other and the app would stand still. The new window stays hidden
/// until it stands in its place with its first page in it, so nobody sees it white, empty or jumping. `make` also says
/// whether it opens at full size; `then` runs as soon as the window exists.
pub fn beside(app: &AppHandle, label: &'static str, make: impl FnOnce(&AppHandle) -> Option<(WebviewWindow, bool)> + Send + 'static, then: impl FnOnce(&AppHandle) + Send + 'static) {
    let app = app.clone();
    std::thread::spawn(move || {
        let state = app.state::<AppWindow>();
        {
            let _one = state.building.lock().unwrap_or_else(|e| e.into_inner());
            // Asked twice at once: the first one made it.
            if app.get_webview_window(label).is_none() {
                state.coming.lock().unwrap().insert(label, Coming::default());
                let Some((win, full)) = make(&app) else { state.coming.lock().unwrap().remove(label); return };
                arrive(&win, |c| { c.placed = true; c.full = full; });
            }
        }
        then(&app);
        std::thread::sleep(FIRST_PAGE);
        if let Some(win) = app.get_webview_window(label) { arrive(&win, |c| c.loaded = true); }
    });
}
/// The window is on its way and shows itself in a moment.
pub fn coming(app: &AppHandle, label: &str) -> bool { app.state::<AppWindow>().coming.lock().unwrap().contains_key(label) }
/// For `on_page_load` of a window that was made with `beside`.
pub fn loaded(win: &WebviewWindow, page: &PageLoadPayload<'_>) {
    if matches!(page.event(), PageLoadEvent::Finished) { arrive(win, |c| c.loaded = true); }
}
fn arrive(win: &WebviewWindow, step: impl FnOnce(&mut Coming)) {
    let state = win.state::<AppWindow>();
    let mut coming = state.coming.lock().unwrap();
    let Some(one) = coming.get_mut(win.label()) else { return };
    step(one);
    if !one.placed || !one.loaded { return; }
    let full = one.full;
    coming.remove(win.label());
    drop(coming);
    // Before it is shown: it appears at full size at once.
    if full { let _ = win.maximize(); }
    if win.label() == MAIN { reveal(win.app_handle(), win); return; }
    let _ = win.show();
    let _ = win.set_focus();
}

fn build(app: &AppHandle) -> Option<(WebviewWindow, bool)> {
    let nav_handle = app.clone();
    let (r, g, b) = colour(Ground::Own, dark_now(app));
    let mut builder = WebviewWindowBuilder::new(app, MAIN, WebviewUrl::App("app.html".into()))
        .title("Vitals OS")
        .inner_size(1280.0, 820.0)
        .min_inner_size(880.0, 600.0)
        .visible(false)
        .background_color(tauri::window::Color(r, g, b, 255))
        .initialization_script(INIT)
        .on_navigation(move |url| navigation(&nav_handle, url))
        .on_new_window({ let app = app.clone(); move |url, _features| { new_window(&app, &url); NewWindowResponse::Deny } })
        .on_download({ let app = app.clone(); move |_webview, event| download(&app, event) })
        .on_page_load(|win, page| { win.state::<AppWindow>().web.store(!is_local(page.url()), Ordering::Relaxed); paint(&win); loaded(&win, &page); });
    #[cfg(target_os = "macos")]
    { builder = builder.title_bar_style(tauri::TitleBarStyle::Transparent).hidden_title(true); }
    #[cfg(windows)]
    { builder = builder.effects(tauri::utils::config::WindowEffectsConfig { effects: vec![tauri::window::Effect::Mica], ..Default::default() }); }
    let saved = load_geometry(app);
    if saved.is_none() {
        // First open: 1280×820, or 90% of a smaller screen, centred, so the title bar is always on screen.
        let (w, h) = cookie_window(app).and_then(|win| win.primary_monitor().ok().flatten()).map(|m| { let a = m.work_area(); let s = m.scale_factor(); (a.size.width as f64 / s, a.size.height as f64 / s) }).unwrap_or((1440.0, 900.0));
        builder = builder.inner_size((w * 0.9).min(1280.0).max(880.0), (h * 0.9).min(820.0).max(600.0)).center();
    }
    let win = builder.build().ok()?;
    if let Some(g) = &saved { restore(&win, g); }
    paint(&win);
    let events = win.clone();
    win.on_window_event(move |event| match event {
        WindowEvent::Moved(_) | WindowEvent::Resized(_) => save_geometry(&events),
        WindowEvent::ThemeChanged(_) => paint(&events),
        WindowEvent::CloseRequested { api, .. } => {
            api.prevent_close();
            save_geometry(&events);
            let _ = events.hide();
            #[cfg(target_os = "macos")]
            { let _ = events.app_handle().set_activation_policy(tauri::ActivationPolicy::Accessory); }
        }
        _ => {}
    });
    Some((win, saved.is_some_and(|g| g.maximized)))
}

fn reveal(app: &AppHandle, win: &WebviewWindow) {
    #[cfg(target_os = "macos")]
    { let _ = app.set_activation_policy(tauri::ActivationPolicy::Regular); }
    let _ = app;
    let _ = win.show();
    let _ = win.unminimize();
    let _ = win.set_focus();
}

/// The ground a page stands on. The title bar takes the same colour, so no strip of another colour stands above the page.
#[derive(Clone, Copy)]
pub enum Ground { Own, Settings, Web, #[cfg(windows)] Panel }

/// Own: src/app.css, Settings: --s-bg in src/settings.css, Panel: src/panel-window.css, Web: the web app's canvas.
pub fn colour(page: Ground, dark: bool) -> (u8, u8, u8) {
    match (page, dark) {
        (Ground::Web, false) => (246, 246, 250),
        (Ground::Web, true) => (18, 18, 25),
        #[cfg(windows)]
        (Ground::Panel, false) => (255, 253, 249),
        #[cfg(windows)]
        (Ground::Panel, true) => (31, 27, 42),
        (_, false) => (245, 240, 232),
        (Ground::Own, true) => (18, 16, 24),
        (Ground::Settings, true) => (23, 20, 31),
    }
}
/// The look for a window that does not exist yet, as the quick panel has it.
pub fn dark_now(app: &AppHandle) -> bool { app.get_webview_window(crate::PANEL).is_some_and(|panel| is_dark(&panel)) }

pub fn ground(win: &WebviewWindow, page: Ground, dark: bool) {
    let (r, g, b) = colour(page, dark);
    // On macOS the transparent title bar shows this colour; Windows draws its own bar.
    let _ = win.set_background_color(Some(tauri::window::Color(r, g, b, 255)));
    #[cfg(windows)]
    title_bar(win, (r, g, b), dark);
}

#[cfg(windows)]
fn title_bar(win: &WebviewWindow, (r, g, b): (u8, u8, u8), dark: bool) {
    use windows::Win32::Graphics::Dwm::{DwmSetWindowAttribute, DWMWA_CAPTION_COLOR, DWMWA_TEXT_COLOR, DWMWA_USE_IMMERSIVE_DARK_MODE};
    let Ok(hwnd) = win.hwnd() else { return };
    let colour = |r: u8, g: u8, b: u8| u32::from(r) | u32::from(g) << 8 | u32::from(b) << 16;
    let text = if dark { colour(245, 240, 232) } else { colour(29, 27, 38) };
    for (what, value) in [(DWMWA_USE_IMMERSIVE_DARK_MODE, u32::from(dark)), (DWMWA_CAPTION_COLOR, colour(r, g, b)), (DWMWA_TEXT_COLOR, text)] {
        // Windows 10 does not know the two colours and keeps its own bar.
        let _ = unsafe { DwmSetWindowAttribute(hwnd, what, (&value as *const u32).cast(), 4) };
    }
}

/// The look for a window that opens now: what our pages last said (the person can choose it in Settings), else the system's.
pub fn is_dark(win: &WebviewWindow) -> bool {
    match win.state::<AppWindow>().look.load(Ordering::Relaxed) { 1 => false, 2 => true, _ => matches!(win.theme(), Ok(tauri::Theme::Dark)) }
}

fn paint(win: &WebviewWindow) {
    if win.state::<AppWindow>().web.load(Ordering::Relaxed) { ground(win, Ground::Web, matches!(win.theme(), Ok(tauri::Theme::Dark))); } else { ground(win, Ground::Own, is_dark(win)); }
}

/// Our own pages say on which ground they stand, now and whenever that changes; the title bars follow.
#[tauri::command]
pub fn window_ground(window: WebviewWindow, dark: bool) {
    window.state::<AppWindow>().look.store(if dark { 2 } else { 1 }, Ordering::Relaxed);
    let app = window.app_handle();
    if let Some(main) = app.get_webview_window(MAIN) { paint(&main); }
    if let Some(settings) = app.get_webview_window(crate::SETTINGS) { ground(&settings, Ground::Settings, dark); }
    // On a Mac the panel's window is clear, which makes its round corners.
    #[cfg(windows)]
    if let Some(panel) = app.get_webview_window(crate::PANEL) { ground(&panel, Ground::Panel, dark); }
}

/// Show a state on the bundled app.html (signed out, restoring, offline).
fn local(app: &AppHandle, state: &str, message: Option<&str>) {
    let Some(win) = window(app) else { return };
    let on_local = win.url().map(|u| is_local(&u)).unwrap_or(false);
    if !on_local {
        let state = state.to_string();
        let target = format!("app.html#{state}");
        let _ = win.navigate(tauri::Url::parse(&format!("{}{}", local_origin(), target)).unwrap_or_else(|_| tauri::Url::parse("tauri://localhost/app.html").unwrap()));
    }
    let _ = app.emit_to(MAIN, "pulse:app-state", json!({"state": state, "message": message}));
}
fn local_origin() -> &'static str { if cfg!(windows) { "http://tauri.localhost/" } else { "tauri://localhost/" } }

/// Navigate to a Vitals OS page, signing the window in first when this computer is paired.
pub fn go(app: &AppHandle, path: String) {
    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let companion = app.state::<Companion>();
        for _ in 0..600 {
            if !companion.session()["restoring"].as_bool().unwrap_or(false) { break; }
            local(&app, "restoring", None);
            std::thread::sleep(Duration::from_millis(500));
        }
        let session = companion.session();
        let Some(site) = site(&app).filter(|_| session["signedIn"].as_bool().unwrap_or(false)) else { local(&app, "signed-out", None); return; };
        if !reachable(&site) { local(&app, "offline", None); return; }
        let Some(win) = window(&app) else { return };
        // Browser cookies can outlive the pairing. Establish ownership on this start rather than
        // treating any old web cookie as the current computer's sign-in.
        let owns_cookie = paired_with(&session, app.state::<AppWindow>().cookie_device.lock().unwrap().as_deref().unwrap_or(""), &site);
        let has_cookie = owns_cookie && win.cookies_for_url(site.clone()).map(|c| c.iter().any(|c| c.name() == COOKIE && !c.value().is_empty())).unwrap_or(false);
        if !has_cookie {
            if let Err(message) = exchange(&app, &win, &site) { local(&app, "error", Some(&message)); return; }
        }
        if !paired_with(&companion.session(), session["deviceId"].as_str().unwrap_or(""), &site) {
            local(&app, "error", Some("Your sign-in changed. Open Vitals OS again.")); return;
        }
        if let Ok(target) = site.join(&path) { let _ = win.navigate(target); }
    });
}

fn reachable(site: &url::Url) -> bool {
    let Ok(health) = site.join("/healthz") else { return false };
    reqwest::blocking::Client::builder().timeout(Duration::from_secs(8)).build()
        .and_then(|c| c.get(health).send()).map(|r| r.status().as_u16() < 500).unwrap_or(false)
}

/// Device credential → a 30-day Vitals OS web session for this window only (revoked with the device).
fn paired_with(session: &Value, device: &str, site: &url::Url) -> bool {
    !device.is_empty() && session["signedIn"].as_bool() == Some(true)
        && session["deviceId"].as_str() == Some(device)
        && session["site"].as_str() == Some(site.origin().ascii_serialization().as_str())
}
fn exchange(app: &AppHandle, win: &WebviewWindow, site: &url::Url) -> Result<(), String> {
    let state = app.state::<AppWindow>();
    let asked = Instant::now();
    let _one = state.exchanging.lock().unwrap_or_else(|e| e.into_inner());
    let companion = app.state::<Companion>();
    let session = companion.session();
    let device = session["deviceId"].as_str().ok_or("Sign in to open Vitals OS.")?;
    let changed = "Your sign-in changed. Open Vitals OS again.";
    if !paired_with(&session, device, site) { return Err(changed.to_string()); }
    // The window and the quick panel often ask together when the app starts: the second one takes what the first one got.
    let done = state.last_exchange.lock().unwrap().as_ref().is_some_and(|(of, at)| of == device && *at >= asked);
    if done && web_session(app, device, site).is_some() { return Ok(()); }
    let issued = companion.request_for_device(device, "native/web-session", Some(json!({}))).map_err(|e| {
        if e.signed_out { "This computer was signed out of Vitals OS. Sign in again.".to_string() } else if e.offline { "You’re offline.".to_string() } else { e.message.clone() }
    })?;
    if !paired_with(&companion.session(), device, site) { return Err(changed.to_string()); }
    let token = issued["token"].as_str().filter(|t| t.len() == 43 && t.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')).ok_or("Vitals OS could not open your workspace here. Try again.")?;
    let max_age = issued["maxAge"].as_i64().unwrap_or(2_592_000).clamp(3600, 2_592_000);
    let host = site.host_str().ok_or("Vitals OS address is invalid")?.to_string();
    let cookie = Cookie::build((COOKIE, token.to_string())).domain(host).path("/").secure(site.scheme() == "https").http_only(true)
        .same_site(tauri::webview::cookie::SameSite::Lax).max_age(tauri::webview::cookie::time::Duration::seconds(max_age)).build();
    win.set_cookie(cookie.clone()).map_err(|_| "This window could not keep your Vitals OS sign-in.".to_string())?;
    // Sign-out may clear cookies between the pre-write check and this OS call. No other
    // exchange can write a new pairing's cookie while this one holds the lock, so remove ours.
    if !paired_with(&companion.session(), device, site) {
        let _ = win.delete_cookie(cookie);
        return Err(changed.to_string());
    }
    *state.cookie_device.lock().unwrap() = Some(device.to_string());
    *state.session.lock().unwrap() = Some(WebSession { device: device.to_string(), site: site.origin().ascii_serialization(), token: token.to_string() });
    *state.last_exchange.lock().unwrap() = Some((device.to_string(), Instant::now()));
    Ok(())
}

/// The web session of exactly this pairing and site, when this app already got one.
fn web_session(app: &AppHandle, device: &str, site: &url::Url) -> Option<String> {
    let kept = app.state::<AppWindow>().session.lock().unwrap().clone();
    kept.filter(|s| s.device == device && s.site == site.origin().ascii_serialization()).map(|s| s.token)
}
fn exchanged_recently(app: &AppHandle, device: &str) -> bool {
    app.state::<AppWindow>().last_exchange.lock().unwrap().as_ref().is_some_and(|(of, at)| of == device && at.elapsed() < EXCHANGE_PAUSE)
}

/// Asked once for each pairing, with the computer's own credential, so it is always the company it was paired in.
fn owner(app: &AppHandle, device: &str) -> Result<Owner, companion::CallError> {
    let kept = app.state::<AppWindow>().owner.lock().unwrap().clone();
    if let Some(owner) = kept.filter(|o| o.device == device) { return Ok(owner); }
    let me = app.state::<Companion>().request_for_device(device, "me", None)?;
    let id = |key: &str| me[key].as_str().filter(|v| v.len() == 36 && v.chars().all(|c| c.is_ascii_hexdigit() || c == '-')).map(str::to_string);
    let (Some(company), Some(person)) = (id("org"), id("person")) else { return Err(companion::CallError::status(404, "Vitals OS has no day for this sign-in.")) };
    let owner = Owner { device: device.to_string(), company, person };
    *app.state::<AppWindow>().owner.lock().unwrap() = Some(owner.clone());
    Ok(owner)
}

/// The quick panel's day and the buttons on it: the site's own door, with this computer's web session, always for the
/// company it is paired in. The panel gets the answer with the names of the company and the person, never the session.
/// Call it on a worker thread only: it may wait for the network and for the cookie store.
pub fn web(app: &AppHandle, path: &str, body: Option<Value>, tag: Option<&str>) -> Result<Value, companion::CallError> {
    let companion = app.state::<Companion>();
    let session = companion.session();
    let Some(device) = session["deviceId"].as_str() else { return Err(companion::CallError::signed_out()) };
    let changed = || companion::CallError::status(409, "Your Vitals OS sign-in changed. Try again.");
    let Some(site) = site(app).filter(|site| paired_with(&session, device, site)) else { return Err(changed()) };
    let owner = owner(app, device)?;
    let body = body.map(|mut body| { if let Some(fields) = body.as_object_mut() { fields.insert("org".into(), json!(owner.company)); } body });
    let sign_in = || -> Result<String, companion::CallError> {
        let win = cookie_window(app).ok_or_else(|| companion::CallError::status(0, "Vitals OS is still opening."))?;
        exchange(app, &win, &site).map_err(|message| companion::CallError::status(0, &message))?;
        web_session(app, device, &site).ok_or_else(changed)
    };
    let kept = web_session(app, device, &site);
    let fresh = kept.is_none();
    let token = match kept { Some(token) => token, None => sign_in()? };
    let origin = site.origin().ascii_serialization();
    let mut answer = companion.web(&origin, path, &token, &owner.company, body.as_ref(), tag)?;
    // The session ended. Somebody who has just signed out in the window stays signed out there; otherwise sign in once more.
    let on_sign_in = || window(app).and_then(|win| win.url().ok()).is_some_and(|url| url.path() == "/login");
    if answer.status == 401 && !fresh && !exchanged_recently(app, device) && !on_sign_in() {
        let token = sign_in()?;
        answer = companion.web(&origin, path, &token, &owner.company, body.as_ref(), tag)?;
    }
    if !paired_with(&companion.session(), device, &site) { return Err(changed()); }
    Ok(json!({"status": answer.status, "etag": answer.etag, "time": answer.time, "body": answer.body, "company": owner.company, "person": owner.person}))
}

fn navigation(app: &AppHandle, url: &url::Url) -> bool {
    if is_local(url) { return true; }
    if url.scheme() == "pulse" { crate::deep_link(app, url.as_str()); return false; }
    if site(app).is_some_and(|origin| same_site(url, &origin)) {
        // Landing on /login while this computer is paired: sign the window in again (expired or revoked cookie),
        // unless that just happened, which means the person chose to sign out of the window.
        let session = app.state::<Companion>().session();
        if url.path() == "/login" && session["signedIn"].as_bool().unwrap_or(false) {
            if !exchanged_recently(app, session["deviceId"].as_str().unwrap_or("")) {
                let next = url.query_pairs().find(|(k, _)| k == "next").and_then(|(_, v)| safe_path(&v)).unwrap_or_else(|| "/".into());
                let app = app.clone();
                tauri::async_runtime::spawn_blocking(move || {
                    let (Some(win), Some(site)) = (window(&app), site(&app)) else { return };
                    match exchange(&app, &win, &site) {
                        Ok(()) => { if let Ok(target) = site.join(&next) { let _ = win.navigate(target); } }
                        Err(_) => { if let Ok(login) = site.join("/login?app=1") { let _ = win.navigate(login); } }
                    }
                });
                return false;
            }
        }
        return true;
    }
    if matches!(url.scheme(), "https" | "http" | "mailto" | "tel") { let _ = crate::open_url(url.as_str()); }
    false
}

/// Links that ask for a new window: Vitals OS pages stay in this window, everything else opens in the browser.
fn new_window(app: &AppHandle, url: &url::Url) {
    if site(app).is_some_and(|site| same_site(url, &site)) {
        if let Some(win) = window(app) { let _ = win.navigate(url.clone()); }
    } else if matches!(url.scheme(), "https" | "http" | "mailto") { let _ = crate::open_url(url.as_str()); }
}

/// Files from Vitals OS (chat attachments, exports) go to Downloads without overwriting anything.
fn download(app: &AppHandle, event: DownloadEvent<'_>) -> bool {
    match event {
        DownloadEvent::Requested { url, destination } => {
            let Ok(dir) = app.path().download_dir() else { return true };
            let name = destination.file_name().map(|n| n.to_string_lossy().to_string()).filter(|n| !n.is_empty())
                .or_else(|| url.path_segments().and_then(|mut s| s.next_back().map(str::to_string))).unwrap_or_else(|| "Vitals OS download".into());
            let name: String = name.chars().filter(|c| !matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|')).take(120).collect();
            let mut target = dir.join(&name);
            let (stem, ext) = match name.rsplit_once('.') { Some((s, e)) if !s.is_empty() => (s.to_string(), format!(".{e}")), _ => (name.clone(), String::new()) };
            let mut n = 1;
            while target.exists() && n < 1000 { target = dir.join(format!("{stem} ({n}){ext}")); n += 1; }
            *destination = target;
            true
        }
        DownloadEvent::Finished { success, path, .. } => {
            if success {
                let what = path.as_ref().and_then(|p| p.file_name()).map(|n| n.to_string_lossy().to_string()).unwrap_or_else(|| "Your file".into());
                let _ = crate::notify_now(app, "Download finished", &format!("{what} is in your Downloads folder."));
            }
            true
        }
        _ => true,
    }
}

/// After signing this computer out: the window forgets its web session and shows the sign-in screen.
pub fn signed_out(app: &AppHandle) {
    let state = app.state::<AppWindow>();
    *state.cookie_device.lock().unwrap() = None;
    *state.session.lock().unwrap() = None;
    *state.owner.lock().unwrap() = None;
    if let (Some(win), Some(site)) = (cookie_window(app), site(app)) {
        for c in win.cookies_for_url(site).unwrap_or_default().into_iter().filter(|c| c.name() == COOKIE) { let _ = win.delete_cookie(c); }
    }
    *state.last_exchange.lock().unwrap() = None;
    local(app, "signed-out", None);
}

/// Back, forward, reload, zoom and search for the menus (remote pages need no native access for these).
pub fn command(app: &AppHandle, what: &str) {
    if what == "search" && window(app).is_none() { open(app, Some("/people#pulse-search".into())); return; }
    let Some(win) = window(app) else { return };
    if what == "search" { reveal(app, &win); }
    let script = match what {
        "back" => "history.back()",
        "forward" => "history.forward()",
        "reload" => "location.reload()",
        "search" => "window.__pulseApp?.search()",
        _ => return,
    };
    let _ = win.eval(script);
}
pub fn zoom(app: &AppHandle, step: i32) {
    let Some(win) = window(app) else { return };
    let state = app.state::<Zoom>();
    let mut level = state.0.lock().unwrap();
    *level = if step == 0 { 1.0 } else { (*level + step as f64 * 0.1).clamp(0.5, 2.0) };
    let _ = win.set_zoom(*level);
}
pub struct Zoom(pub Mutex<f64>);
impl Default for Zoom { fn default() -> Self { Self(Mutex::new(1.0)) } }

/// The dock (macOS) or taskbar (Windows) unread badge on the app window.
pub fn badge(app: &AppHandle, unread: u64) {
    let Some(win) = window(app) else { return };
    #[cfg(target_os = "macos")]
    { let _ = win.set_badge_count(if unread > 0 { Some(unread.min(999) as i64) } else { None }); }
    #[cfg(windows)]
    { let _ = win.set_overlay_icon(if unread > 0 { Some(crate::pings::overlay_icon(unread)) } else { None }); }
    #[cfg(not(any(windows, target_os = "macos")))]
    { let _ = (win, unread); }
}

/// The local page asks what to show; it can retry after being offline or after signing in.
#[tauri::command]
pub fn app_window_state(app: AppHandle) -> Value {
    let session = app.state::<Companion>().session();
    json!({"signedIn": session["signedIn"], "restoring": session["restoring"], "site": session["site"], "personName": session["personName"]})
}
#[tauri::command]
pub fn app_window_go(app: AppHandle, path: Option<String>) { go(&app, path.and_then(|p| safe_path(&p)).unwrap_or_else(|| "/".into())); }
#[tauri::command]
pub fn open_app(app: AppHandle, path: Option<String>) { open(&app, path); }

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn a_window_session_belongs_to_the_pairing_and_origin_that_requested_it() {
        let site = url::Url::parse("https://pulse.example").unwrap();
        let session = json!({"signedIn":true,"deviceId":"device-a","site":"https://pulse.example"});
        assert!(paired_with(&session, "device-a", &site));
        assert!(!paired_with(&session, "device-b", &site));
        assert!(!paired_with(&session, "", &site));
        assert!(!paired_with(&json!({"signedIn":false}), "device-a", &site));
        assert!(!paired_with(&session, "device-a", &url::Url::parse("https://other.example").unwrap()));
    }
    #[test]
    fn only_plain_pulse_paths_open() {
        assert_eq!(safe_path("/chats?channel=11111111-1111-4111-8111-111111111111").as_deref(), Some("/chats?channel=11111111-1111-4111-8111-111111111111"));
        assert!(safe_path("//evil.example/x").is_none());
        assert!(safe_path("https://evil.example").is_none());
        assert!(safe_path("/me<script>").is_none());
        assert!(safe_path("/me%3Cscript%3E").is_none());
        assert!(safe_path("/%2Fevil.example").is_none());
        assert!(safe_path("/me%5Cbad").is_none());
        assert!(safe_path("/me%0Abad").is_none());
        assert_eq!(safe_path("/me?section=Your%20month").as_deref(), Some("/me?section=Your%20month"));
        assert!(safe_path("me").is_none());
    }
    #[test]
    fn pulse_links_map_to_pages_settings_and_panel() {
        assert_eq!(parse_link("pulse://chats?channel=abc"), Some(Link::Page("/chats?channel=abc".into())));
        assert_eq!(parse_link("pulse://open/me/requests"), Some(Link::Page("/me/requests".into())));
        assert_eq!(parse_link("pulse://settings/notifications"), Some(Link::Settings(Some("notifications".into()))));
        assert_eq!(parse_link("pulse://settings"), Some(Link::Settings(None)));
        assert_eq!(parse_link("pulse://panel"), Some(Link::Panel));
        assert_eq!(parse_link("pulse://"), Some(Link::Page("/".into())));
        assert_eq!(parse_link("https://pulse.example/chats"), None);
        assert_eq!(parse_link("pulse://chats/<x>"), None);
        assert_eq!(parse_link("pulse://chats/%3Cx%3E"), None);
    }
    #[test]
    fn saved_rectangles_must_be_on_a_screen() {
        let screens = [(0, 0, 1920, 1040)];
        let at = |x, y, width, height| Geometry { x, y, width, height, maximized: false, scale: 1.0 };
        assert!(usable(&at(100, 80, 1280, 820), &screens));
        assert!(!usable(&at(5000, 80, 1280, 820), &screens));
        assert!(!usable(&at(0, 0, 200, 100), &screens));
    }
    #[test]
    fn a_place_saved_by_an_older_version_is_still_read() {
        let old: Geometry = serde_json::from_str(r#"{"x":10,"y":20,"width":1280,"height":820,"maximized":true}"#).unwrap();
        assert_eq!(old, Geometry { x: 10, y: 20, width: 1280, height: 820, maximized: true, scale: 0.0 });
        let new = Geometry { scale: 2.0, ..old };
        assert_eq!(serde_json::from_slice::<Geometry>(&serde_json::to_vec(&new).unwrap()).unwrap(), new);
    }
}
