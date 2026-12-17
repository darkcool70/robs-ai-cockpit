//! "Update from source": pull (if the repo has a remote), build the release, then swap the
//! installed executable after the app has exited and start it again.
//!
//! It builds the edition that runs: a Pro cockpit pulls `pro/` too and builds Pro again, with the
//! licence server address it was built with – never quietly the free edition. Before the swap the
//! database is copied to `~/.ai-cockpit/backups`; the old executable stays beside the new one.
//!
//! The helper that swaps the file is a separate PowerShell process: the cockpit's job object
//! only contains the agent CLIs it binds explicitly, so the helper survives the app's exit.

use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};

use serde::Serialize;
use tauri::{AppHandle, Emitter};

use crate::error::{AppError, AppResult};

static BUILDING: AtomicBool = AtomicBool::new(false);

/// Repository this binary was built from (compile time), if it still exists.
pub fn repo_root() -> Option<PathBuf> {
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).parent()?.to_path_buf();
    (root.join("package.json").is_file() && root.join("src-tauri").is_dir()).then_some(root)
}

fn quiet(cmd: &mut Command) -> &mut Command {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    cmd
}

fn git(dir: &Path, args: &[&str]) -> Option<String> {
    let out = quiet(Command::new("git").arg("-C").arg(dir).args(args)).output().ok()?;
    out.status.success().then(|| String::from_utf8_lossy(&out.stdout).trim().to_string())
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    pub repo: Option<String>,
    pub branch: Option<String>,
    pub head: Option<String>,
    pub remote: bool,
    pub behind: Option<i64>,
    pub dirty: bool,
    pub building: bool,
    pub exe: String,
    /// "pro" or "free": what an update builds (the edition that runs)
    pub edition: &'static str,
    /// new commits of the Pro source (`pro/`), when it has a remote
    pub pro_behind: Option<i64>,
    /// why an update cannot be built here (the card says it in its language, the button stays off)
    pub blocked: Option<Blocked>,
}

/// Why no update can be built here.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Blocked {
    /// a Pro cockpit, but the source folder has no `pro/`: it would build the free edition
    NoProSource,
    /// a Pro build without its licence server address
    NoLicence,
}

impl Blocked {
    pub fn message(self) -> &'static str {
        match self {
            Blocked::NoProSource => "The Pro source (pro/) is missing in the source folder: an update would build the free edition",
            Blocked::NoLicence => "This Pro build does not know its licence server address: install it once with scripts/install-local.ps1",
        }
    }
}

/// What an update builds.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BuildPlan {
    pub pro: bool,
    pub license_url: Option<String>,
}

/// The edition to build: the one that runs. `running_pro`: this binary has the Pro features;
/// `checkout`: the source has `pro/src`; `license`: the licence server address this binary was
/// built with (None: none set). A Pro cockpit never builds the free edition – that would hide the
/// Pro parts (the data would stay, but nothing would show it). Pure.
pub fn build_plan(running_pro: bool, checkout: bool, license: Option<&str>) -> Result<BuildPlan, Blocked> {
    if !running_pro {
        return Ok(BuildPlan { pro: false, license_url: None });
    }
    if !checkout {
        return Err(Blocked::NoProSource);
    }
    match license {
        Some(u) if !u.trim().is_empty() => Ok(BuildPlan { pro: true, license_url: Some(u.trim().to_string()) }),
        _ => Err(Blocked::NoLicence),
    }
}

/// The licence server address compiled into this Pro build (None: the placeholder, i.e. not set).
#[cfg(feature = "pro")]
fn license_url() -> Option<&'static str> {
    let u = crate::pro::license::SERVER;
    (!u.contains(".example.")).then_some(u)
}
#[cfg(not(feature = "pro"))]
fn license_url() -> Option<&'static str> {
    None
}

fn plan_for(root: &Path) -> Result<BuildPlan, Blocked> {
    build_plan(cfg!(feature = "pro"), root.join("pro").join("src").is_dir(), license_url())
}

fn has_remote(dir: &Path) -> bool {
    git(dir, &["remote"]).is_some_and(|r| !r.is_empty())
}

