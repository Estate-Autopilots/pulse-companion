//! Vitals OS Companion connection: the person's device credential (kept in the OS credential store), token-only calls
//! to the native gateway with single-flight refresh, browser pairing ("Sign in with your Vitals OS account") and the
//! username/password fallback. Secrets never reach the web view; it only sees the day and plain error messages.
use reqwest::blocking::Client;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{path::PathBuf, sync::Mutex, time::{Duration, SystemTime, UNIX_EPOCH}};
use pulse_desktop_core::{pairing::{self, Pending}, server::{self, SavedAddress}, startup::{restore_choice, DeferredCredentials, Lookup}};

const SERVICE: &str = "com.pulse.work";
const ENTRY: &str = "companion-device";

#[derive(Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Tokens {
    pub base: String,
    pub access_token: String,
    pub refresh_token: String,
    pub device_id: String,
    #[serde(default)]
    pub person_name: String,
}

/// An error the panel can explain: offline, the outer Access gate, signed out, or its own message.
#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct CallError {
    pub status: u16,
    pub message: String,
    pub gate: bool,
    pub offline: bool,
    pub signed_out: bool,
}
impl CallError {
    pub(crate) fn offline() -> Self { Self { message: "You’re offline. Vitals OS will catch up when you’re back online.".into(), offline: true, ..Default::default() } }
    pub(crate) fn gate() -> Self { Self { message: "Vitals OS does not let apps in yet. Your admin needs to allow app access; until then use Vitals OS in the browser.".into(), gate: true, ..Default::default() } }
    pub(crate) fn status(status: u16, message: &str) -> Self { Self { status, message: message.into(), ..Default::default() } }
    pub(crate) fn signed_out() -> Self { Self { status: 401, message: "This computer was signed out of Vitals OS. Sign in again.".into(), signed_out: true, ..Default::default() } }
    pub fn text(&self) -> String { serde_json::to_string(self).unwrap_or_else(|_| "{\"message\":\"Vitals OS request failed\"}".into()) }
}

/// One answer of the site's own door (`/api/v0`), as the quick panel's day needs it: also the unchanged one (304).
pub struct WebAnswer { pub status: u16, pub etag: Option<String>, pub time: Option<String>, pub body: Value }

struct TwoStep { base: String, challenge: String }

pub struct Companion {
    client: Client,
    tokens: DeferredCredentials<Tokens>,
    refresh: Mutex<()>,
    pairing: Mutex<Option<Pending>>,
    two_step: Mutex<Option<TwoStep>>,
    notice: Mutex<Option<&'static str>>,
    /// The company's Vitals OS gateway, entered on first run or in Settings; there is no built-in default.
    address: SavedAddress,
    /// The company named by the saved server (`native/about`), with the gateway it came from.
    company: Mutex<Option<(String, String)>>,
}

// The OS credential store keeps the device credential. Windows: Credential Manager, which survives updates.
// macOS: the login Keychain through Apple's security tool, so every Vitals OS build (each update has a new code hash and,
// without an Apple Team ID, its own Keychain partition) reads it without a prompt; see core mac_keychain. Older
// builds' own items are read only with Keychain prompts disabled and moved over; if locked, the person signs in again.
#[cfg(target_os = "macos")]
const CURRENT: &str = "companion-device-v3";
#[cfg(target_os = "macos")]
const OLDER: [&str; 2] = ["companion-device-v2", ENTRY];
#[cfg(windows)]
const CURRENT: &str = ENTRY;

#[cfg(any(windows, target_os = "macos"))]
fn keyring_lookup(entry: &str) -> Lookup<Tokens> {
    match keyring::Entry::new(SERVICE, entry).map(|e| e.get_password()) {
        Ok(Ok(secret)) => serde_json::from_str(&secret).map(Lookup::Found).unwrap_or(Lookup::Missing),
        Ok(Err(keyring::Error::NoEntry)) => Lookup::Missing,
        _ => Lookup::Unreadable,
    }
}
#[cfg(target_os = "macos")]
fn lookup(entry: &str) -> Lookup<Tokens> {
    match pulse_desktop_core::mac_keychain::read(SERVICE, entry) {
        Lookup::Found(secret) => serde_json::from_str(&secret).map(Lookup::Found).unwrap_or(Lookup::Missing),
        Lookup::Missing => Lookup::Missing,
        Lookup::Unreadable => Lookup::Unreadable,
    }
}
#[cfg(windows)]
fn lookup(entry: &str) -> Lookup<Tokens> { keyring_lookup(entry) }

