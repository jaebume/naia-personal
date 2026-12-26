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
  xlsx:/^xl\/(?:(?:worksheets\/sheet\d+|sharedStrings|workbook)\.xml|_rels\/workbook\.xml\.rels)$/
};

function parseXML(bytes) {
  const src = new TextDecoder('utf-8',{fatal:true}).decode(bytes);
  if (/<!DOCTYPE|<!ENTITY/i.test(src)) throw Error('외부 정의가 있는 문서는 지원하지 않습니다.');
  const xml = new DOMParser().parseFromString(src, 'application/xml');
  if (xml.querySelector('parsererror')) throw Error('문서 구조를 확인해 주세요.');
  return xml;
}
const byTag = (el, tag) => el.getElementsByTagNameNS('*',tag);

function visibleSheets(files,scope){
  const book=files['xl/workbook.xml'], rels=files['xl/_rels/workbook.xml.rels'];
  if(!book||!rels)throw Error('시트의 숨김 여부를 확인할 수 없습니다.');
  const paths=new Map(), seen=new Set(), sheets=[];
  for(const link of byTag(parseXML(rels),'Relationship')){
    const id=link.getAttribute('Id'), target=link.getAttribute('Target')||'';
    if(link.getAttribute('TargetMode')==='External'||!id)continue;
    const match=target.match(/^(?:\/xl\/|\.\/)?(worksheets\/sheet\d+\.xml)$/);
    if(match){
      if(paths.has(id))throw Error('시트 연결 정보가 중복되었습니다.');
      paths.set(id,'xl/'+match[1]);
    }
  }
  for(const sheet of byTag(parseXML(book),'sheet')){
    const state=sheet.getAttribute('state')||'visible';
    const id=sheet.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships','id')||
      sheet.getAttributeNS('http://purl.oclc.org/ooxml/officeDocument/relationships','id');
    const path=paths.get(id);
    if(path&&seen.has(path))throw Error('시트 연결 정보가 중복되었습니다.');
    if(path)seen.add(path);
    if(state!=='visible'){scope.sheets++;continue}
    if(!path||!files[path])throw Error('보이는 시트의 연결 정보를 확인할 수 없습니다.');
    sheets.push(path);
  }
  return sheets;
}

function readSheet(xml,strings,out,scope){
  const yes=v=>v==='1'||v==='true',zero=(el,attr)=>el.hasAttribute(attr)&&Number(el.getAttribute(attr))===0;
  const excluded=new Uint8Array(16385);
  for(const col of byTag(xml,'col')){
    if(!yes(col.getAttribute('hidden'))&&!zero(col,'width'))continue;
    const min=Number(col.getAttribute('min')),max=Number(col.getAttribute('max'));
    if(!Number.isInteger(min)||!Number.isInteger(max)||min<1||max<min||max>16384)throw Error('열 숨김 범위를 확인할 수 없습니다.');
    excluded.fill(1,min,max+1);
  }
  scope.columns+=excluded.reduce((n,v)=>n+v,0);
  const defaultHidden=yes(byTag(xml,'sheetFormatPr')[0]?.getAttribute('zeroHeight'));
  for(const row of byTag(xml,'row')){
    const hidden=row.getAttribute('hidden');
    if(yes(hidden)||zero(row,'ht')||(defaultHidden&&hidden==null&&!row.hasAttribute('ht'))){scope.rows++;continue}
    let index=0;
    for(const cell of byTag(row,'c')){
      const ref=cell.getAttribute('r')||'';
      if(ref){
        const match=ref.match(/^([A-Z]{1,3})[1-9]\d*$/);
        if(!match)throw Error('셀의 표시 범위를 확인할 수 없습니다.');
        index=Array.from(match[1]).reduce((n,ch)=>n*26+ch.charCodeAt(0)-64,0);
      }else index++;
      if(index>16384)throw Error('열 번호가 올바르지 않습니다.');
      if(excluded[index])continue;
      const type=cell.getAttribute('t'),v=byTag(cell,'v')[0]?.textContent;
      const value=type==='s'?strings[Number(v)]:type==='inlineStr'?byTag(cell,'is')[0]?.textContent:v;
      if(value!=null)out.append(ref+': '+value+'\t');
    }
    out.append('\n');
  }
}

async function officeText(bytes, ext, details) {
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
  const scope={sheets:0,rows:0,columns:0,slides:0};
  const names = ext==='xlsx'?visibleSheets(files,scope):Object.keys(files).sort((a,b)=>a.localeCompare(b,'en',{numeric:true}));
  if (!names.length) throw Error('문서 본문이 없습니다. 파일 형식이나 암호 설정을 확인해 주세요.');
  for (const name of names) {
    const xml = parseXML(files[name]);
    if(ext==='pptx'){
      // PowerPoint stores visibility on the slide itself. Exclude the
      // entire slide before collecting any runs for preview or transfer.
      const show=(xml.documentElement.getAttribute('show')??'true').trim().toLowerCase();
      if(['0','false','off'].includes(show)){scope.slides++;continue}
      if(!['1','true','on'].includes(show))throw Error('슬라이드의 숨김 여부를 확인할 수 없습니다.');
    }
    if (ext==='xlsx') {
      readSheet(xml,strings,out,scope);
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
  if(ext==='xlsx')details.scope='보이는 '+names.length+'개 시트의 표시 셀만 전송 · 숨긴 시트 '+scope.sheets+'개, 행 '+scope.rows+'개, 열 '+scope.columns+'개 제외';
  if(ext==='pptx'){
    if(scope.slides===names.length)throw Error('보이는 슬라이드가 없습니다. 숨긴 슬라이드는 제외합니다.');
    details.scope='슬라이드 '+(names.length-scope.slides)+'개의 본문만 전송 · 숨긴 슬라이드 '+scope.slides+'개 제외';
  }
  return out.text();
}

export async function documentText(file, ext, details={}) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (ext==='pdf' && String.fromCharCode(...bytes.subarray(0,5))==='%PDF-') return pdfText(bytes);
  if (Object.hasOwn(entries,ext) && bytes.length>=22 && bytes[0]===80 && bytes[1]===75 && bytes[2]===3 && bytes[3]===4) {
    try { return await officeText(bytes, ext, details); }
    catch (err) { if (/^[가-힣]/.test(err.message)) throw err; }
  }
  throw Error('지원하는 PDF·DOCX·HWPX·PPTX·XLSX 파일인지 확인해 주세요.');
}
