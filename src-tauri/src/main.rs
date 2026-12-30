// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::fs;
use std::io;
use std::path::Path;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager, Runtime, State};
use tauri_plugin_deep_link::DeepLinkExt;

#[derive(Default)]
struct PendingDeepLink(Mutex<Option<String>>);

impl PendingDeepLink {
    fn set(&self, link: String) {
        *self.0.lock().expect("pending deep link poisoned") = Some(link);
    }

    fn take(&self) -> Option<String> {
        self.0.lock().expect("pending deep link poisoned").take()
    }
}

fn main() {
    let mut builder = tauri::Builder::default()
        .manage(PendingDeepLink::default())
        .plugin(tauri_plugin_opener::init());

    #[cfg(desktop)]
    {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
          // On Linux and Windows deep links are delivered as a command line argument to a new app process.
          // Check if there is more than one argument (the first one is the executable path), which if it is the case, could be a possible deep link.
          // Do note when defining deep link schemes at runtime, you must also check `argv` rather than directly emitting it as a deep link event. As the user could trigger a fake deep link manually by passing an arbitrary string as an argument.
          // In our case the checking is being handled on the JavaScript side (the frontend).
          if argv.len() > 1 {
              // Emit the deep link event only if there's a second argument
              println!("A new app instance was opened with {argv:?}. A `deep-link-received` event was emitted with the payload {:?} to the frontend. The newly opened app instance was closed, as Takma only allows a single active instance.", argv[1]);
              focus_main_window(app.clone());
              app.emit("deep-link-received", &argv[1]).unwrap();
          } else {
              println!("A new app instance was opened by the user, this instance was closed as Takma only allows a single instance to be running at a given time.");
          }
        }));
    }

    builder
        .plugin(tauri_plugin_deep_link::init())
        .setup(|app| {
            #[cfg(desktop)]
            {
                if let Err(e) = app.deep_link().register("takma") {
                    eprintln! ("Failed to register deep link scheme: {e}");
                }
                capture_startup_deep_link(&app.handle());
            }
            Ok(())
        })
        .plugin(tauri_plugin_os::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(
            tauri_plugin_log::Builder::new()
                .max_file_size(1 * 1024 * 1024 /* bytes */)
                .level_for("tao", log::LevelFilter::Info)
                .build(),
        )
        .invoke_handler(tauri::generate_handler![
            move_directory,
            take_pending_deep_link
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

fn focus_main_window<R: Runtime>(app: AppHandle<R>) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

#[cfg(desktop)]
fn capture_startup_deep_link<R: Runtime>(app: &AppHandle<R>) {
    if let Some(link) = std::env::args()
        .skip(1)
        .find(|arg| arg.to_lowercase().starts_with("takma://"))
    {
        app.state::<PendingDeepLink>().set(link);
    }
}

#[tauri::command]
async fn move_directory(from: String, to: String) -> Result<(), String> {
    // Run filesystem I/O off the main thread so copying a large save folder across drives does not
    // freeze the UI.
    tauri::async_runtime::spawn_blocking(move || {
        move_directory_impl(Path::new(&from), Path::new(&to))
    })
    .await
    .map_err(|e| format!("Failed to join directory move task: {e}"))?
}

fn is_cross_device_error(err: &io::Error) -> bool {
    if err.kind() == io::ErrorKind::CrossesDevices {
        return true;
    }

    // Explicit OS error code fallbacks: Windows ERROR_NOT_SAME_DEVICE (17) and Unix EXDEV (18).
    #[cfg(windows)]
    if err.raw_os_error() == Some(17) {
        return true;
    }
    #[cfg(unix)]
    if err.raw_os_error() == Some(18) {
        return true;
    }

    false
}

/// Moves a directory from `from` to `to`.
///
/// We try `fs::rename` first because on the same drive it is instant, atomic, writes zero data,
/// and requires no extra free disk space (even for multi-GB save folders). When the user moves
/// their save folder across drives/partitions (e.g. `C:\AppData\...\Takma` -> `D:\Takma`),
/// `fs::rename` fails with a cross-device error (`ERROR_NOT_SAME_DEVICE` / `EXDEV`), so we fall
/// back to a staged copy -> atomic publish -> cleanup sequence.
fn move_directory_impl(from: &Path, to: &Path) -> Result<(), String> {
    if !from.is_dir() {
        return Err(format!("Source directory does not exist: {}", from.display()));
    }

    let canonical_from = fs::canonicalize(from)
        .map_err(|e| format!("Failed to resolve source directory '{}': {e}", from.display()))?;

    if fs::symlink_metadata(to).is_ok() {
        // Selecting the exact directory already in use is a safe no-op.
        if fs::canonicalize(to).ok().as_ref() == Some(&canonical_from) {
            return Ok(());
        }
        return Err(format!("Destination directory already exists: {}", to.display()));
    }

    let to_parent = to
        .parent()
        .ok_or_else(|| format!("Destination path has no parent directory: {}", to.display()))?;
    fs::create_dir_all(to_parent).map_err(|e| {
        format!(
            "Failed to create destination parent directory '{}': {e}",
            to_parent.display()
        )
    })?;

    // Reject moving a directory into a subdirectory of itself before touching disk, otherwise the
    // recursive copy fallback would loop infinitely.
    let canonical_to_parent = fs::canonicalize(to_parent).map_err(|e| {
        format!(
            "Failed to resolve destination parent directory '{}': {e}",
            to_parent.display()
        )
    })?;
    if canonical_to_parent.starts_with(&canonical_from) {
        return Err(format!(
            "Cannot move directory '{}' inside itself ('{}')",
            from.display(),
            to.display()
        ));
    }

    match fs::rename(from, to) {
        Ok(()) => Ok(()),
        Err(err) if is_cross_device_error(&err) => {
            log::info!(
                "Cross-device move detected ({} -> {}); falling back to staged copy",
                from.display(),
                to.display()
            );
            move_directory_across_devices(from, to, to_parent)
        }
        Err(err) => Err(format!(
            "Failed to rename '{}' to '{}': {err}",
            from.display(),
            to.display()
        )),
    }
}

/// Copies `from` into a hidden sibling staging folder on the destination drive first, then
/// atomically renames that staging folder to `to`, and finally removes `from`.
///
/// Staging on the destination drive ensures that a mid-copy failure (disk full, crash, locked
/// file) never leaves a half-copied `Takma` folder at `to`, and makes publishing `to` a single
/// atomic same-drive `fs::rename`.
fn move_directory_across_devices(from: &Path, to: &Path, to_parent: &Path) -> Result<(), String> {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let staging_dir = to_parent.join(format!(".takma-move-{}-{nanos}", std::process::id()));
    fs::create_dir(&staging_dir).map_err(|e| {
        format!(
            "Failed to create staging directory '{}': {e}",
            staging_dir.display()
        )
    })?;

    let staged_result = (|| -> Result<(), String> {
        copy_dir_recursive(from, &staging_dir)?;
        fs::rename(&staging_dir, to).map_err(|e| {
            format!(
                "Failed to publish staged directory '{}' to '{}': {e}",
                staging_dir.display(),
                to.display()
            )
        })
    })();

    if let Err(err) = staged_result {
        let _ = fs::remove_dir_all(&staging_dir);
        return Err(err);
    }

    // At this point `to` is completely copied and atomically in place. If removing the original
    // folder fails (e.g. a transient Windows Explorer or antivirus lock), log a warning and still
    // succeed so Takma switches cleanly to the new location instead of getting stuck with `to`
    // already existing on retry.
    if let Err(err) = fs::remove_dir_all(from) {
        log::warn!(
            "Moved save directory to '{}', but failed to remove original directory '{}': {}",
            to.display(),
            from.display(),
            err
        );
    }

    Ok(())
}

fn copy_file_checked(src: &Path, dst: &Path) -> Result<(), String> {
    let expected_len = fs::metadata(src)
        .map_err(|e| format!("Failed to read metadata for '{}': {e}", src.display()))?
        .len();
    let copied_len = fs::copy(src, dst)
        .map_err(|e| format!("Failed to copy '{}' to '{}': {e}", src.display(), dst.display()))?;
    if copied_len != expected_len {
        return Err(format!(
            "Incomplete copy for '{}': expected {expected_len} bytes, copied {copied_len}",
            src.display()
        ));
    }
    Ok(())
}

fn copy_dir_recursive(src: &Path, dst: &Path) -> Result<(), String> {
    let entries = fs::read_dir(src)
        .map_err(|e| format!("Failed to read directory '{}': {e}", src.display()))?;

    for entry_res in entries {
        let entry = entry_res
            .map_err(|e| format!("Failed to read directory entry in '{}': {e}", src.display()))?;
        let file_type = entry
            .file_type()
            .map_err(|e| format!("Failed to inspect '{}': {e}", entry.path().display()))?;

        let src_path = entry.path();
        let dst_path = dst.join(entry.file_name());

        if file_type.is_dir() {
            fs::create_dir(&dst_path)
                .map_err(|e| format!("Failed to create directory '{}': {e}", dst_path.display()))?;
            copy_dir_recursive(&src_path, &dst_path)?;
        } else if file_type.is_file() {
            copy_file_checked(&src_path, &dst_path)?;
        } else if file_type.is_symlink() {
            #[cfg(unix)]
            {
                let target = fs::read_link(&src_path)
                    .map_err(|e| format!("Failed to read symlink '{}': {e}", src_path.display()))?;
                std::os::unix::fs::symlink(&target, &dst_path)
                    .map_err(|e| format!("Failed to create symlink '{}': {e}", dst_path.display()))?;
            }
            #[cfg(not(unix))]
            {
                // Creating symlinks on Windows requires elevated privileges or Developer Mode;
                // dereference symlinked files/folders instead (skipping cyclic directory links).
                let meta = fs::metadata(&src_path).map_err(|e| {
                    format!("Failed to resolve symlink target '{}': {e}", src_path.display())
                })?;
                if meta.is_file() {
                    copy_file_checked(&src_path, &dst_path)?;
                } else if meta.is_dir() {
                    let canonical_src = fs::canonicalize(src).map_err(|e| {
                        format!("Failed to canonicalize '{}': {e}", src.display())
                    })?;
                    let canonical_target = fs::canonicalize(&src_path).map_err(|e| {
                        format!("Failed to canonicalize symlink target '{}': {e}", src_path.display())
                    })?;
                    if !canonical_src.starts_with(&canonical_target) {
                        fs::create_dir(&dst_path).map_err(|e| {
                            format!("Failed to create directory '{}': {e}", dst_path.display())
                        })?;
                        copy_dir_recursive(&src_path, &dst_path)?;
                    }
                }
            }
        }
    }

    Ok(())
}

#[tauri::command]
fn take_pending_deep_link(state: State<'_, PendingDeepLink>) -> Option<String> {
    state.take()
}