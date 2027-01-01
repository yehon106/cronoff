// Cronoff Native backend: runs real programs for any language described by a JSON config.
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::{
    collections::HashMap,
    path::{Path, PathBuf},
    process::Stdio,
    sync::{
        atomic::{AtomicU64, AtomicUsize, Ordering},
        Arc, Mutex as StdMutex,
    },
    time::Duration,
};
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    process::{ChildStdin, Command},
    sync::Mutex,
};

#[cfg(windows)]
use std::os::windows::process::CommandExt as _;

const OUTPUT_CAP: usize = 1_000_000;
const SHIM: &str = include_str!("../shim.js");

const STARTERS: &[(&str, &str)] = &[
    ("python", include_str!("../languages/python.json")),
    ("node", include_str!("../languages/node.json")),
    ("ruby", include_str!("../languages/ruby.json")),
    ("c", include_str!("../languages/c.json")),
    ("cpp", include_str!("../languages/cpp.json")),
    ("java", include_str!("../languages/java.json")),
    ("go", include_str!("../languages/go.json")),
    ("rust", include_str!("../languages/rust.json")),
    ("kotlin", include_str!("../languages/kotlin.json")),
    ("csharp", include_str!("../languages/csharp.json")),
];

// ---------------------------------------------------------------- types

#[derive(Serialize, Deserialize, Clone, Default)]
struct LangConfig {
    id: String,
    name: String,
    ext: String,
    file: String,
    run: String,
    #[serde(default)]
    mise: Option<String>,
    #[serde(default)]
    bin: Vec<String>,
    #[serde(default)]
    compile: Option<String>,
    #[serde(default)]
    install: Option<String>,
    #[serde(default)]
    repl: Option<String>,
    #[serde(default)]
    lsp: Option<String>,
    #[serde(default)]
    env: Option<String>,
    #[serde(default)]
    image: Option<String>,
    #[serde(default)]
    extra: HashMap<String, String>,
}

#[derive(Serialize)]
struct LangInfo {
    #[serde(flatten)]
    cfg: LangConfig,
    available: bool,
    installable: bool,
}

#[derive(Deserialize)]
struct FileIn {
    name: String,
    content: String,
}

#[derive(Serialize, Default)]
struct RunResult {
    stdout: String,
    stderr: String,
    code: i32,
    note: String,
    timed_out: bool,
}

struct Outcome {
    stdout: String,
    stderr: String,
    code: i32,
    timed_out: bool,
    killed: bool,
}

struct Running {
    pid: u32,
    sandbox: Option<(String, String)>, // (docker|podman, container name)
}

#[derive(Default)]
struct AppState {
    running: StdMutex<HashMap<String, Running>>,
    stdins: StdMutex<HashMap<String, Arc<Mutex<ChildStdin>>>>,
    counter: AtomicU64,
}

#[derive(Clone)]
enum Wrap {
    None,
    Mise(PathBuf, String),
}

// ---------------------------------------------------------------- paths and configs

fn data_dir(app: &AppHandle) -> PathBuf {
    app.path()
        .app_data_dir()
        .unwrap_or_else(|_| std::env::temp_dir().join("cro"))
}
fn langs_dir(app: &AppHandle) -> PathBuf {
    data_dir(app).join("languages")
}
fn ws_dir(app: &AppHandle, lang: &str) -> PathBuf {
    data_dir(app).join("workspaces").join(lang)
}

fn seed_languages(app: &AppHandle) {
    let dir = langs_dir(app);
    let _ = std::fs::create_dir_all(&dir);
    let marker = dir.join(".seeded-v1");
    if marker.exists() {
        return;
    }
    for (id, text) in STARTERS {
        let p = dir.join(format!("{id}.json"));
        if !p.exists() {
            let _ = std::fs::write(p, text);
        }
    }
    let _ = std::fs::write(marker, "1");
}

fn load_configs(app: &AppHandle) -> Vec<LangConfig> {
    let mut out = Vec::new();
    if let Ok(rd) = std::fs::read_dir(langs_dir(app)) {
        for e in rd.flatten() {
            let p = e.path();
            if p.extension().and_then(|x| x.to_str()) != Some("json") {
                continue;
            }
            if let Ok(text) = std::fs::read_to_string(&p) {
                if let Ok(cfg) = serde_json::from_str::<LangConfig>(&text) {
                    if validate(&cfg).is_ok() {
                        out.push(cfg);
                    }
                }
            }
        }
    }
    out.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    out
}