#[cfg(any(windows, target_os = "macos"))]
fn load_tokens() -> (Option<Tokens>, Option<&'static str>) {
    #[cfg(target_os = "macos")]
    let older = || { for entry in OLDER { match keyring_lookup(entry) { Lookup::Missing => continue, other => return other } } Lookup::Missing };
    #[cfg(windows)]
    let older = || Lookup::Missing;
    let (tokens, migrate, notice) = restore_choice(lookup(CURRENT), older);
    if migrate { if let Some(t) = &tokens { let _ = save_tokens(t); } }
    (tokens, notice)
}
#[cfg(target_os = "macos")]
fn save_tokens(t: &Tokens) -> Result<(), CallError> {
    pulse_desktop_core::mac_keychain::write(SERVICE, CURRENT, &serde_json::to_string(t).unwrap_or_default())
        .map_err(|_| CallError::status(0, "This computer’s credential store refused to keep the Vitals OS sign-in"))
}
#[cfg(windows)]
fn save_tokens(t: &Tokens) -> Result<(), CallError> {
    keyring::Entry::new(SERVICE, CURRENT)
        .and_then(|e| e.set_password(&serde_json::to_string(t).unwrap_or_default()))
        .map_err(|_| CallError::status(0, "This computer’s credential store refused to keep the Vitals OS sign-in"))
}
#[cfg(any(windows, target_os = "macos"))]
fn forget_tokens() {
    #[cfg(target_os = "macos")]
    {
        pulse_desktop_core::mac_keychain::delete(SERVICE, CURRENT);
        // Older builds' items may sit in another Keychain partition: remove them only if that needs no prompt.
        let quiet = security_framework::os::macos::keychain::SecKeychain::disable_user_interaction().ok();
        for entry in OLDER { if let Ok(e) = keyring::Entry::new(SERVICE, entry) { let _ = e.delete_credential(); } }
        drop(quiet);
    }
    #[cfg(windows)]
    { if let Ok(e) = keyring::Entry::new(SERVICE, CURRENT) { let _ = e.delete_credential(); } }
}

/// Hosted proof that an updated build reads the saved sign-in without a Keychain prompt (see acceptance.rs).
pub fn keychain_acceptance(op: &str) -> Value {
    let synthetic = Tokens { base: "https://acceptance.invalid/api/native/v0".into(), access_token: "a".repeat(43), refresh_token: "r".repeat(43), device_id: "00000000-0000-4000-8000-000000000000".into(), person_name: "Acceptance runner".into() };
    match op {
        "write" => json!({"stored": save_tokens(&synthetic).is_ok()}),
        // An item in the app's own Keychain partition, as builds before 1.0.1 stored it.
        #[cfg(target_os = "macos")]
        "write-legacy" => json!({"stored": keyring::Entry::new(SERVICE, "companion-device-v2").and_then(|e| e.set_password(&serde_json::to_string(&synthetic).unwrap_or_default())).is_ok()}),
        #[cfg(target_os = "macos")]
        "read-legacy" => {
            let quiet = security_framework::os::macos::keychain::SecKeychain::disable_user_interaction().ok();
            let found = match keyring_lookup("companion-device-v2") { Lookup::Found(_) => "found", Lookup::Missing => "missing", Lookup::Unreadable => "unreadable" };
            drop(quiet);
            json!({"read": found, "promptsDisabled": true})
        }
        "read" => {
            #[cfg(target_os = "macos")]
            let quiet = security_framework::os::macos::keychain::SecKeychain::disable_user_interaction().ok();
            #[cfg(any(windows, target_os = "macos"))]
            let found = match lookup(CURRENT) { Lookup::Found(t) => if t.device_id == synthetic.device_id { "found" } else { "other" }, Lookup::Missing => "missing", Lookup::Unreadable => "unreadable" };
            #[cfg(not(any(windows, target_os = "macos")))]
            let found = "unsupported";
            #[cfg(target_os = "macos")]
            drop(quiet);
            json!({"read": found, "promptsDisabled": cfg!(target_os = "macos")})
        }
        "clear" => { forget_tokens(); json!({"cleared": true}) }
        _ => json!({"error": "unknown operation"}),
    }
}

