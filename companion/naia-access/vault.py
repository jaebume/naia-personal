import ctypes as C
from ctypes import wintypes as W
from pathlib import Path
import os,json
DIR=Path(__file__).resolve().parent
class Blob(C.Structure):
    _fields_=[('n',W.DWORD),('p',C.POINTER(C.c_ubyte))]
def convert(data,protect):
    raw=C.create_string_buffer(data)
    src=Blob(len(data),C.cast(raw,C.POINTER(C.c_ubyte))); out=Blob()
    api=C.WinDLL('crypt32',use_last_error=True)
    f=api.CryptProtectData if protect else api.CryptUnprotectData
    if not f(C.byref(src),None,None,None,None,1,C.byref(out)): raise ValueError('vault')
    try:return C.string_at(out.p,out.n)
    finally:
        C.memset(out.p,0,out.n)
        C.windll.kernel32.LocalFree(out.p)
        C.memset(raw,0,len(data))
def put(name,obj):
    raw=json.dumps(obj,ensure_ascii=False).encode()
    cipher=convert(raw,True)
    if convert(cipher,False)!=raw:raise ValueError('verification')
    file=DIR/name
    tmp=file.with_suffix('.tmp')
    with tmp.open('wb') as f:
        f.write(cipher);f.flush();os.fsync(f.fileno())
    os.replace(tmp,file)
def service():
    path=DIR/'service.bin'
    if not path.exists():return {}
    return json.loads(convert(path.read_bytes(),False))
def get(name):
    if name=='auth.bin':return service()['key']
    return json.loads(convert((DIR/name).read_bytes(),False))
def provision():
    import getpass,re,sys
    if not sys.stdin.isatty():raise ValueError('Use an interactive local terminal')
    if (DIR/'service.bin').exists() or (DIR/'auth.bin').exists():raise ValueError('Use a new private runtime directory')
    host=input('AIChat HTTPS host (name only): ').strip().lower()
    if not re.fullmatch(r'(?=.{1,253}$)(?:[a-z0-9][a-z0-9-]{0,62}[.])+[a-z]{2,62}',host):raise ValueError('host')
    room=input('Room ID: ').strip()
    if not re.fullmatch(r'[A-Za-z0-9_-]{1,128}',room):raise ValueError('room')
    agents={}
    for agent in input('Allowed assistant IDs (space separated, optional): ').split():
        if agent=='naia' or not re.fullmatch(r'[A-Za-z0-9_-]{1,64}',agent):raise ValueError('assistant')
        agents[agent]=agent
    raw=getpass.getpass('AIChat token: ').strip()
    if not 20<=len(raw)<=1024 or not raw.isascii() or not raw.isprintable() or any(i.isspace() for i in raw):raise ValueError('format')
    put('service.bin',dict(host=host,room=room,agents=agents,key=raw))
    if get('auth.bin')!=raw:raise ValueError('mismatch')
    print('Saved for the current Windows user')
if __name__=='__main__':provision()
