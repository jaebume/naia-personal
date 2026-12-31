//! Local PC/mobile coordination. No listener, credentials or chat contents in the presence files.
use serde_json::{json, Value};
use std::{fs::{self, File, OpenOptions}, io::{Read, Write}, path::Path, sync::Mutex, time::{SystemTime, UNIX_EPOCH}};
static SERIAL: Mutex<()> = Mutex::new(());
fn millis() -> u64 { SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_millis() as u64 }
fn session(s:&str)->bool {
    let b=s.as_bytes();
    b.len()==24 && b.starts_with(b"chat-") && b[5..18].iter().all(u8::is_ascii_digit) &&
    b[18]==b'-' && b[19..].iter().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit())
}
fn safe_dir(p:&Path)->bool {
    let Ok(m)=p.symlink_metadata() else {return false};
    #[cfg(windows)] {
        use std::os::windows::fs::MetadataExt;
        if m.file_attributes() & 0x400 != 0 { return false }
    }
    m.is_dir() && !m.is_symlink()
}
fn regular(f:&File)->bool {
    if !f.metadata().is_ok_and(|m| m.is_file()) {return false}
    #[cfg(windows)] {
        use std::os::windows::io::AsRawHandle;
        use windows_sys::Win32::Storage::FileSystem::{GetFileInformationByHandle,BY_HANDLE_FILE_INFORMATION};
        // SAFETY: live File owns the handle for the duration of the call.
        unsafe {
            let mut info:BY_HANDLE_FILE_INFORMATION=std::mem::zeroed();
            GetFileInformationByHandle(f.as_raw_handle(), &mut info)!=0 &&
            info.nNumberOfLinks==1 && info.dwFileAttributes & 0x400==0
        }
    }
    #[cfg(unix)] { use std::os::unix::fs::MetadataExt; f.metadata().is_ok_and(|m|m.nlink()==1) }
    #[cfg(not(any(unix,windows)))] {false}
}
pub(super) fn read_small(p:&Path,max:u64)->Value {
    let Ok(m)=p.symlink_metadata() else {return Value::Null};
    if !m.is_file() || m.len()>max {return Value::Null}
    let Ok(f)=File::open(p) else {return Value::Null};
    if !regular(&f) {return Value::Null}
    let mut buf=Vec::new();
    if f.take(max+1).read_to_end(&mut buf).is_err() || buf.len() as u64>max {return Value::Null}
    serde_json::from_slice(buf.strip_prefix(&[239,187,191]).unwrap_or(&buf)).unwrap_or_default()
}
fn size(p:&Path)->u64 {p.symlink_metadata().ok().filter(|m|m.is_file()).map(|m|m.len()).unwrap_or(0)}
fn publish(dir:&Path, state:&Value)->Result<(),String>{
    let mut temp=tempfile::NamedTempFile::new_in(dir).map_err(|_|"presence")?;
    serde_json::to_writer(temp.as_file_mut(),state).map_err(|_|"state")?;
    temp.persist(dir.join("checkin-pc.json")).map_err(|_|"publish")?;
    Ok(())
}
fn append(p:&Path, expected:u64, record:&Value)->Result<(),String>{
    let mut opts=OpenOptions::new();
    opts.append(true).read(true);
    if expected==0 {opts.create_new(true);}
    #[cfg(windows)] {
        use std::os::windows::fs::OpenOptionsExt;
        opts.custom_flags(0x00200000).share_mode(1); // open reparse point itself; exclude concurrent writers
    }
    let mut f=opts.open(p).map_err(|_|"changed")?;
    if !regular(&f) || f.metadata().map_err(|_|"read")?.len()!=expected || expected>16*1024*1024-4096 {return Err("changed".into())}
    if expected>0 {
        use std::io::{Seek,SeekFrom};
        f.seek(SeekFrom::End(-1)).map_err(|_|"seek")?;
        let mut last=[0u8;1];
        if f.read_exact(&mut last).is_err() || last!=[b'\n'] {return Err("incomplete".into())}
    }
    let mut bytes=serde_json::to_vec(record).map_err(|_|"encode")?;
    bytes.push(b'\n');
    f.write_all(&bytes).and_then(|_|f.sync_data()).map_err(|_|"save".into())
}
// A single bounded file, published only after a completed local save. Never
// follow paths from the UI or accept the destination from a mobile client.
#[tauri::command]
pub async fn publish_house(snapshot: Value, adk: String) -> Result<(),String> {
    let _guard=SERIAL.lock().map_err(|_|"busy")?;
    let home=crate::current_adk_path()?;
    let base=Path::new(&home);
    let dir=base.join("naia-settings");
    if base!=Path::new(&adk) || !safe_dir(base) || !safe_dir(&dir) {return Err("workspace".into())}
    let id=|s:&Value| s.as_str().is_some_and(|s| !s.is_empty() && s.len()<=48 &&
        s.bytes().all(|b| b.is_ascii_alphanumeric() || b==b'-' || b==b'_'));
    let members=snapshot["members"].as_array().ok_or("roster")?;
    if members.len()>4 || !members.iter().all(id) {return Err("roster".into())}
    let room=&snapshot["room"];
    // Copy only the two bounded public layouts, never the editor's undo history.
    let clean_layout=|room:&Value| -> Result<Value,String> {
    let space=room["space"].as_str().unwrap_or("hanok");
    if !matches!(space,"hanok"|"office"){return Err("space".into())}
    let items=room["items"].as_array().ok_or("layout")?;
    if items.len()>28 ||
        !matches!(room["light"].as_str(),Some("day"|"dusk"|"night")) {return Err("layout".into())}
    let cleaned=items.iter().enumerate().map(|(slot,i)| {
        if !id(&i["kind"]) || !["x","y","scale"].iter().all(|k|i[*k].as_f64().is_some_and(|n|(0.0..=150.0).contains(&n))) {
            return Err("furniture")
        }
        Ok(json!({"kind":i["kind"],"slot":slot,"x":i["x"],"y":i["y"],"scale":i["scale"],"unlit":i["unlit"]==true}))
    }).collect::<Result<Vec<Value>,&str>>()?;
    Ok(json!({"space":space,"light":room["light"],"followClock":room["followClock"]==true,"items":cleaned}))
    };
    let mut active=clean_layout(room)?;
    if !room["other"].is_null(){
        let other=clean_layout(&room["other"])?;
        if other["space"]==active["space"]{return Err("space".into())}
        active["other"]=other;
    }
    let value=json!({"v":1,"members":members,"limit":4,"room":active});
    let mut temp=tempfile::NamedTempFile::new_in(&dir).map_err(|_|"layout")?;
    serde_json::to_writer(temp.as_file_mut(),&value).map_err(|_|"layout")?;
    temp.persist(dir.join("house.json")).map_err(|_|"publish")?;
    Ok(())
}
// The phone selects a catalog id only. Resolve it inside this ADK, never via a
// browser-supplied path. Leave the request on disk until the UI has persisted it.
#[tauri::command]
pub async fn mobile_avatar_request(ack: Option<String>) -> Result<Value,String> {
    let home=crate::current_adk_path()?;
    let _guard=SERIAL.lock().map_err(|_|"busy")?;
    Ok(avatar_request(Path::new(&home),ack.as_deref()))
}
fn avatar_request(home:&Path,ack:Option<&str>)->Value {
    let dir=home.join("naia-settings");
    let path=dir.join("mobile-avatar.json");
    if !path.is_file() || !safe_dir(home) || !safe_dir(&dir){return Value::Null;}
    let m=read_small(&path,512);
    let (Some(id),Some(nonce),Some(ts))=(m["id"].as_str(),m["nonce"].as_str(),m["createdAt"].as_u64()) else{return Value::Null};
    if m["v"]!=1 || nonce.len()!=32 || !nonce.bytes().all(|b|b.is_ascii_hexdigit()) || ts==0 || ts>millis()+60000
        || !matches!(id,"Moonbrush"|"Moonbrush3D"|"Moonwhite"|"PlumBlossom"|"Starfall"|
             "LunarCards"|"LunarCards3D"|"RoseArc"|"RoseArc3D"|"ScarletReaper"|"ScarletReaper3D"|
             "SnowDrum"|"SnowDrum3D"|"naia"|"naia-anime"|"jina"|"jina-anime"|"minho"|"minho-anime"){
        return Value::Null
    }
    let root=dir.join("nva-files");
    let model=root.join(id);
    if !safe_dir(&root) || !safe_dir(&model) || !safe_dir(&model.join("clips"))
        || !read_small(&model.join("manifest.json"),524288)["meta"]["name"].is_string(){return Value::Null;}
    if ack==Some(nonce) {
        let ui=read_small(&dir.join("ui-config.json"),524288);
        if ui["avatarProvider"]=="naia-video-avatar" && ui["nvaModel"].as_str()==model.to_str() {
            // Claim atomically and recheck. If another selection won the race,
            // put it back without ever overwriting an even newer one.
            if let Ok(tmp)=tempfile::tempdir_in(&dir) {
                let claimed=tmp.path().join("request");
                if fs::rename(&path,&claimed).is_ok() && read_small(&claimed,512)!=m {
                    if fs::hard_link(&claimed,&path).is_err() && !path.exists(){let _=tmp.keep();}
                }
            }
            return Value::Null;
        }
    }
    json!({"model":model,"nonce":nonce,"home":home})
}
#[tauri::command]
pub async fn checkin_bridge(id:String, busy:bool, enabled:bool, next:u64, working:u64, post:Option<Value>)->Result<Value,String>{
    let home=crate::current_adk_path()?;
    bridge(Path::new(&home),&id,busy,enabled,next,working,post)
}
fn bridge(home:&Path,id:&str,busy:bool,enabled:bool,next:u64,working:u64,post:Option<Value>)->Result<Value,String>{
    let _guard=SERIAL.lock().map_err(|_|"busy")?;
    let settings=home.join("naia-settings");
    let dir=home.join("conversations");
    if !session(id)||!safe_dir(home)||!safe_dir(&settings)||!safe_dir(&dir){return Err("workspace".into())}
    let p=dir.join(format!("{id}.jsonl"));
    let now=millis();
    let phone=read_small(&settings.join("checkin-phone.json"),2048);
    let fresh=now.abs_diff(phone["at"].as_u64().unwrap_or(0))<=22000;
    let phone_id=phone["session"].as_str().filter(|s|session(s)).unwrap_or("");
    let task=read_small(&settings.join("checkin-job.json"),2048);
    let task_fresh=now.abs_diff(task["at"].as_u64().unwrap_or(0))<=35000;
    let task_start=if task_fresh {task["working"].as_u64().unwrap_or(0)}else{0};
    let task_session=task["session"].as_str().filter(|s|session(s)).unwrap_or("");
    let mobile_busy=task_start!=0 || (fresh && phone["busy"]==true);
    let client=phone["client"].as_str().filter(|s|s.len()==36 && s.bytes().all(|c| c.is_ascii_hexdigit() || c==b'-')).unwrap_or("");
    let prev=read_small(&settings.join("checkin-pc.json"),2048);
    let mut last=prev["last"].as_u64().unwrap_or(0).min(now);
    let mut target=String::new();
    if let Some(msg)=post {
        let cfg=read_small(&settings.join("ui-config.json"),1024*1024);
        if !enabled || busy || mobile_busy || cfg["proactiveSpeechPermitted"]!=true ||
           cfg["proactiveSpeechProfile"]!="personal_checkin" ||
           now.saturating_sub(last)<60_000 {return Err("inactive".into())}
        let text=msg["text"].as_str().unwrap_or("").trim();
        if text.is_empty()||text.len()>1024||text.chars().any(char::is_control){return Err("text".into())}
        let expected=msg["size"].as_u64().ok_or("size")?;
        if cfg["ttsEnabled"]==true && msg["audio"]==true && fresh && phone["audio"]==true &&
           (phone_id==id || (phone_id.is_empty() && phone["follow"]==true)) && msg["route"]!="pc" {
            target=client.to_owned();
        }
        let row=json!({"role":"assistant","content":text,"timestamp":now,"emotion":"happy",
            "proactive":true,"playOn":target});
        append(&p,expected,&row)?;
        last=now;
    }
    let state=json!({"at":now,"session":id,"busy":busy,"enabled":enabled,"next":next,"last":last,"working":working});
    if prev["session"]!=id || prev["busy"]!=busy || prev["enabled"]!=enabled || last!=prev["last"].as_u64().unwrap_or(0)
        || prev["working"]!=working || now.abs_diff(prev["at"].as_u64().unwrap_or(0))>=15000 {
        // A committed line is authoritative even if the ephemeral status file is locked.
        if let Err(e)=publish(&settings,&state){if last!=now{return Err(e)}}
    }
    Ok(json!({"at":now,"size":size(&p),"last":last,"mobileBusy":mobile_busy,
        "mobile":if task_fresh && !task_session.is_empty() {task_session} else if fresh {phone_id} else {""},
        "phoneWorking":task_start, "target":target}))
}