// A pairing that waits for the company's admin is kept next to the device credential (its poll secret collects the
// credential once the admin approves), so a restart keeps waiting.
const PAIRING: &str = "companion-pairing";
#[cfg(target_os = "macos")]
fn keep_pairing(p: Option<&Pending>) {
    match p {
        Some(p) => { let _ = pulse_desktop_core::mac_keychain::write(SERVICE, PAIRING, &serde_json::to_string(p).unwrap_or_default()); }
        None => pulse_desktop_core::mac_keychain::delete(SERVICE, PAIRING),
    }
}
#[cfg(target_os = "macos")]
fn saved_pairing() -> Option<Pending> {
    match pulse_desktop_core::mac_keychain::read(SERVICE, PAIRING) { Lookup::Found(s) => serde_json::from_str(&s).ok(), _ => None }
}
#[cfg(windows)]
fn keep_pairing(p: Option<&Pending>) {
    if let Ok(e) = keyring::Entry::new(SERVICE, PAIRING) { let _ = match p { Some(p) => e.set_password(&serde_json::to_string(p).unwrap_or_default()), None => e.delete_credential() }; }
}
#[cfg(windows)]
fn saved_pairing() -> Option<Pending> { keyring::Entry::new(SERVICE, PAIRING).ok()?.get_password().ok().and_then(|s| serde_json::from_str(&s).ok()) }

// Other systems keep the credential for this run only.
#[cfg(not(any(windows, target_os = "macos")))]
fn load_tokens() -> (Option<Tokens>, Option<&'static str>) { (None, None) }
#[cfg(not(any(windows, target_os = "macos")))]
fn save_tokens(_t: &Tokens) -> Result<(), CallError> { Ok(()) }
#[cfg(not(any(windows, target_os = "macos")))]
fn forget_tokens() {}
#[cfg(not(any(windows, target_os = "macos")))]
fn keep_pairing(_p: Option<&Pending>) {}
#[cfg(not(any(windows, target_os = "macos")))]
fn saved_pairing() -> Option<Pending> { None }

fn now_ms() -> u64 { SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis() as u64) }

pub fn platform() -> &'static str { if cfg!(target_os = "macos") { "macos" } else { "windows" } }

/// "Vitals OS on DESKTOP-4KQ" / "Vitals OS on Asha’s MacBook": what the person sees in Settings → Devices.
pub fn device_name() -> String {
    #[cfg(target_os = "macos")]
    let host = std::process::Command::new("scutil").args(["--get", "ComputerName"]).output().ok().and_then(|o| String::from_utf8(o.stdout).ok());
    #[cfg(not(target_os = "macos"))]
    let host = std::env::var("COMPUTERNAME").ok().or_else(|| std::env::var("HOSTNAME").ok());
    let host: String = host.unwrap_or_default().trim().chars().filter(|c| !c.is_control()).take(60).collect();
    if host.is_empty() { format!("Vitals OS for {}", if cfg!(target_os = "macos") { "Mac" } else { "Windows" }) } else { format!("Vitals OS on {host}") }
}

/// Only the secure Vitals OS address (or a local test server) is accepted.
pub fn check_base(base: &str) -> Result<String, CallError> {
    let url = url::Url::parse(base).map_err(|_| CallError::status(0, &format!("Use the Vitals OS address, e.g. {}", server::EXAMPLE)))?;
    let local = url.scheme() == "http" && matches!(url.host_str(), Some("127.0.0.1") | Some("localhost"));
    if (url.scheme() != "https" && !local) || !url.username().is_empty() || url.password().is_some() || url.query().is_some() || url.fragment().is_some() {
        return Err(CallError::status(0, "Use the secure Vitals OS address (https://…)"));
    }
    Ok(base.trim_end_matches('/').to_string())
}

/// The Vitals OS site that serves this gateway, for "Open Vitals OS" and pairing approval.
pub fn site(base: &str) -> String {
    url::Url::parse(base).map(|u| u.origin().ascii_serialization()).unwrap_or_default()
}

impl Companion {
    pub fn new() -> Self {
        let client = Client::builder()
            .timeout(Duration::from_secs(20))
            .redirect(reqwest::redirect::Policy::none())
            .user_agent(format!("PulseCompanion/{} ({})", env!("CARGO_PKG_VERSION"), platform()))
            .build()
            .expect("HTTP client");
        Self { client, tokens: DeferredCredentials::default(), refresh: Mutex::new(()), pairing: Mutex::new(None), two_step: Mutex::new(None), notice: Mutex::new(None), address: SavedAddress::default(), company: Mutex::new(None) }
    }

    /// Reads the saved Vitals OS address before any window asks for the session.
    pub fn open_address(&self, path: PathBuf) { self.address.open(path); }

    pub fn restore_saved_session(&self) {
        let (tokens, notice) = load_tokens();
        *self.notice.lock().unwrap() = notice;
        self.tokens.finish_restore(tokens);
        // An updated install keeps its sign-in: the restored gateway becomes the saved address, so it never pairs again.
        let restored = self.tokens.lock().unwrap().as_ref().map(|t| t.base.clone());
        let _ = self.address.adopt(restored.as_deref());
        // A computer still waiting for its admin keeps waiting, within the admin's day and on the same address.
        if let Some(saved) = saved_pairing() {
            let mut live = self.pairing.lock().unwrap();
            if restored.is_none() && live.is_none() && saved.resumable(self.address.get().as_deref(), now_ms()) { *live = Some(saved); } else { keep_pairing(None); }
        }
    }

