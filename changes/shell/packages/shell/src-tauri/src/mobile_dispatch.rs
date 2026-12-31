//! PC client for the paired phone's work queue. Only the signed-in Windows
//! user's installed companion can supply requests. No listener in the shell.
use serde_json::Value;

#[tauri::command]
pub async fn mobile_house_dispatch(adk: String, packet: Value) -> Result<Value, String> {
    #[cfg(windows)]
    {
        use std::path::Path;
        let profile = std::env::var_os("USERPROFILE").ok_or("profile")?;
        let home = Path::new(&profile);
        let expected = home.join("naia-adk");
        if Path::new(&adk) != expected || Path::new(&crate::current_adk_path()?) != expected {
            return Ok(Value::Null);
        }
        let bytes = serde_json::to_vec(&packet).map_err(|_| "packet")?;
        if bytes.len() > 2_000_000 { return Err("size".into()); }
        let runtime = home.join(".naia-runtime");
        let res = tokio::time::timeout(std::time::Duration::from_secs(2), exchange(&runtime, bytes)).await;
        if let Ok(Ok(value)) = res { return Ok(value); }
    }
    #[cfg(not(windows))]
    let _ = (adk, packet);
    Ok(Value::Null)
}

#[cfg(windows)]
async fn exchange(runtime: &std::path::Path, mut bytes: Vec<u8>) -> Result<Value, ()> {
    use std::os::windows::io::AsRawHandle;
    use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
    use tokio::net::windows::named_pipe::ClientOptions;
    use windows_sys::Win32::Foundation::CloseHandle;
    use windows_sys::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, PROCESS_QUERY_LIMITED_INFORMATION,
    };
    #[link(name = "kernel32")]
    extern "system" {
        fn GetNamedPipeServerProcessId(pipe: *mut std::ffi::c_void, pid: *mut u32) -> i32;
    }
    let endpoint = super::personal_checkin::read_small(
        &runtime.join("naia-access").join("house-endpoint.json"), 512);
    let name = endpoint["pipe"].as_str().ok_or(())?;
    let key = name.strip_prefix(r"\\.\pipe\NaiaHouse-").ok_or(())?;
    if key.len()!=43 || !key.bytes().all(|c| c.is_ascii_alphanumeric() || c==b'_' || c==b'-') {
        return Err(());
    }
    let mut pipe = ClientOptions::new().open(name).map_err(|_| ())?;
    let mut pid=0;
    let mut buf=[0u16; 2048];
    let mut size=buf.len() as u32;
    // SAFETY: pipe is live, output buffers are owned and sized here. The
    // process handle returned by OpenProcess is closed on every path.
    unsafe {
        if GetNamedPipeServerProcessId(pipe.as_raw_handle(), &mut pid)==0 || pid==0 ||
            endpoint["pid"].as_u64()!=Some(pid as u64) { return Err(()); }
        let process=OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION,0,pid);
        if process.is_null() { return Err(()); }
        let ok=QueryFullProcessImageNameW(process,0,buf.as_mut_ptr(),&mut size);
        CloseHandle(process);
        if ok==0 { return Err(()); }
    }
    let image=String::from_utf16(&buf[..size as usize]).map_err(|_|())?;
    if !image.eq_ignore_ascii_case(&runtime.join("mobile").join("mobile-private.exe").to_string_lossy()) {
        return Err(());
    }
    bytes.push(b'\n');
    pipe.write_all(&bytes).await.map_err(|_|())?;
    let mut data=Vec::new();
    BufReader::new(pipe.take(64*1024)).read_until(b'\n', &mut data).await.map_err(|_|())?;
    if data.last()!=Some(&b'\n') { return Err(()); }
    serde_json::from_slice(&data).map_err(|_|())
}