fn get_config(app: &AppHandle, id: &str) -> Result<LangConfig, String> {
    load_configs(app)
        .into_iter()
        .find(|c| c.id == id)
        .ok_or_else(|| format!("Unknown language: {id}"))
}

fn valid_id(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 64
        && s.chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
}

fn safe_rel(name: &str) -> bool {
    let p = Path::new(name);
    !name.is_empty()
        && name.len() <= 200
        && !p.is_absolute()
        && !name.contains(':')
        && !name.starts_with('\\')
        && p.components()
            .all(|c| matches!(c, std::path::Component::Normal(_)))
}

fn validate(c: &LangConfig) -> Result<(), String> {
    if !valid_id(&c.id) || c.id.len() > 32 {
        return Err("id must be 1-32 chars: a-z, 0-9, _ or -".into());
    }
    if c.name.trim().is_empty() || c.name.len() > 60 {
        return Err("name is missing or too long".into());
    }
    if c.ext.is_empty() || c.ext.len() > 10 || !c.ext.chars().all(|x| x.is_ascii_alphanumeric()) {
        return Err("ext must be letters/digits only".into());
    }
    if !safe_rel(&c.file) || c.file.contains('/') || c.file.contains('\\') {
        return Err("file must be a plain file name".into());
    }
    if c.run.trim().is_empty() {
        return Err("run is missing".into());
    }
    for k in c.extra.keys() {
        if !safe_rel(k) {
            return Err(format!("extra file name not allowed: {k}"));
        }
    }
    Ok(())
}

fn valid_pkg(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 100
        && !s.starts_with('-')
        && s.chars()
            .all(|c| c.is_ascii_alphanumeric() || "._@/=<>~:+-[],^".contains(c))
}

// ---------------------------------------------------------------- tool detection

fn bin_available(cfg: &LangConfig) -> bool {
    cfg.bin.is_empty() || cfg.bin.iter().any(|b| which::which(b).is_ok())
}

fn mise_path() -> Option<PathBuf> {
    if let Ok(p) = which::which("mise") {
        return Some(p);
    }
    let home = std::env::var("HOME")
        .or_else(|_| std::env::var("USERPROFILE"))
        .ok()?;
    let p = PathBuf::from(home)
        .join(".local")
        .join("bin")
        .join(if cfg!(windows) { "mise.exe" } else { "mise" });
    p.exists().then_some(p)
}

fn mise_has(mise: &Path, tool: &str) -> bool {
    let mut c = std::process::Command::new(mise);
    c.args(["where", tool])
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    #[cfg(windows)]
    c.creation_flags(0x0800_0000);
    c.status().map(|s| s.success()).unwrap_or(false)
}

fn container_tool() -> Option<String> {
    for t in ["docker", "podman"] {
        if which::which(t).is_ok() {
            return Some(t.to_string());
        }
    }
    None
}

fn plan_wrap(cfg: &LangConfig) -> Wrap {
    if bin_available(cfg) {
        return Wrap::None;
    }
    if let (Some(tool), Some(m)) = (&cfg.mise, mise_path()) {
        if mise_has(&m, tool) {
            return Wrap::Mise(m, tool.clone());
        }
    }
    Wrap::None
}

// ---------------------------------------------------------------- spawning

fn shell_parts(line: &str) -> (String, Vec<String>) {
    if cfg!(windows) {
        ("cmd".into(), vec!["/C".into(), line.into()])
    } else {
        ("sh".into(), vec!["-c".into(), line.into()])
    }
}

fn apply_common(cmd: &mut Command) {
    cmd.stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    #[cfg(unix)]
    cmd.process_group(0);
    #[cfg(windows)]
    cmd.creation_flags(0x0800_0000);
}

fn build(line: &str, dir: &Path, wrap: &Wrap, venv: Option<&Path>) -> Command {
    let (sh, args) = shell_parts(line);
    let mut cmd = match wrap {
        Wrap::Mise(m, tool) => {
            let mut c = Command::new(m);
            c.arg("exec").arg(tool).arg("--").arg(sh).args(args);
            c
        }
        Wrap::None => {
            let mut c = Command::new(sh);
            c.args(args);
            c
        }
    };
    cmd.current_dir(dir);
    apply_common(&mut cmd);
    if let Some(v) = venv {
        let bin = v.join(if cfg!(windows) { "Scripts" } else { "bin" });
        let sep = if cfg!(windows) { ";" } else { ":" };
        let old = std::env::var("PATH").unwrap_or_default();
        cmd.env("PATH", format!("{}{}{}", bin.display(), sep, old));
        cmd.env("VIRTUAL_ENV", v);
    }
    cmd
}