    /// `base` and `site` are null until the person enters their Vitals OS address.
    /// `company` is the name the server gave (null for an older Vitals OS); `awaitingAdmin` is a pairing that waits for the
    /// company's admin (its code and the server's poll interval; never its secret).
    pub fn session(&self) -> Value {
        let saved = self.address.get();
        if self.tokens.is_restoring() { return json!({"signedIn":false,"restoring":true,"base":saved,"site":saved.as_deref().map(site)}); }
        let base = self.base();
        let company = self.company.lock().unwrap().clone().filter(|(from, _)| Some(from) == base.as_ref()).map(|(_, name)| name);
        match self.tokens.lock().unwrap().as_ref() {
            Some(t) => json!({"signedIn": true, "base": t.base, "site": site(&t.base), "personName": t.person_name, "deviceId": t.device_id, "company": company}),
            None => {
                let waiting = self.pairing.lock().unwrap().as_ref().and_then(|p| p.until.map(|until| json!({"code": p.code, "interval": p.interval, "until": until})));
                json!({"signedIn": false, "base": saved, "site": saved.as_deref().map(site), "notice": *self.notice.lock().unwrap(), "company": company, "awaitingAdmin": waiting})
            }
        }
    }
    /// "Join <company> on Vitals OS?": asks the saved server for its company name (once it is known, no further call). An
    /// older Vitals OS without `native/about`, or no answer, leaves it unknown and the panel shows the site's host.
    pub fn about(&self) -> Value {
        if let Some(base) = self.base() {
            if self.company.lock().unwrap().as_ref().is_none_or(|(from, _)| *from != base) {
                let name = self.send(&base, "native/about", None, None, None).ok().and_then(|(status, data)| pairing::company(status, &data));
                *self.company.lock().unwrap() = name.map(|n| (base, n));
            }
        }
        self.session()
    }
    /// Hosted installed-binary probe: public TLS/native admission, with no real credentials or pairing writes.
    pub fn admission_acceptance(&self, address: &str) -> Result<Value, String> {
        let base = server::gateway(address).map_err(|e| e.message())?;
        let (read_status, _) = self.send(&base, "companion", None, None, None).map_err(|_| "Native admission unreachable")?;
        let (refresh_status, _) = self.send(&base, "native/refresh", Some(&json!({"refreshToken":"Z".repeat(43)})), None, None).map_err(|_| "Refresh admission unreachable")?;
        Ok(json!({"host":site(&base),"readDenied":read_status==401,"refreshDenied":refresh_status==401,"signedOutOnly":true,"pairingWrites":0,"attendanceWrites":0}))
    }
    /// The signed-in gateway, else the saved address; none before first run.
    pub fn base(&self) -> Option<String> { self.tokens.lock().unwrap().as_ref().map(|t| t.base.clone()).or_else(|| self.address.get()) }

    /// "Your Vitals OS address": checked with the signed-out probe, then saved. On another server, `leave` signs this
    /// computer out and drops the old server's queued work before the new address is kept.
    pub fn set_address(&self, input: &str, leave: impl FnOnce()) -> Result<Value, CallError> {
        if self.tokens.is_restoring() { return Err(CallError::status(0, "Vitals OS is still opening your saved sign-in. Try again in a moment.")); }
        let gateway = server::probe(&self.client, input).map_err(|e| CallError::status(0, &e.message()))?;
        let signed_in = self.tokens.lock().unwrap().as_ref().map(|t| t.base.clone());
        if self.address.switch(&gateway, signed_in.as_deref(), leave).map_err(|e| CallError::status(0, &e))? {
            self.pair_cancel();
            *self.two_step.lock().unwrap() = None;
        }
        Ok(self.session())
    }
    /// Sign-in only goes to the saved, probed address.
    fn saved_base(&self, base: &str) -> Result<String, CallError> {
        let base = check_base(base)?;
        if self.address.get().as_deref() != Some(base.as_str()) { return Err(CallError::status(0, "Enter your Vitals OS address first")); }
        Ok(base)
    }