pub fn info(fetch: bool) -> UpdateInfo {
    let exe = std::env::current_exe().map(|p| p.to_string_lossy().into_owned()).unwrap_or_default();
    let edition = if cfg!(feature = "pro") { "pro" } else { "free" };
    let Some(root) = repo_root() else {
        return UpdateInfo { repo: None, branch: None, head: None, remote: false, behind: None, dirty: false, building: BUILDING.load(Ordering::SeqCst), exe, edition, pro_behind: None, blocked: None };
    };
    let remote = has_remote(&root);
    if remote && fetch {
        let _ = git(&root, &["fetch", "--quiet"]);
    }
    let plan = plan_for(&root);
    let pro_dir = root.join("pro");
    let pro_behind = match &plan {
        Ok(p) if p.pro && has_remote(&pro_dir) => {
            if fetch {
                let _ = git(&pro_dir, &["fetch", "--quiet"]);
            }
            git(&pro_dir, &["rev-list", "--count", "HEAD..@{u}"]).and_then(|n| n.parse().ok())
        }
        _ => None,
    };
    let behind = if remote { git(&root, &["rev-list", "--count", "HEAD..@{u}"]).and_then(|n| n.parse().ok()) } else { None };
    UpdateInfo {
        repo: Some(root.to_string_lossy().into_owned()),
        branch: git(&root, &["branch", "--show-current"]),
        head: git(&root, &["log", "-1", "--format=%h %s"]),
        remote,
        behind,
        dirty: git(&root, &["status", "--porcelain", "--untracked-files=no"]).is_some_and(|s| !s.is_empty()),
        building: BUILDING.load(Ordering::SeqCst),
        exe,
        edition,
        pro_behind,
        blocked: plan.err(),
    }
}

/// "Built application at: C:\...\RobsAICockpit.exe" → path.
pub fn built_exe(line: &str) -> Option<PathBuf> {
    let i = line.find("Built application at:")?;
    let p = line[i + "Built application at:".len()..].trim();
    (!p.is_empty()).then(|| PathBuf::from(p))
}

/// Pull (optional) + release build in the background; progress as `update-progress` events,
/// the result as `update-done` { ok, exe, error }.
pub fn start(app: AppHandle, pull: bool) -> AppResult<()> {
    let root = repo_root().ok_or_else(|| AppError::invalid("The source folder this app was built from is not available"))?;
    let plan = plan_for(&root).map_err(|b| AppError::invalid(b.message()))?;
    if BUILDING.swap(true, Ordering::SeqCst) {
        return Err(AppError::invalid("An update is already being built"));
    }
    std::thread::spawn(move || {
        let emit = |line: &str| {
            let _ = app.emit("update-progress", line.to_string());
        };
        let result = (|| -> Result<PathBuf, String> {
            if pull {
                emit("git pull --ff-only …");
                let out = quiet(Command::new("git").arg("-C").arg(&root).args(["pull", "--ff-only"])).output().map_err(|e| e.to_string())?;
                emit(String::from_utf8_lossy(&out.stdout).trim());
                if !out.status.success() {
                    return Err(format!("git pull failed: {}", String::from_utf8_lossy(&out.stderr).trim()));
                }
                // the Pro source is its own repository beside it
                let pro_dir = root.join("pro");
                if plan.pro && has_remote(&pro_dir) {
                    emit("git pull --ff-only (pro) …");
                    let out = quiet(Command::new("git").arg("-C").arg(&pro_dir).args(["pull", "--ff-only"])).output().map_err(|e| e.to_string())?;
                    emit(String::from_utf8_lossy(&out.stdout).trim());
                    if !out.status.success() {
                        return Err(format!("git pull (pro) failed: {}", String::from_utf8_lossy(&out.stderr).trim()));
                    }
                }
            }
            emit("pnpm install …");
            let _ = quiet(Command::new("cmd").args(["/d", "/c", "pnpm install --frozen-lockfile"]).current_dir(&root)).output();
            emit(if plan.pro { "Building the release with Pro (takes a few minutes) …" } else { "Building the release (takes a few minutes) …" });
            let mut build = Command::new("cmd");
            build.args(["/d", "/c", if plan.pro { "pnpm tauri build --no-bundle --features pro 2>&1" } else { "pnpm tauri build --no-bundle 2>&1" }]).current_dir(&root);
            if let Some(u) = &plan.license_url {
                build.env("ROBS_LICENSE_URL", u);
            }
            let mut child = quiet(&mut build)
                .stdout(Stdio::piped())
                .stderr(Stdio::null())
                .spawn()
                .map_err(|e| e.to_string())?;
            let mut exe = None;
            if let Some(out) = child.stdout.take() {
                for line in BufReader::new(out).lines().map_while(Result::ok) {
                    if let Some(p) = built_exe(&line) {
                        exe = Some(p);
                    }
                    let l = line.trim();
                    if l.starts_with("Compiling") || l.starts_with("Finished") || l.starts_with("Built") || l.contains("error") || l.starts_with("vite") || l.contains("modules transformed") {
                        emit(l);
                    }
                }
            }
            let status = child.wait().map_err(|e| e.to_string())?;
            if !status.success() {
                return Err("The build failed — see the lines above".into());
            }
            exe.filter(|p| p.is_file()).ok_or_else(|| "Build finished but the executable was not found".into())
        })();
        BUILDING.store(false, Ordering::SeqCst);
        let _ = match result {
            Ok(exe) => app.emit("update-done", serde_json::json!({ "ok": true, "exe": exe })),
            Err(e) => app.emit("update-done", serde_json::json!({ "ok": false, "error": e })),
        };
    });
    Ok(())
}

