#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  // Saving files: the web view ignores downloads, so the app asks where to save and writes the file
  // itself (src/saveFile.ts). Links to other sites open in the browser (src/appShell.ts).
  // Restarting after an update (src/appUpdate.tsx).
  let builder = tauri::Builder::default()
    .plugin(tauri_plugin_dialog::init())
    .plugin(tauri_plugin_fs::init())
    .plugin(tauri_plugin_opener::init())
    .plugin(tauri_plugin_process::init());
  // Updates itself from the newest GitHub release (desktop only: phones update from a store or a new download).
  #[cfg(desktop)]
  let builder = builder.plugin(tauri_plugin_updater::Builder::new().build());
  // The table screen's own window (src/appShell.ts) goes when the GM's window does: with it left behind, the
  // app would run on with nothing to steer it by.
  #[cfg(desktop)]
  let builder = builder.on_window_event(|window, event| {
    if window.label() == "main" && matches!(event, tauri::WindowEvent::Destroyed) {
      use tauri::Manager;
      if let Some(table) = window.app_handle().get_webview_window("table") {
        let _ = table.close();
      }
    }
  });
  builder
    .setup(|app| {
      if cfg!(debug_assertions) {
        app.handle().plugin(
          tauri_plugin_log::Builder::default()
            .level(log::LevelFilter::Info)
            .build(),
        )?;
      }
      Ok(())
    })
    .run(tauri::generate_context!())
    .expect("error while building tauri application");
}