    fn send(&self, base: &str, path: &str, body: Option<&Value>, bearer: Option<&str>, session: Option<&str>) -> Result<(u16, Value), CallError> {
        let url = format!("{base}/{path}");
        let mut req = if body.is_some() { self.client.post(&url) } else { self.client.get(&url) };
        req = req.header("x-pulse-client", format!("desktop-{}/{}", platform(), env!("CARGO_PKG_VERSION")));
        if let Some(t) = bearer { req = req.bearer_auth(t); } else if let Some(s) = session { req = req.header("x-pulse-session", s); }
        if let Some(b) = body { req = req.json(b); }
        let resp = req.send().map_err(|_| CallError::offline())?;
        let status = resp.status().as_u16();
        if (300..400).contains(&status) { return Err(CallError::gate()); }
        let json_reply = resp.headers().get("content-type").and_then(|v| v.to_str().ok()).is_some_and(|v| v.contains("json"));
        if !json_reply { return Err(if status >= 500 { CallError::status(status, "Vitals OS is not answering right now") } else { CallError::gate() }); }
        let value: Value = resp.json().map_err(|_| CallError::status(status, "Vitals OS sent an unreadable answer"))?;
        Ok((status, value))
    }
    /// A call to the site's own door with this computer's web session (appwin.rs keeps it; it never reaches a page).
    /// Every call names the company this computer is signed in to: should the session ever have been moved to another
    /// company, the server answers "Not found" instead of the other company's day.
    pub fn web(&self, site: &str, path: &str, token: &str, company: &str, body: Option<&Value>, tag: Option<&str>) -> Result<WebAnswer, CallError> {
        let url = format!("{site}/api/v0/{path}");
        let mut req = if body.is_some() { self.client.post(&url) } else { self.client.get(&url) };
        req = req.header("cookie", format!("pulse_session={token}")).header("origin", site).header("x-pulse-tab-org", company);
        if let Some(tag) = tag { req = req.header("if-none-match", tag); }
        if let Some(body) = body { req = req.json(body); }
        let resp = req.send().map_err(|_| CallError::offline())?;
        let status = resp.status().as_u16();
        let header = |name: &str| resp.headers().get(name).and_then(|v| v.to_str().ok()).map(str::to_string);
        let (etag, time) = (header("etag"), header("x-vitals-time"));
        if status == 304 { return Ok(WebAnswer { status, etag, time, body: Value::Null }); }
        if (300..400).contains(&status) { return Err(CallError::gate()); }
        if !header("content-type").is_some_and(|v| v.contains("json")) {
            return Err(if status >= 500 { CallError::status(status, "Vitals OS is not answering right now") } else { CallError::gate() });
        }
        let body: Value = resp.json().map_err(|_| CallError::status(status, "Vitals OS sent an unreadable answer"))?;
        Ok(WebAnswer { status, etag, time, body })
    }
    fn fail(status: u16, data: &Value) -> CallError {
        CallError::status(status, data["error"].as_str().unwrap_or("Vitals OS refused this request"))
    }