/// How many set-aside executables (`RobsAICockpit.previous-<time>.exe`) the swap keeps.
pub const KEEP_PREVIOUS: usize = 3;

/// PowerShell that waits for this process to end, moves the old executable aside (the way back),
/// puts the new one in its place and starts it. If the copy fails, the old one goes back. Only the
/// newest KEEP_PREVIOUS set-aside copies stay (version backups like `previous-0.4.0` are kept).
pub fn swap_script(pid: u32, built: &Path, target: &Path) -> String {
    let q = |p: &Path| p.to_string_lossy().replace('\'', "''");
    let dir = target.parent().unwrap_or(target);
    format!(
        "$ErrorActionPreference='Stop'\n\
         try {{ Wait-Process -Id {pid} -Timeout 60 -ErrorAction SilentlyContinue }} catch {{}}\n\
         Start-Sleep -Milliseconds 500\n\
         $prev = Join-Path '{d}' ('RobsAICockpit.previous-' + (Get-Date -Format yyyyMMdd-HHmmss) + '.exe')\n\
         for ($i=0; $i -lt 20; $i++) {{ try {{ if (Test-Path -LiteralPath '{t}') {{ Move-Item -LiteralPath '{t}' -Destination $prev -Force }}; break }} catch {{ Start-Sleep -Milliseconds 500 }} }}\n\
         try {{ Copy-Item -LiteralPath '{b}' -Destination '{t}' -Force }} catch {{ if (Test-Path -LiteralPath $prev) {{ Move-Item -LiteralPath $prev -Destination '{t}' -Force }} }}\n\
         Get-ChildItem -LiteralPath '{d}' -Filter 'RobsAICockpit.previous-2*.exe' | Sort-Object Name -Descending | Select-Object -Skip {keep} | ForEach-Object {{ try {{ Remove-Item -LiteralPath $_.FullName -Force }} catch {{}} }}\n\
         Start-Process -FilePath '{t}'\n",
        b = q(built),
        t = q(target),
        d = q(dir),
        keep = KEEP_PREVIOUS
    )
}

/// How many database copies made before an update stay in the backups folder.
pub const KEEP_DB_BACKUPS: usize = 5;

/// A consistent copy of the database (with what is still in the WAL) into `dir`, before the swap:
/// the way back if the new version's migration goes wrong. Keeps the newest KEEP_DB_BACKUPS.
pub fn backup_db_to(c: &rusqlite::Connection, dir: &Path, stamp: &str) -> AppResult<PathBuf> {
    std::fs::create_dir_all(dir)?;
    // a copy of the same second stays (it may be open): the new one gets its own name
    let mut path = dir.join(format!("cockpit-before-update-{stamp}.db"));
    let mut n = 2;
    while path.exists() {
        path = dir.join(format!("cockpit-before-update-{stamp}-{n}.db"));
        n += 1;
    }
    c.execute("VACUUM INTO ?1", [path.to_string_lossy().as_ref()])?;
    let mut old: Vec<PathBuf> = std::fs::read_dir(dir)?
        .filter_map(|e| e.ok().map(|e| e.path()))
        .filter(|p| p.file_name().and_then(|n| n.to_str()).is_some_and(|n| n.starts_with("cockpit-before-update-") && n.ends_with(".db")))
        .collect();
    old.sort();
    old.reverse();
    for p in old.into_iter().skip(KEEP_DB_BACKUPS) {
        let _ = std::fs::remove_file(p);
    }
    Ok(path)
}

/// The copy in `~/.ai-cockpit/backups`.
pub fn backup_db(c: &rusqlite::Connection) -> AppResult<PathBuf> {
    backup_db_to(c, &crate::paths::root().join("backups"), &chrono::Local::now().format("%Y%m%d-%H%M%S").to_string())
}