fn kill_tree(pid: u32, sandbox: Option<&(String, String)>) {
    if let Some((tool, name)) = sandbox {
        let _ = std::process::Command::new(tool)
            .args(["rm", "-f", name])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn();
    }
    if pid == 0 {
        return;
    }
    #[cfg(unix)]
    unsafe {
        libc::kill(-(pid as i32), libc::SIGKILL);
    }
    #[cfg(windows)]
    {
        let _ = std::process::Command::new("taskkill")
            .args(["/PID", &pid.to_string(), "/T", "/F"])
            .creation_flags(0x0800_0000)
            .spawn();
    }
}

#[allow(clippy::too_many_arguments)]
async fn pump<R: AsyncReadExt + Unpin>(
    mut r: R,
    app: AppHandle,
    event: &'static str,
    id: String,
    kind: &'static str,
    total: Arc<AtomicUsize>,
    pid: u32,
    sandbox: Option<(String, String)>,
) -> String {
    let mut acc: Vec<u8> = Vec::new();
    let mut buf = [0u8; 4096];
    loop {
        match r.read(&mut buf).await {
            Ok(0) | Err(_) => break,
            Ok(n) => {
                if total.fetch_add(n, Ordering::Relaxed) + n > OUTPUT_CAP {
                    kill_tree(pid, sandbox.as_ref());
                    let _ = app.emit(
                        event,
                        json!({"id": id, "kind": "stderr", "data": "\n[output limit reached, stopped]\n"}),
                    );
                    break;
                }
                acc.extend_from_slice(&buf[..n]);
                let s = String::from_utf8_lossy(&buf[..n]).to_string();
                let _ = app.emit(event, json!({"id": id, "kind": kind, "data": s}));
            }
        }
    }
    String::from_utf8_lossy(&acc).to_string()
}

async fn exec_stream(
    app: &AppHandle,
    state: &AppState,
    id: &str,
    mut cmd: Command,
    stdin: Option<String>,
    timeout: Duration,
    sandbox: Option<(String, String)>,
) -> Result<Outcome, String> {
    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Could not start the program: {e}"))?;
    let pid = child.id().unwrap_or(0);
    state.running.lock().unwrap().insert(
        id.to_string(),
        Running { pid, sandbox: sandbox.clone() },
    );
    if let Some(mut si) = child.stdin.take() {
        let data = stdin.unwrap_or_default();
        tokio::spawn(async move {
            let _ = si.write_all(data.as_bytes()).await;
            let _ = si.shutdown().await;
        });
    }
    let total = Arc::new(AtomicUsize::new(0));
    let so = child.stdout.take().unwrap();
    let se = child.stderr.take().unwrap();
    let h1 = tokio::spawn(pump(so, app.clone(), "run-event", id.to_string(), "stdout", total.clone(), pid, sandbox.clone()));
    let h2 = tokio::spawn(pump(se, app.clone(), "run-event", id.to_string(), "stderr", total.clone(), pid, sandbox.clone()));

    let (code, timed_out) = match tokio::time::timeout(timeout, child.wait()).await {
        Ok(Ok(st)) => (st.code().unwrap_or(-1), false),
        Ok(Err(_)) => (-1, false),
        Err(_) => {
            kill_tree(pid, sandbox.as_ref());
            let _ = tokio::time::timeout(Duration::from_secs(5), child.wait()).await;
            (124, true)
        }
    };
    let stdout = tokio::time::timeout(Duration::from_secs(3), h1)
        .await
        .ok()
        .and_then(|r| r.ok())
        .unwrap_or_default();
    let stderr = tokio::time::timeout(Duration::from_secs(3), h2)
        .await
        .ok()
        .and_then(|r| r.ok())
        .unwrap_or_default();
    let killed = state.running.lock().unwrap().remove(id).is_none();
    let _ = app.emit(
        "run-event",
        json!({"id": id, "kind": "exit", "code": code, "timed_out": timed_out}),
    );
    Ok(Outcome { stdout, stderr, code, timed_out, killed })
}

fn to_result(o: Outcome, note: &str) -> RunResult {
    let mut note = note.to_string();
    if o.timed_out {
        note.push_str("Stopped: it ran too long.");
    } else if o.killed {
        note.push_str("Stopped.");
    }
    RunResult {
        stdout: o.stdout,
        stderr: o.stderr,
        code: o.code,
        note,
        timed_out: o.timed_out,
    }
}

// ---------------------------------------------------------------- environments