    /// A call with this computer's device credential; one refresh on 401, shared by concurrent callers.
    pub fn request(&self, path: &str, body: Option<Value>) -> Result<Value, CallError> {
        self.request_scoped(None, path, body)
    }
    /// Presence choices belong to the pairing that opted in, including while an account is switching.
    pub fn request_for_device(&self, device: &str, path: &str, body: Option<Value>) -> Result<Value, CallError> {
        self.request_scoped(Some(device), path, body)
    }
    fn request_scoped(&self, expected: Option<&str>, path: &str, body: Option<Value>) -> Result<Value, CallError> {
        let tokens = self.tokens.lock().unwrap().clone().ok_or_else(CallError::signed_out)?;
        if expected.is_some_and(|device| device != tokens.device_id) { return Err(self.changed_session()); }
        let (mut status, mut data) = self.send(&tokens.base, path, body.as_ref(), Some(&tokens.access_token), None)?;
        if self.tokens.lock().unwrap().as_ref().map(|t|&t.device_id)!=Some(&tokens.device_id){return Err(self.changed_session());}
        if status == 401 {
            let fresh = self.refreshed(&tokens)?;
            (status, data) = self.send(&fresh.base, path, body.as_ref(), Some(&fresh.access_token), None)?;
            if self.tokens.lock().unwrap().as_ref().map(|t|&t.device_id)!=Some(&tokens.device_id){return Err(self.changed_session());}
            if status == 401 { self.clear_device(&tokens.device_id); return Err(CallError::signed_out()); }
        }
        if self.tokens.lock().unwrap().as_ref().map(|t|&t.device_id)!=Some(&tokens.device_id){return Err(self.changed_session());}
        if !(200..300).contains(&status) { return Err(Self::fail(status, &data)); }
        Ok(data)
    }
    fn refreshed(&self, used: &Tokens) -> Result<Tokens, CallError> {
        let _one = self.refresh.lock().unwrap();
        let current = self.tokens.lock().unwrap().clone().ok_or_else(CallError::signed_out)?;
        if current.device_id!=used.device_id {return Err(self.changed_session());}
        if current.access_token != used.access_token { return Ok(current); }
        let (status, data) = self.send(&current.base, "native/refresh", Some(&json!({"refreshToken": current.refresh_token})), None, None)?;
        if self.tokens.lock().unwrap().as_ref().map(|t|&t.device_id)!=Some(&current.device_id){return Err(self.changed_session());}
        // A temporary gateway failure must preserve the single-use refresh credential for retry.
        if status == 429 || status >= 500 { return Err(Self::fail(status, &data)); }
        let (Some(access), Some(refresh)) = (data["accessToken"].as_str(), data["refreshToken"].as_str()) else { self.clear_device(&current.device_id); return Err(CallError::signed_out()); };
        if status != 200 { self.clear_device(&current.device_id); return Err(CallError::signed_out()); }
        let next = Tokens { access_token: access.into(), refresh_token: refresh.into(), ..current.clone() };
        let mut live=self.tokens.lock().unwrap();
        if !live.as_ref().is_some_and(|t|t.device_id==current.device_id&&t.refresh_token==current.refresh_token){return Err(CallError::signed_out());}
        save_tokens(&next)?;
        *live = Some(next.clone());
        Ok(next)
    }
    fn store(&self, t: Tokens) -> Result<Value, CallError> {
        *self.notice.lock().unwrap() = None;
        let mut live=self.tokens.lock().unwrap();
        self.tokens.invalidate_restore();
        save_tokens(&t)?;
        *live = Some(t);
        drop(live);
        Ok(self.session())
    }
    fn changed_session(&self) -> CallError {
        if self.tokens.lock().unwrap().is_some() {CallError::status(409,"Your Vitals OS sign-in changed. Try again.")} else {CallError::signed_out()}
    }
    fn clear_device(&self, device: &str) {
        let mut live=self.tokens.lock().unwrap();
        if live.as_ref().is_some_and(|t|t.device_id==device) {self.tokens.invalidate_restore();forget_tokens();*live=None;}
    }
    fn clear(&self) {
        let mut live=self.tokens.lock().unwrap();
        self.tokens.invalidate_restore();
        forget_tokens();
        *live = None;
    }

    /// Browser sign-in, step 1: a short code the person approves on the Vitals OS site.
    pub fn pair_start(&self, base: &str) -> Result<Value, CallError> {
        let base = self.saved_base(base)?;
        let (status, data) = self.send(&base, "native/pair/start", Some(&json!({"platform": platform(), "name": device_name()})), None, None)?;
        if status != 200 { return Err(Self::fail(status, &data)); }
        let (Some(pair_id), Some(poll_secret), Some(code)) = (data["pairId"].as_str(), data["pollSecret"].as_str(), data["code"].as_str()) else { return Err(CallError::status(status, "Vitals OS could not start the sign-in")); };
        let interval = data["interval"].as_u64().unwrap_or(3).clamp(2, 60);
        if let Some(old) = self.pairing.lock().unwrap().replace(Pending { base: base.clone(), pair_id: pair_id.into(), poll_secret: poll_secret.into(), code: code.into(), interval, until: None }) {
            if old.until.is_some() { keep_pairing(None); }
        }
        Ok(json!({"code": code, "verifyUrl": format!("{}/connect?code={code}", site(&base)), "expiresIn": data["expiresIn"], "interval": interval}))
    }
    /// Step 2: ask until approved; the credential is stored here and never shown to the web view. If the company
    /// requires its admin's approval too, the person's approval answers `awaiting_admin` and the wait is kept for a day.
    pub fn pair_poll(&self) -> Result<Value, CallError> {
        let Some(p) = self.pairing.lock().unwrap().clone() else { return Ok(json!({"status": "idle"})) };
        let (status, data) = self.send(&p.base, "native/pair/poll", Some(&json!({"pairId": p.pair_id, "pollSecret": p.poll_secret})), None, None)?;
        if status != 200 {
            // Only a missing/used code is terminal here. A server error during an admin wait must leave the saved
            // 24-hour request intact so the next poll can collect the admin's decision.
            if status == 404 { self.pair_end(&p); }
            return Err(Self::fail(status, &data));
        }
        match data["status"].as_str() {
            Some("approved") => self.pair_end(&p),
            Some("pending") => return Ok(json!({"status": "pending"})),
            Some("awaiting_admin") => {
                let until = p.until.unwrap_or_else(|| now_ms() + pairing::ADMIN_WAIT_MS);
                let mut live = self.pairing.lock().unwrap();
                if let Some(current) = live.as_mut().filter(|c| c.pair_id == p.pair_id && c.until.is_none()) { current.until = Some(until); keep_pairing(Some(current)); }
                return Ok(json!({"status": "awaiting_admin", "until": until}));
            }
            _ => { self.pair_end(&p); return Ok(json!({"status": data["status"]})); }
        }
        let tokens = Tokens { base: p.base, access_token: data["accessToken"].as_str().unwrap_or_default().into(), refresh_token: data["refreshToken"].as_str().unwrap_or_default().into(),
            device_id: data["deviceId"].as_str().unwrap_or_default().into(), person_name: data["person"]["name"].as_str().unwrap_or_default().into() };
        if tokens.access_token.len() != 43 || tokens.refresh_token.len() != 43 { return Err(CallError::status(status, "Vitals OS sent an incomplete sign-in")); }
        let session = self.store(tokens)?;
        Ok(json!({"status": "approved", "session": session}))
    }
    pub fn pair_cancel(&self) {
        if self.pairing.lock().unwrap().take().is_some_and(|p| p.until.is_some()) { keep_pairing(None); }
    }
    /// Ends this pairing (not a newer one started meanwhile), and forgets its saved wait.
    fn pair_end(&self, p: &Pending) {
        let mut live = self.pairing.lock().unwrap();
        if live.as_ref().is_some_and(|c| c.pair_id == p.pair_id) { *live = None; }
        drop(live);
        if p.until.is_some() { keep_pairing(None); }
    }

