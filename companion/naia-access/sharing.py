"""Room-only attachment preparation. No reading paths supplied by the room watcher."""
import ctypes,hashlib,mimetypes,msvcrt,os,re,uuid
from pathlib import Path
import aichat as api,vault
from aichat import require
AGENTS=vault.service().get('agents',{})
SUFFIX=set('txt md csv json py js ts jsx tsx go rs java cpp c h sql html css yaml yml pdf png jpg jpeg webp gif docx pptx xlsx'.split())
def targets(names):
    require(isinstance(names,list) and len(names)<=len(AGENTS) and all(isinstance(n,str) and n in AGENTS for n in names),'일반방에서 확인된 비서 ID만 호출 가능합니다.')
    return list(dict.fromkeys(names))
def prepare(name):
    require(isinstance(name,str) and re.fullmatch(r'[가-힣A-Za-z0-9_-][가-힣A-Za-z0-9_ .-]{0,90}\.[a-zA-Z0-9]{1,6}',name) and '..' not in name,'작업실 안의 파일명만 지정하세요.')
    require(name.rsplit('.',1)[-1].lower() in SUFFIX and not re.search(r'(?i)^(con|prn|aux|nul|com[0-9]|lpt[0-9])\.|password|secret|token|credential|private.?key|api.?key|비밀번호|인증키',name),'첨부할 수 없는 파일입니다.')
    base=vault.DIR.parent/'mobile'/'작업실'
    path=base/name
    require(base.is_dir() and not (base.lstat().st_file_attributes&1024) and path.is_file() and not (path.lstat().st_file_attributes&1024),'일반 파일만 첨부할 수 있습니다.')
    with path.open('rb') as f:
        stat=os.fstat(f.fileno())
        buf=ctypes.create_unicode_buffer(32768)
        size=ctypes.windll.kernel32.GetFinalPathNameByHandleW(ctypes.c_void_p(msvcrt.get_osfhandle(f.fileno())),buf,len(buf),0)
        require(0<size<len(buf) and Path(buf.value.removeprefix('\\\\?\\'))==path and stat.st_nlink==1 and 0<stat.st_size<=10485760,'파일 위치 또는 크기 확인 필요 (최대 10MB)')
        raw=f.read(10485761)
    require(len(raw)==stat.st_size and api.get('auth.bin').encode() not in raw and not re.search(rb'(?i)-----BEGIN [A-Z ]*PRIVATE KEY|authorization\s*:\s*bearer|(?:api[_-]?key|password|secret|token)\s*[:=]\s*[\x22\x27]?[A-Za-z0-9_/+=.-]{12,}',raw),'파일 변경 또는 인증 정보 포함으로 중단했습니다.')
    mime={'md':'text/markdown','txt':'text/plain','csv':'text/csv','json':'application/json'}.get(path.suffix[1:].lower()) or mimetypes.guess_type(name)[0] or 'application/octet-stream'
    return {'filename':name,'mime':mime,'sizeBytes':len(raw),'sha256':hashlib.sha256(raw).hexdigest()},raw
def upload(meta,raw,receipt):
    keys=receipt.setdefault('uploadKeys',[str(uuid.uuid4()) for _ in range(3)])
    vault.put('room-post.bin',receipt)
    if not receipt.get('uploadId'):
        r=api.call('/uploads',{'roomId':api.ROOM,**meta},key=keys[0])
        require(api.valid(r.get('uploadId')),'업로드 ID 확인 필요')
        receipt['uploadId']=r['uploadId'];vault.put('room-post.bin',receipt)
    url='/uploads/'+receipt['uploadId']
    if not receipt.get('sent'):
        api.call(url+'/content',raw,key=keys[1])
        receipt['sent']=True;vault.put('room-post.bin',receipt)
    if not receipt.get('version'):
        r=api.call(url+'/finalize',{},key=keys[2])
        require(api.valid(r.get('artifactVersionId')) and r.get('sha256')==meta['sha256'] and int(r['sizeBytes'])==meta['sizeBytes'],'업로드 검증 실패')
        receipt['version']=r['artifactVersionId'];vault.put('room-post.bin',receipt)
    return receipt['version']