/// Start the swap helper; the caller exits the app right after.
pub fn apply(built: &Path) -> AppResult<()> {
    if !built.is_file() {
        return Err(AppError::invalid("The new build was not found"));
    }
    let target = std::env::current_exe()?;
    if crate::cli::same_path(built, &target) {
        return Err(AppError::invalid("This build is already running"));
    }
    let script = std::env::temp_dir().join(format!("robs-ai-cockpit-update-{}.ps1", std::process::id()));
    std::fs::write(&script, swap_script(std::process::id(), built, &target))?;
    let mut cmd = Command::new("powershell");
    cmd.args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden", "-File"]).arg(&script);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP | CREATE_NO_WINDOW
        cmd.creation_flags(0x0000_0008 | 0x0000_0200 | 0x0800_0000);
    }
    cmd.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).spawn().map_err(|e| AppError::other(format!("could not start the updater: {e}")))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_the_built_executable_in_tauri_output() {
        assert_eq!(built_exe("       Built application at: C:\\x\\release\\RobsAICockpit.exe"), Some(PathBuf::from("C:\\x\\release\\RobsAICockpit.exe")));
        assert_eq!(built_exe("Compiling foo"), None);
    }

    #[test]
    fn swap_script_quotes_paths() {
        let s = swap_script(42, Path::new("C:\\b'x\\new.exe"), Path::new("C:\\Programs\\Robs AI Cockpit\\RobsAICockpit.exe"));
        assert!(s.contains("Wait-Process -Id 42"));
        assert!(s.contains("'C:\\b''x\\new.exe'"));
        assert!(s.contains("Start-Process -FilePath 'C:\\Programs\\Robs AI Cockpit\\RobsAICockpit.exe'"));
    }

    #[test]
    fn swap_script_keeps_the_old_version_as_the_way_back() {
        let s = swap_script(7, Path::new("C:\\b\\new.exe"), Path::new("C:\\Apps\\RobsAICockpit.exe"));
        // moved aside first, put back if the copy fails, only the newest few set-aside copies kept
        let moved = s.find("Move-Item -LiteralPath 'C:\\Apps\\RobsAICockpit.exe' -Destination $prev").expect("moved aside");
        let copied = s.find("Copy-Item -LiteralPath 'C:\\b\\new.exe'").expect("copied");
        assert!(moved < copied);
        assert!(s.contains("Move-Item -LiteralPath $prev -Destination 'C:\\Apps\\RobsAICockpit.exe'"));
        assert!(s.contains(&format!("Select-Object -Skip {KEEP_PREVIOUS}")));
        assert!(s.contains("'RobsAICockpit.previous-2*.exe'"), "version backups like previous-0.4.0 stay");
    }

    #[test]
    fn a_pro_cockpit_builds_pro_again() {
        assert_eq!(build_plan(false, true, None), Ok(BuildPlan { pro: false, license_url: None }));
        assert_eq!(build_plan(false, false, Some("https://x")), Ok(BuildPlan { pro: false, license_url: None }));
        assert_eq!(build_plan(true, true, Some(" https://lic.example.org ")), Ok(BuildPlan { pro: true, license_url: Some("https://lic.example.org".into()) }));
        // never quietly the free edition
        assert_eq!(build_plan(true, false, Some("https://x")), Err(Blocked::NoProSource));
        assert_eq!(build_plan(true, true, None), Err(Blocked::NoLicence));
        assert_eq!(build_plan(true, true, Some("  ")), Err(Blocked::NoLicence));
        assert_eq!(serde_json::to_value(Blocked::NoProSource).unwrap(), "no-pro-source");
        assert!(Blocked::NoProSource.message().contains("pro/"));
    }

    #[test]
    fn the_database_is_copied_before_the_swap_and_old_copies_go() {
        let dir = tempfile::tempdir().unwrap();
        let db = dir.path().join("live.db");
        let c = rusqlite::Connection::open(&db).unwrap();
        c.execute_batch("PRAGMA journal_mode=WAL; CREATE TABLE t (x TEXT); INSERT INTO t VALUES ('chat');").unwrap();
        let backups = dir.path().join("backups");
        for i in 0..(KEEP_DB_BACKUPS + 2) {
            backup_db_to(&c, &backups, &format!("20261217-1200{i:02}")).unwrap();
        }
        let copy = backup_db_to(&c, &backups, "20261217-130000").unwrap();
        let read = rusqlite::Connection::open(&copy).unwrap();
        let x: String = read.query_row("SELECT x FROM t", [], |r| r.get(0)).unwrap();
        assert_eq!(x, "chat");
        let left = std::fs::read_dir(&backups).unwrap().count();
        assert_eq!(left, KEEP_DB_BACKUPS);
        assert!(copy.exists(), "the newest stays");
        // the same second again (the first copy still open): a second copy beside it, no failure
        let again = backup_db_to(&c, &backups, "20261217-130000").unwrap();
        assert_ne!(again, copy);
        assert!(again.exists() && copy.exists());
    }

    #[test]
    fn repo_root_is_this_checkout() {
        assert!(repo_root().is_some_and(|r| r.join("src-tauri").join("Cargo.toml").is_file()));
    }
}