    /// Fallback for people with a Vitals OS username and password.
    pub fn password(&self, base: &str, username: &str, password: &str) -> Result<Value, CallError> {
        let base = self.saved_base(base)?;
        let (status, data) = self.send(&base, "auth/sign-in", Some(&json!({"username": username, "password": password})), None, None)?;
        if status != 200 { return Err(Self::fail(status, &data)); }
        if data["twoStep"] == true {
            *self.two_step.lock().unwrap() = Some(TwoStep { base, challenge: data["challenge"].as_str().unwrap_or_default().into() });
            return Ok(json!({"twoStep": true}));
        }
        self.enrol(&base, &data)
    }
    pub fn two_step(&self, code: &str) -> Result<Value, CallError> {
        let Some(TwoStep { base, challenge }) = self.two_step.lock().unwrap().take() else { return Err(CallError::status(0, "Start the sign-in again")); };
        let (status, data) = self.send(&base, "auth/two-step", Some(&json!({"challenge": challenge, "code": code})), None, None)?;
        if status != 200 { return Err(Self::fail(status, &data)); }
        self.enrol(&base, &data)
    }
    fn enrol(&self, base: &str, signed_in: &Value) -> Result<Value, CallError> {
        if signed_in["mustChange"] == true { return Err(CallError::status(403, "Choose your own password on the Vitals OS site first, then sign in here.")); }
        let session = signed_in["token"].as_str().ok_or_else(|| CallError::status(0, "Vitals OS did not start a session"))?.to_string();
        let (status, me) = self.send(base, "me", None, None, Some(&session))?;
        if status != 200 { return Err(Self::fail(status, &me)); }
        let (status, device) = self.send(base, "devices", Some(&json!({"name": device_name(), "platform": platform()})), None, Some(&session))?;
        if status != 200 { return Err(Self::fail(status, &device)); }
        let device_id = device["id"].as_str().unwrap_or_default().to_string();
        let (status, issued) = self.send(base, "native/exchange", Some(&json!({"deviceId": device_id})), None, Some(&session))?;
        if status != 200 { return Err(Self::fail(status, &issued)); }
        let _ = self.send(base, "auth/sign-out", Some(&json!({})), None, Some(&session));
        self.store(Tokens { base: base.into(), access_token: issued["accessToken"].as_str().unwrap_or_default().into(), refresh_token: issued["refreshToken"].as_str().unwrap_or_default().into(), device_id, person_name: me["name"].as_str().unwrap_or_default().into() })
    }

