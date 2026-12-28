// The renderer can request one local operation, never supply paths or commands.
use std::{fs, path::PathBuf};

fn access(view: &tauri::Webview) -> Result<PathBuf, String> {
    if !cfg!(windows) || view.label() != "main" || view.window().label() != "main" {
        return Err("desktop".into());
    }
    let url = view.url().map_err(|_| "origin")?;
    if !matches!((url.scheme(), url.host_str()), ("http" | "https", Some("tauri.localhost")) | ("tauri", Some("localhost"))) {
        return Err("origin".into());
    }
    let dir = PathBuf::from(std::env::var_os("USERPROFILE").ok_or("home")?)
        .join(".naia-runtime").join("naia-access");
    if !dir.join("house-project.json").is_file() {return Err("setup".into());}
    Ok(dir)
}

#[tauri::command]
pub fn house_build_status(webview: tauri::Webview) -> Result<serde_json::Value, String> {
    let dir = access(&webview)?;
    let path = dir.join("house-update.json");
    if !path.is_file() { return Ok(serde_json::Value::Null); }
    if fs::metadata(&path).map_err(|_| "status")?.len() > 2048 {return Err("status".into());}
    let mut v: serde_json::Value = serde_json::from_slice(&fs::read(path).map_err(|_|"status")?).map_err(|_|"status")?;
    #[cfg(windows)]
    if v["state"] == "running" {
        use std::os::windows::fs::OpenOptionsExt;
        if fs::OpenOptions::new().read(true).share_mode(0).open(dir.join("house-update.lock")).is_ok() {
            v["state"] = "failed".into();
        }
    }
    Ok(v)
}

#[tauri::command]
pub async fn house_build_start(webview: tauri::Webview) -> Result<bool, String> {
    let dir = access(&webview)?;
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        use std::process::{Command,Stdio};
        use windows_sys::Win32::UI::WindowsAndMessaging::{MessageBoxW,MB_YESNO,MB_DEFBUTTON2,MB_ICONQUESTION,IDYES};
        let message: Vec<u16> = "현재 PC의 나이아 소스를 검사하고 빌드할까요?\n\n빌드 과정에서 수정한 코드가 이 계정으로 실행됩니다. 신뢰하는 변경인지 확인해 주세요.\n검사를 통과하면 기억과 기존 실행 파일을 백업한 뒤 PC 나이아만 다시 엽니다. 작업 중이거나 저장하지 않은 내용이 있으면 적용을 보류합니다.\0".encode_utf16().collect();
        let title: Vec<u16> = "Naia · 소스 적용 및 재시작\0".encode_utf16().collect();
        let owner=webview.window().hwnd().map_err(|_|"window")?.0;
        if unsafe {MessageBoxW(owner as _,message.as_ptr(),title.as_ptr(),MB_YESNO|MB_DEFBUTTON2|MB_ICONQUESTION)} != IDYES {return Ok(false)}
        let shell = PathBuf::from(fs::read_to_string(dir.join("house-pwsh.txt")).map_err(|_|"pwsh")?.trim());
        let shell = shell.canonicalize().map_err(|_|"pwsh")?;
        let pf = PathBuf::from(std::env::var_os("ProgramFiles").ok_or("pwsh")?).canonicalize().map_err(|_|"pwsh")?;
        let relative = shell.strip_prefix(pf).map_err(|_|"pwsh")?.to_string_lossy().replace('\\',"/");
        let parts:Vec<_> = relative.split('/').collect();
        if relative != "PowerShell/7/pwsh.exe" && !(parts.len()==6 && parts[0]=="WindowsApps" &&
            parts[1].starts_with("OpenAI.CodexPrimaryRuntime.") && parts[1].ends_with("__3k8sg7r9htsxt")
            && parts[2..]==["dependencies","native","powershell","pwsh.exe"]) {return Err("pwsh".into())}
        // Materialize only the embedded, reviewed script. Keep its handle open
        // for the child to read, rejecting writers and replacements.
        use std::os::windows::fs::OpenOptionsExt;
        use std::io::Write;
        use sha2::{Digest, Sha256};
        let bytes = include_bytes!("house_build.ps1");
        // A successful update exits this process before the child finishes.
        // Reuse a verified copy per version rather than leaving one per PID.
        let runner = dir.join(format!("house-apply-{:x}.ps1", Sha256::digest(bytes)));
        if !runner.exists() {
            fs::OpenOptions::new().create_new(true).write(true).open(&runner)
                .and_then(|mut f| f.write_all(bytes)).map_err(|_|"script")?;
        }
        let held = fs::OpenOptions::new().read(true).share_mode(1).open(&runner).map_err(|_|"script")?;
        if fs::read(&runner).map_err(|_|"script")? != bytes.as_slice() { return Err("script".into()); }
        let mut child = Command::new(shell).args(["-NoLogo","-NoProfile","-NonInteractive","-File"]).arg(&runner)
            .current_dir(&dir).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null())
            .creation_flags(0x08000000).spawn().map_err(|_|"spawn")?;
        std::thread::spawn(move || { let _ = child.wait(); drop(held); });
        Ok(true)
    }
    #[cfg(not(windows))]
    {let _=dir; Err("desktop".into())}
}