async fn ensure_venv(
    app: &AppHandle,
    state: &AppState,
    cfg: &LangConfig,
    wrap: &Wrap,
) -> Result<Option<PathBuf>, String> {
    if cfg.env.as_deref() != Some("venv") {
        return Ok(None);
    }
    let ws = ws_dir(app, &cfg.id);
    let v = ws.join(".venv");
    let py = v.join(if cfg!(windows) { "Scripts/python.exe" } else { "bin/python" });
    if py.exists() {
        return Ok(Some(v));
    }
    std::fs::create_dir_all(&ws).map_err(|e| e.to_string())?;
    let q = format!("\"{}\"", v.display());
    let line = if cfg!(windows) {
        format!("python -m venv {q}")
    } else {
        format!("python3 -m venv {q} || python -m venv {q}")
    };
    let o = exec_stream(
        app,
        state,
        &format!("venv-{}", cfg.id),
        build(&line, &ws, wrap, None),
        None,
        Duration::from_secs(120),
        None,
    )
    .await?;
    if o.code != 0 || !py.exists() {
        return Err(format!("Could not create the {} environment:\n{}", cfg.name, o.stderr));
    }
    Ok(Some(v))
}

fn fill(t: &str, cfg: &LangConfig, linux: bool) -> String {
    let win = cfg!(windows) && !linux;
    t.replace("{file}", &cfg.file)
        .replace("{out}", if win { "main.exe" } else { "main" })
        .replace("{exe}", if win { "main.exe" } else { "./main" })
}

fn not_installed(cfg: &LangConfig) -> RunResult {
    let mut s = format!("{} is not installed on this computer.", cfg.name);
    if cfg.mise.is_some() {
        s.push_str(" It can be installed with mise (ensure_runtime).");
    } else if !cfg.bin.is_empty() {
        s.push_str(&format!(" Install one of: {}.", cfg.bin.join(", ")));
    }
    RunResult { stderr: s + "\n", code: 127, ..Default::default() }
}

// ---------------------------------------------------------------- commands