    /// Sign out: revoke this device on the server when reachable, and always forget it here.
    pub fn sign_out(&self) -> Value {
        if let Some(t) = self.tokens.lock().unwrap().clone() {
            let _ = self.send(&t.base, &format!("devices/{}/revoke", t.device_id), Some(&json!({})), Some(&t.access_token), None);
        }
        self.clear();
        self.session()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_secure_or_local_addresses() {
        assert_eq!(check_base("https://pulse.example/api/native/v0/").ok().as_deref(), Some("https://pulse.example/api/native/v0"));
        assert!(check_base("http://127.0.0.1:3200/api/native/v0").is_ok());
        assert!(check_base("http://pulse.example/api/native/v0").is_err());
        assert!(check_base("https://a:b@pulse.example/api").is_err());
        assert!(check_base("https://pulse.example/api?x=1").is_err());
        assert_eq!(site("https://pulse.example/api/native/v0"), "https://pulse.example");
    }

    #[test]
    fn errors_serialise_for_the_panel() {
        let e = CallError::gate().text();
        assert!(e.contains("\"gate\":true") && e.contains("does not let apps in yet"));
        assert!(CallError::offline().text().contains("\"offline\":true"));
        assert!(CallError::signed_out().text().contains("\"signedOut\":true"));
    }

    #[test]
    fn temporary_refresh_failures_preserve_the_rotating_credential() {
        use std::io::{Read, Write};
        for status in [429, 503] {
            let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
            let address = listener.local_addr().unwrap();
            let server = std::thread::spawn(move || {
                let (mut stream, _) = listener.accept().unwrap();
                let mut request = [0u8; 4096]; let _ = stream.read(&mut request).unwrap();
                let body = r#"{"error":"Retry later"}"#;
                write!(stream, "HTTP/1.1 {status} Temporary Failure\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len()).unwrap();
            });
            let companion = Companion::new();
            let tokens = Tokens { base: format!("http://{address}"), device_id: "synthetic-device".into(), access_token: "synthetic-expired".into(), refresh_token: "synthetic-refresh".into(), person_name: String::new() };
            companion.tokens.finish_restore(Some(tokens.clone()));
            let error = companion.refreshed(&tokens).err().expect("refresh must fail temporarily");
            assert_eq!(error.status, status); assert!(!error.signed_out);
            assert_eq!(companion.tokens.lock().unwrap().as_ref().unwrap().refresh_token, tokens.refresh_token);
            server.join().unwrap();
        }
    }

    /// A server on this computer that answers the given replies one after another and hands back what it was asked.
    fn answers(replies: Vec<String>) -> (String, std::thread::JoinHandle<Vec<String>>) {
        use std::io::{Read, Write};
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let site = format!("http://{}", listener.local_addr().unwrap());
        let server = std::thread::spawn(move || replies.into_iter().map(|reply| {
            let (mut stream, _) = listener.accept().unwrap();
            let mut request = [0u8; 8192];
            let read = stream.read(&mut request).unwrap();
            stream.write_all(reply.as_bytes()).unwrap();
            String::from_utf8_lossy(&request[..read]).to_lowercase()
        }).collect());
        (site, server)
    }

    #[test]
    fn the_day_names_its_company_and_understands_unchanged() {
        let body = r#"{"today":"2026-12-23"}"#;
        let (site, server) = answers(vec![
            format!("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nETag: \"one\"\r\nX-Vitals-Time: 2026-12-23T04:31:07.412Z\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len()),
            "HTTP/1.1 304 Not Modified\r\nETag: \"one\"\r\nX-Vitals-Time: 2026-12-23T04:32:07.412Z\r\nConnection: close\r\n\r\n".into(),
        ]);
        let companion = Companion::new();
        let company = "11111111-1111-4111-8111-111111111111";
        let first = companion.web(&site, "me/day", "synthetic-session", company, None, None).ok().expect("the day");
        assert_eq!((first.status, first.etag.as_deref(), first.body["today"].as_str()), (200, Some("\"one\""), Some("2026-12-23")));
        let same = companion.web(&site, "me/day", "synthetic-session", company, None, first.etag.as_deref()).ok().expect("unchanged");
        assert_eq!((same.status, same.time.as_deref(), same.body.is_null()), (304, Some("2026-12-23T04:32:07.412Z"), true));
        let asked = server.join().unwrap();
        assert!(asked.iter().all(|r| r.starts_with("get /api/v0/me/day ") && r.contains(&format!("x-pulse-tab-org: {company}")) && r.contains("cookie: pulse_session=synthetic-session")));
        assert!(!asked[0].contains("if-none-match") && asked[1].contains("if-none-match: \"one\""));
    }

    #[test]
    fn a_sign_in_page_instead_of_the_day_is_a_gate() {
        for reply in ["HTTP/1.1 302 Found\r\nLocation: /login\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
            "HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nContent-Length: 2\r\nConnection: close\r\n\r\nhi"] {
            let (site, server) = answers(vec![reply.into()]);
            let error = Companion::new().web(&site, "me/day", "synthetic-session", "company", None, None).err().expect("a gate");
            assert!(error.gate && !error.signed_out);
            server.join().unwrap();
        }
    }

    #[test]
    fn device_names_are_readable() {
        let n = device_name();
        assert!(n.starts_with("Vitals OS ") && n.len() <= 80);
    }
}
