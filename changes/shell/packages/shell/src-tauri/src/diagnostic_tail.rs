// Poll the live end of a diagnostic file without pushing the entire log through IPC.
use std::io::{Read, Seek, SeekFrom};
const WINDOW: u64 = 128 * 1024;

pub fn read(mut file: impl Read + Seek, offset: u64) -> std::io::Result<(String, u64)> {
    let end = file.seek(SeekFrom::End(0))?;
    let cursor = if offset > end { 0 } else { offset };
    if cursor == end { return Ok((String::new(), end)); }
    let start = cursor.max(end.saturating_sub(WINDOW));
    file.seek(SeekFrom::Start(start))?;
    let mut buf = Vec::with_capacity((end-start) as usize);
    file.take(end - start).read_to_end(&mut buf)?;
    let first = if start > cursor {
        buf.iter().position(|b| *b == b'\n').map_or(buf.len(), |i| i+1)
    } else { 0 };
    // Wait for a complete line, including when a multibyte syllable is split across writes.
    let last = buf.iter().rposition(|b| *b == b'\n').map_or(0, |i| i+1);
    let last = first.max(last);
    Ok((String::from_utf8_lossy(&buf[first..last]).into_owned(), start + last as u64))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    #[test]
    fn partial_korean_and_rotation() {
        let data = "a\n나이아\n".as_bytes();
        let (s, cur) = read(Cursor::new(&data[..3]),0).unwrap();
        assert_eq!((s.as_str(),cur),("a\n",2));
        let (s, cur) = read(Cursor::new(data),cur).unwrap();
        assert_eq!(s,"나이아\n");
        assert_eq!(read(Cursor::new(data),cur).unwrap(),(String::new(),cur));
        assert_eq!(read(Cursor::new(b"new\n"),cur).unwrap(),("new\n".into(),4));
    }
    #[test]
    fn bounded_window() {
        let mut bytes = vec![b'a'; WINDOW as usize*2];
        bytes.extend_from_slice(b"\ntail\n");
        let n = bytes.len() as u64;
        assert_eq!(read(Cursor::new(bytes),0).unwrap(),("tail\n".into(),n));
    }
}