#[tauri::command]
async fn list_languages(app: AppHandle) -> Result<Vec<LangInfo>, String> {
    tokio::task::spawn_blocking(move || {
        let mise = mise_path();
        load_configs(&app)
            .into_iter()
            .map(|cfg| {
                let mut available = bin_available(&cfg);
                if !available {
                    if let (Some(m), Some(t)) = (&mise, &cfg.mise) {
                        available = mise_has(m, t);
                    }
                }
                let installable = cfg.mise.is_some();
                LangInfo { cfg, available, installable }
            })
            .collect()
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
async fn run_code(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
    lang: String,
    files: Vec<FileIn>,
    stdin: Option<String>,
    sandbox: Option<bool>,
    timeout_ms: Option<u64>,
) -> Result<RunResult, String> {
    if !valid_id(&id) {
        return Err("bad run id".into());
    }
    let cfg = get_config(&app, &lang)?;
    if files.is_empty() || files.len() > 200 {
        return Err("Nothing to run.".into());
    }
    if files.iter().map(|f| f.content.len()).sum::<usize>() > 1_000_000 {
        return Err("The files are too large (1 MB limit).".into());
    }
    let use_sandbox = sandbox.unwrap_or(false);
    let st: &AppState = state.inner();

    let ws = ws_dir(&app, &cfg.id);
    let dir = ws.join("runs").join(&id);
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let single = files.len() == 1;
    let mut has_entry = single;
    for f in &files {
        let name = if single { cfg.file.clone() } else { f.name.clone() };
        if !safe_rel(&name) {
            return Err(format!("File name not allowed: {}", f.name));
        }
        if name == cfg.file {
            has_entry = true;
        }
        let p = dir.join(&name);
        if let Some(parent) = p.parent() {
            std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        std::fs::write(&p, &f.content).map_err(|e| e.to_string())?;
    }
    if !has_entry {
        return Err(format!("This project needs a file named {} to start from.", cfg.file));
    }
    for (name, content) in &cfg.extra {
        let p = dir.join(name);
        if !p.exists() {
            let _ = std::fs::write(p, content);
        }
    }

    let run_ms = timeout_ms.unwrap_or(10_000).clamp(1_000, 120_000);
    let compile_ms: u64 = 90_000;
    let result: RunResult;

    if use_sandbox {
        let tool = container_tool().ok_or("Sandbox needs Docker or Podman installed and running.")?;
        let image = cfg
            .image
            .clone()
            .ok_or("This language has no sandbox image in its config.")?;
        let mut line = String::new();
        if let Some(c) = &cfg.compile {
            line.push_str(&fill(c, &cfg, true));
            line.push_str(" && ");
        }
        line.push_str(&fill(&cfg.run, &cfg, true));
        let name = format!("cro-{id}");
        let mut cmd = Command::new(&tool);
        cmd.args([
            "run", "--rm", "-i", "--name", &name, "--network", "none", "--memory", "512m", "--cpus", "1",
            "--pids-limit", "256", "-v",
        ])
        .arg(format!("{}:/work", dir.display()))
        .args(["-w", "/work", &image, "sh", "-c", &line]);
        apply_common(&mut cmd);
        let o = exec_stream(
            &app,
            st,
            &id,
            cmd,
            stdin,
            Duration::from_millis(compile_ms + run_ms),
            Some((tool, name)),
        )
        .await?;
        result = to_result(o, "Ran in a sandbox (no network, 512 MB, 1 CPU). ");
    } else {
        let wrap = plan_wrap(&cfg);
        if matches!(wrap, Wrap::None) && !bin_available(&cfg) {
            let _ = std::fs::remove_dir_all(&dir);
            return Ok(not_installed(&cfg));
        }
        let venv = ensure_venv(&app, st, &cfg, &wrap).await?;
        // inside a venv the venv's own python is used, so no mise wrapper is needed
        let run_wrap = if venv.is_some() { Wrap::None } else { wrap.clone() };
        let mut early: Option<RunResult> = None;
        if let Some(c) = &cfg.compile {
            let cmd = build(&fill(c, &cfg, false), &dir, &run_wrap, venv.as_deref());
            let o = exec_stream(&app, st, &id, cmd, None, Duration::from_millis(compile_ms), None).await?;
            if o.code != 0 || o.timed_out || o.killed {
                early = Some(to_result(o, "Build failed. "));
            }
        }
        result = match early {
            Some(r) => r,
            None => {
                let cmd = build(&fill(&cfg.run, &cfg, false), &dir, &run_wrap, venv.as_deref());
                let o = exec_stream(&app, st, &id, cmd, stdin, Duration::from_millis(run_ms), None).await?;
                to_result(o, "")
            }
        };
    }
    let _ = std::fs::remove_dir_all(&dir);
    Ok(result)
}

#[tauri::command]
fn kill_run(state: State<'_, AppState>, id: String) {
    let r = state.running.lock().unwrap().remove(&id);
    if let Some(r) = r {
        kill_tree(r.pid, r.sandbox.as_ref());
    }
}

#[tauri::command]
async fn install_pkg(
    app: AppHandle,
    state: State<'_, AppState>,
    lang: String,
    pkg: String,
) -> Result<RunResult, String> {
    let cfg = get_config(&app, &lang)?;
    let tpl = cfg
        .install
        .clone()
        .ok_or("This language has no package install command in its config.")?;
    if !valid_pkg(&pkg) {
        return Err("That package name has characters that are not allowed.".into());
    }
    let st: &AppState = state.inner();
    let wrap = plan_wrap(&cfg);
    if matches!(wrap, Wrap::None) && !bin_available(&cfg) {
        return Ok(not_installed(&cfg));
    }
    let venv = ensure_venv(&app, st, &cfg, &wrap).await?;
    let run_wrap = if venv.is_some() { Wrap::None } else { wrap };
    let ws = ws_dir(&app, &cfg.id);
    std::fs::create_dir_all(&ws).map_err(|e| e.to_string())?;
    let line = tpl.replace("{pkg}", &format!("\"{pkg}\""));
    let cmd = build(&line, &ws, &run_wrap, venv.as_deref());
    let o = exec_stream(&app, st, &format!("install-{}", cfg.id), cmd, None, Duration::from_secs(600), None).await?;
    Ok(to_result(o, ""))
}

#[tauri::command]
fn mise_status() -> bool {
    mise_path().is_some()
}

#[tauri::command]
async fn install_mise(app: AppHandle, state: State<'_, AppState>) -> Result<RunResult, String> {
    let line = if cfg!(windows) {
        "winget install --id jdx.mise -e --accept-source-agreements --accept-package-agreements"
    } else {
        "curl -fsSL https://mise.run | sh"
    };
    let dir = data_dir(&app);
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let cmd = build(line, &dir, &Wrap::None, None);
    let o = exec_stream(&app, state.inner(), "install-mise", cmd, None, Duration::from_secs(600), None).await?;
    Ok(to_result(o, ""))
}

#[tauri::command]
async fn ensure_runtime(
    app: AppHandle,
    state: State<'_, AppState>,
    lang: String,
) -> Result<RunResult, String> {
    let cfg = get_config(&app, &lang)?;
    let tool = cfg
        .mise
        .clone()
        .ok_or("This language has no mise runtime in its config.")?;
    let m = mise_path()
        .ok_or("mise is not installed. Use install_mise first, or see https://mise.jdx.dev")?;
    let mut cmd = Command::new(m);
    cmd.args(["install", &tool, "-y"]).current_dir(data_dir(&app));
    apply_common(&mut cmd);
    let o = exec_stream(
        &app,
        state.inner(),
        &format!("runtime-{}", cfg.id),
        cmd,
        None,
        Duration::from_secs(1800),
        None,
    )
    .await?;
    Ok(to_result(o, ""))
}

fn github_raw(url: &str) -> String {
    let u = url.trim().trim_end_matches('/');
    if let Some(rest) = u.strip_prefix("https://github.com/") {
        let parts: Vec<&str> = rest.split('/').collect();
        if parts.len() >= 5 && parts[2] == "blob" {
            return format!(
                "https://raw.githubusercontent.com/{}/{}/{}/{}",
                parts[0],
                parts[1],
                parts[3],
                parts[4..].join("/")
            );
        }
        if parts.len() == 2 {
            return format!(
                "https://raw.githubusercontent.com/{}/{}/HEAD/cro-language.json",
                parts[0], parts[1]
            );
        }
    }
    u.to_string()
}

#[tauri::command]
async fn add_language(app: AppHandle, source: String) -> Result<Vec<String>, String> {
    let text = if source.trim_start().starts_with("http") {
        let url = github_raw(&source);
        if !url.starts_with("https://") {
            return Err("Only https links are allowed.".into());
        }
        let mut c = Command::new("curl");
        c.args(["-fsSL", "--max-time", "20", "--max-filesize", "200000", &url]);
        #[cfg(windows)]
        c.creation_flags(0x0800_0000);
        let out = c
            .output()
            .await
            .map_err(|e| format!("curl is needed to import from a link: {e}"))?;
        if !out.status.success() {
            return Err(format!("Could not download {url}"));
        }
        String::from_utf8_lossy(&out.stdout).to_string()
    } else {
        source
    };
    let val: serde_json::Value =
        serde_json::from_str(&text).map_err(|e| format!("Not valid JSON: {e}"))?;
    let list = match val {
        serde_json::Value::Array(a) => a,
        o => vec![o],
    };
    if list.is_empty() || list.len() > 20 {
        return Err("Expected 1 to 20 language configs.".into());
    }
    let dir = langs_dir(&app);
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let mut ids = Vec::new();
    for v in list {
        let cfg: LangConfig =
            serde_json::from_value(v).map_err(|e| format!("Bad language config: {e}"))?;
        validate(&cfg).map_err(|e| format!("{}: {e}", cfg.id))?;
        let pretty = serde_json::to_string_pretty(&cfg).map_err(|e| e.to_string())?;
        std::fs::write(dir.join(format!("{}.json", cfg.id)), pretty).map_err(|e| e.to_string())?;
        ids.push(cfg.id);
    }
    Ok(ids)
}

#[tauri::command]
fn export_language(app: AppHandle, id: String) -> Result<String, String> {
    let cfg = get_config(&app, &id)?;
    serde_json::to_string_pretty(&cfg).map_err(|e| e.to_string())
}

#[tauri::command]
fn remove_language(app: AppHandle, id: String) -> Result<(), String> {
    if !valid_id(&id) {
        return Err("bad id".into());
    }
    std::fs::remove_file(langs_dir(&app).join(format!("{id}.json"))).map_err(|e| e.to_string())
}

// ---- REPL

#[tauri::command]
async fn repl_start(
    app: AppHandle,
    state: State<'_, AppState>,
    lang: String,
) -> Result<String, String> {
    let cfg = get_config(&app, &lang)?;
    let line = cfg
        .repl
        .clone()
        .ok_or("This language has no repl command in its config.")?;
    let st: &AppState = state.inner();
    let wrap = plan_wrap(&cfg);
    if matches!(wrap, Wrap::None) && !bin_available(&cfg) {
        return Err(not_installed(&cfg).stderr);
    }
    let venv = ensure_venv(&app, st, &cfg, &wrap).await?;
    let run_wrap = if venv.is_some() { Wrap::None } else { wrap };
    let ws = ws_dir(&app, &cfg.id);
    std::fs::create_dir_all(&ws).map_err(|e| e.to_string())?;
    let mut child = build(&line, &ws, &run_wrap, venv.as_deref())
        .spawn()
        .map_err(|e| format!("Could not start the REPL: {e}"))?;
    let id = format!("repl-{}", st.counter.fetch_add(1, Ordering::Relaxed));
    let pid = child.id().unwrap_or(0);
    st.running
        .lock()
        .unwrap()
        .insert(id.clone(), Running { pid, sandbox: None });
    let si = child.stdin.take().unwrap();
    st.stdins
        .lock()
        .unwrap()
        .insert(id.clone(), Arc::new(Mutex::new(si)));
    let total = Arc::new(AtomicUsize::new(0));
    let so = child.stdout.take().unwrap();
    let se = child.stderr.take().unwrap();
    tokio::spawn(pump(so, app.clone(), "repl-event", id.clone(), "stdout", total.clone(), pid, None));
    tokio::spawn(pump(se, app.clone(), "repl-event", id.clone(), "stderr", total.clone(), pid, None));
    let app2 = app.clone();
    let id2 = id.clone();
    tokio::spawn(async move {
        let _ = child.wait().await;
        if let Some(s) = app2.try_state::<AppState>() {
            s.running.lock().unwrap().remove(&id2);
            s.stdins.lock().unwrap().remove(&id2);
        }
        let _ = app2.emit("repl-event", json!({"id": id2, "kind": "exit"}));
    });
    Ok(id)
}

#[tauri::command]
async fn repl_send(state: State<'_, AppState>, id: String, text: String) -> Result<(), String> {
    let si = state
        .stdins
        .lock()
        .unwrap()
        .get(&id)
        .cloned()
        .ok_or("That REPL is not running.")?;
    let mut g = si.lock().await;
    let mut t = text;
    if !t.ends_with('\n') {
        t.push('\n');
    }
    g.write_all(t.as_bytes()).await.map_err(|e| e.to_string())?;
    g.flush().await.map_err(|e| e.to_string())
}

#[tauri::command]
fn repl_stop(state: State<'_, AppState>, id: String) {
    state.stdins.lock().unwrap().remove(&id);
    let r = state.running.lock().unwrap().remove(&id);
    if let Some(r) = r {
        kill_tree(r.pid, None);
    }
}

// ---- LSP (messages are framed here; the page only sees whole JSON messages)

#[tauri::command]
async fn lsp_start(
    app: AppHandle,
    state: State<'_, AppState>,
    lang: String,
) -> Result<String, String> {
    let cfg = get_config(&app, &lang)?;
    let line = cfg
        .lsp
        .clone()
        .ok_or("This language has no lsp command in its config.")?;
    let first = line.split_whitespace().next().unwrap_or("");
    if which::which(first).is_err() {
        return Err(format!("The language server `{first}` is not installed."));
    }
    let st: &AppState = state.inner();
    let ws = ws_dir(&app, &cfg.id);
    std::fs::create_dir_all(&ws).map_err(|e| e.to_string())?;
    let mut child = build(&line, &ws, &Wrap::None, None)
        .spawn()
        .map_err(|e| format!("Could not start the language server: {e}"))?;
    let id = format!("lsp-{}", st.counter.fetch_add(1, Ordering::Relaxed));
    let pid = child.id().unwrap_or(0);
    st.running
        .lock()
        .unwrap()
        .insert(id.clone(), Running { pid, sandbox: None });
    st.stdins
        .lock()
        .unwrap()
        .insert(id.clone(), Arc::new(Mutex::new(child.stdin.take().unwrap())));
    let mut so = child.stdout.take().unwrap();
    let app1 = app.clone();
    let id1 = id.clone();
    tokio::spawn(async move {
        let mut buf: Vec<u8> = Vec::new();
        let mut chunk = [0u8; 8192];
        loop {
            match so.read(&mut chunk).await {
                Ok(0) | Err(_) => break,
                Ok(n) => buf.extend_from_slice(&chunk[..n]),
            }
            loop {
                let Some(pos) = buf.windows(4).position(|w| w == b"\r\n\r\n") else {
                    break;
                };
                let head = String::from_utf8_lossy(&buf[..pos]).to_lowercase();
                let len = head.lines().find_map(|l| {
                    l.strip_prefix("content-length:")
                        .and_then(|v| v.trim().parse::<usize>().ok())
                });
                let Some(len) = len else {
                    buf.drain(..pos + 4);
                    continue;
                };
                if buf.len() < pos + 4 + len {
                    break;
                }
                let body = String::from_utf8_lossy(&buf[pos + 4..pos + 4 + len]).to_string();
                buf.drain(..pos + 4 + len);
                let _ = app1.emit("lsp-message", json!({"id": id1, "message": body}));
            }
        }
    });
    let mut se = child.stderr.take().unwrap();
    tokio::spawn(async move {
        let mut b = [0u8; 4096];
        while let Ok(n) = se.read(&mut b).await {
            if n == 0 {
                break;
            }
        }
    });
    let app2 = app.clone();
    let id2 = id.clone();
    tokio::spawn(async move {
        let _ = child.wait().await;
        if let Some(s) = app2.try_state::<AppState>() {
            s.running.lock().unwrap().remove(&id2);
            s.stdins.lock().unwrap().remove(&id2);
        }
        let _ = app2.emit("lsp-message", json!({"id": id2, "exit": true}));
    });
    Ok(id)
}

#[tauri::command]
async fn lsp_send(state: State<'_, AppState>, id: String, message: String) -> Result<(), String> {
    let si = state
        .stdins
        .lock()
        .unwrap()
        .get(&id)
        .cloned()
        .ok_or("That language server is not running.")?;
    let mut g = si.lock().await;
    let framed = format!("Content-Length: {}\r\n\r\n{}", message.len(), message);
    g.write_all(framed.as_bytes()).await.map_err(|e| e.to_string())?;
    g.flush().await.map_err(|e| e.to_string())
}

#[tauri::command]
fn lsp_stop(state: State<'_, AppState>, id: String) {
    repl_stop(state, id)
}

// ---------------------------------------------------------------- app

pub fn run() {
    tauri::Builder::default()
        .manage(AppState::default())
        .setup(|app| {
            let handle = app.handle().clone();
            seed_languages(&handle);
            let extra: Vec<serde_json::Value> = load_configs(&handle)
                .iter()
                .map(|c| json!({"id": c.id, "name": c.name, "ext": c.ext}))
                .collect();
            let script = format!(
                "window.__croExtra = {};\n{}",
                serde_json::to_string(&extra).unwrap_or_else(|_| "[]".into()),
                SHIM
            );
            if std::env::var("CRO_SELFTEST").is_ok() {
                let h = handle.clone();
                tauri::async_runtime::spawn(async move { selftest(h).await; std::process::exit(0) });
            }
            WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .title("Cronoff Native")
                .inner_size(1200.0, 800.0)
                .initialization_script(script)
                .build()?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            list_languages,
            run_code,
            kill_run,
            install_pkg,
            mise_status,
            install_mise,
            ensure_runtime,
            add_language,
            export_language,
            remove_language,
            repl_start,
            repl_send,
            repl_stop,
            lsp_start,
            lsp_send,
            lsp_stop
        ])
        .run(tauri::generate_context!())
        .expect("error while running Cronoff Native");
}


// Diagnostic: `CRO_SELFTEST=1 cro-native` runs a few programs through the real backend and prints the results.
async fn selftest(app: AppHandle) {
    async fn go(app: &AppHandle, lang: &str, code: &str, stdin: &str, sandbox: bool) {
        let st = app.state::<AppState>();
        let r = run_code(app.clone(), st, format!("t-{lang}"), lang.into(),
            vec![FileIn { name: "".into(), content: code.into() }], Some(stdin.into()), Some(sandbox), Some(3000)).await;
        match r {
            Ok(r) => println!("[{lang}] code={} timed_out={} stdout={:?} stderr={:?} note={:?}", r.code, r.timed_out, r.stdout, r.stderr.chars().take(200).collect::<String>(), r.note),
            Err(e) => println!("[{lang}] ERROR {e}"),
        }
    }
    go(&app, "python", "import sys\nprint(input()+'!')", "hi\n", false).await;
    go(&app, "node", "console.log(1+1)", "", false).await;
    go(&app, "c", "#include <stdio.h>\nint main(){puts(\"c ok\");return 0;}", "", false).await;
    go(&app, "c", "int main(){ for(;;); }", "", false).await;
    go(&app, "c", "int main(){ oops }", "", false).await;
    go(&app, "go", "package main\nfunc main(){}", "", false).await;
    go(&app, "c", "int main(){return 0;}", "", true).await;
    let st = app.state::<AppState>();
    match install_pkg(app.clone(), st, "python".into(), "six".into()).await {
        Ok(r) => println!("[pip six] code={} tail={:?}", r.code, r.stdout.chars().rev().take(80).collect::<String>().chars().rev().collect::<String>()),
        Err(e) => println!("[pip six] ERROR {e}"),
    }
    go(&app, "python", "import six; print(six.__version__)", "", false).await;
    println!("languages: {}", load_configs(&app).len());
}
