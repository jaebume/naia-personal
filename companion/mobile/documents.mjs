// Local, lazy readers. Nothing leaves the phone until a deliberate send.
const encoder = new TextEncoder();
const LIMIT = 64000;
function collector() {
  const parts = [];
  let size = 0;
  return {
    append(value) {
      size += encoder.encode(value).length;
      if (size > LIMIT) throw Error('추출한 본문이 64KB를 넘습니다. 문서를 나누어 보내 주세요.');
      parts.push(value);
    },
    text() {
      const body = parts.join('').trim();
      if (!body || body.includes('\0')) throw Error('텍스트가 없습니다. 스캔본은 사진으로 보내 주세요.');
      return body;
    }
  };
}

async function pdfText(bytes) {
  const pdf = await import('./attachment-libs/pdf.min.mjs');
  pdf.GlobalWorkerOptions.workerSrc = '/attachment-libs/pdf.worker.min.mjs';
  const task = pdf.getDocument({
    data:bytes, isEvalSupported:false, useWasm:false, disableFontFace:true,
    cMapUrl:new URL('/attachment-libs/cmaps/', location.href).href, cMapPacked:true,
    maxImageSize:4000000, stopAtErrors:true
  });
  const out = collector();
  let timeout;
  try {
    const read = async () => {
      const doc = await task.promise;
      if (doc.numPages > 60) throw Error('PDF는 60쪽까지 가능합니다. 문서를 나누어 보내 주세요.');
      for (let i=1; i<=doc.numPages; i++) {
        const page = await doc.getPage(i);
        const stream = page.streamTextContent().getReader();
        try {
          while (true) {
            const {done, value} = await stream.read();
            if (done) break;
            for (const item of value.items) if (typeof item.str==='string') {
              out.append(item.str);
              if (item.hasEOL) out.append('\n');
            }
          }
          out.append('\n');
        } finally { await stream.cancel().catch(()=>{}); page.cleanup(); }
      }
      return out.text();
    };
    return await Promise.race([read(), new Promise((_, reject) => {
      timeout=setTimeout(()=>reject(Error('PDF 읽기 시간이 초과됐습니다.')), 25000);
    })]);
  } catch (err) {
    if (err.name==='PasswordException') throw Error('암호로 잠긴 PDF는 지원하지 않습니다.');
    if (err.name==='Error' && /^[가-힣]|^PDF/.test(err.message)) throw err;
    throw Error('PDF를 읽을 수 없습니다. 파일을 확인해 주세요.');
  } finally { clearTimeout(timeout); await task.destroy().catch(()=>{}); }
}

const entries = {
  docx:/^word\/document\.xml$/,
  hwpx:/^Contents\/section\d+\.xml$/,
  pptx:/^ppt\/slides\/slide\d+\.xml$/,
  xlsx:/^xl\/(?:worksheets\/sheet\d+|sharedStrings)\.xml$/
};

function parseXML(bytes) {
  const src = new TextDecoder('utf-8',{fatal:true}).decode(bytes);
  if (/<!DOCTYPE|<!ENTITY/i.test(src)) throw Error('외부 정의가 있는 문서는 지원하지 않습니다.');
  const xml = new DOMParser().parseFromString(src, 'application/xml');
  if (xml.querySelector('parsererror')) throw Error('문서 구조를 확인해 주세요.');
  return xml;
}
const byTag = (el, tag) => el.getElementsByTagNameNS('*',tag);

async function officeText(bytes, ext) {
  const {unzipSync} = await import('./attachment-libs/fflate.mjs');
  // Never expand arbitrary ZIP entries or read links, scripts, or embedded media.
  let remaining=4*1024*1024, count=0;
  const files = unzipSync(bytes, {filter({name,size,originalSize}) {
    if (++count > 2000) throw Error('문서 내 파일 수가 너무 많습니다.');
    if (!entries[ext].test(name)) return false;
    remaining -= Math.max(size,originalSize);
    if (remaining<0) throw Error('문서의 압축을 푼 본문이 4MB를 넘습니다.');
    return true;
  }});
  const out = collector();
  const shared = files['xl/sharedStrings.xml'];
  const strings = shared ? Array.from(byTag(parseXML(shared),'si'), item=>item.textContent) : [];
  const names = Object.keys(files).filter(x=>x!=='xl/sharedStrings.xml').sort((a,b)=>a.localeCompare(b,'en',{numeric:true}));
  if (!names.length) throw Error('문서 본문이 없습니다. 파일 형식이나 암호 설정을 확인해 주세요.');
  for (const name of names) {
    const xml = parseXML(files[name]);
    if (ext==='xlsx') {
      for (const row of byTag(xml,'row')) {
        for (const cell of byTag(row,'c')) {
          const type=cell.getAttribute('t'), v=byTag(cell,'v')[0]?.textContent;
          const value=type==='s'?strings[Number(v)]:type==='inlineStr'?byTag(cell,'is')[0]?.textContent:v;
          if (value!=null) out.append((cell.getAttribute('r')||'')+': '+value+'\t');
        }
        out.append('\n');
      }
    } else {
      // Only text runs. Never insert document markup into the UI.
      for (const el of byTag(xml,'*')) {
        if (el.localName==='p' || el.localName==='br') out.append('\n');
        if (el.localName==='tab') out.append('\t');
        if (el.localName==='t') out.append(el.textContent);
      }
    }
    out.append('\n');
  }
  return out.text();
}

export async function documentText(file, ext) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (ext==='pdf' && String.fromCharCode(...bytes.subarray(0,5))==='%PDF-') return pdfText(bytes);
  if (Object.hasOwn(entries,ext) && bytes.length>=22 && bytes[0]===80 && bytes[1]===75 && bytes[2]===3 && bytes[3]===4) {
    try { return await officeText(bytes, ext); }
    catch (err) { if (/^[가-힣]/.test(err.message)) throw err; }
  }
  throw Error('지원하는 PDF·DOCX·HWPX·PPTX·XLSX 파일인지 확인해 주세요.');
}
