"""Private desktop IPC. No unauthenticated fallback. No pickle messages."""
import json,os,subprocess,threading,time,re,socket,ipaddress,secrets,sys,ctypes
from pathlib import Path
from multiprocessing.connection import Listener
from urllib.parse import urlsplit,urlunsplit
from vault import DIR,put
import native
import confirm_ui
from queue import Queue,Empty
chrome=None
gate=threading.Lock()
chrome_gate=threading.Lock()
slots=threading.BoundedSemaphore(4)
def audit(tool,result):
    if tool not in {t['name'] for t in native.specs}:return
    try:
        with (DIR/'checks.log').open('a',encoding='utf8') as f:
            f.write(time.strftime('%Y-%m-%d %H:%M:%S')+' '+tool+' '+result+'\n')
    except Exception:pass
def fail(s):return {'isError':True,'content':[{'type':'text','text':s}]}
def checked(url):
    if not isinstance(url,str) or not 10<=len(url)<=1200 or re.search(r'[\x00-\x20\x7f\\\u202a-\u202e\u2066-\u2069]',url):raise ValueError()
    u=urlsplit(url)
    if u.scheme!='https' or u.username is not None or u.password is not None or u.port not in (None,443) or not u.hostname or u.fragment:raise ValueError()
    host=u.hostname.encode('idna').decode('ascii').lower()
    if not re.fullmatch(r'(?=.{1,253}$)(?:[a-z0-9][a-z0-9-]{0,62}\.)+[a-z]{2,62}',host) or host.endswith(('.internal','.local','.lan','.ts.net','.localhost','.home.arpa')):raise ValueError()
    if re.search(r'(?i)(?:api_?key|password|token|secret|authorization|session|signature|access_key)=',u.query):raise ValueError()
    return host,urlunsplit(('https',host,u.path or '/',u.query,''))
def reqdata(name,a,mod):
    if name=='chrome_close':return {'op':'close'}
    if name=='chrome_read':
        offset=a.get('offset',0)
        if type(offset)!=int or not 0<=offset<=60000:raise ValueError()
        return {'op':'read','offset':offset}
    if name!='chrome_open':raise ValueError()
    host,url=checked(a.get('url'))
    if mod.get('auth.bin') in url:raise ValueError()
    audit(name,'confirmation')
    if not confirm_ui.ask('Chrome 페이지 열기','나이아 전용 Chrome에서 이 공개 페이지를 열까요?\n\n'+url+'\n\n제목, 본문 일부와 링크가 모델에 전달됩니다. 본인이 요청한 주소만 허용하세요.'):
        raise PermissionError()
    ips=[ipaddress.ip_address(info[4][0]) for info in socket.getaddrinfo(host,443,socket.AF_INET,socket.SOCK_STREAM)]
    if not ips or any(not ip.is_global or ip.is_multicast or ip.is_reserved for ip in ips):raise ValueError()
    return dict(op='open',url=url,host=host,ip=str(ips[0]))
def exchange(proc,payload,seconds):
    # Bound both writes and reads. A late response belongs only to this
    # helper and must never be used to answer a later request.
    result=Queue(maxsize=1)
    def run():
        try:
            proc.stdin.write((json.dumps(payload)+'\n').encode())
            proc.stdin.flush()
            line=proc.stdout.readline(150000)
            if not line.endswith(b'\n'):raise ValueError()
            result.put(json.loads(line))
        except Exception:result.put(None)
    threading.Thread(target=run,daemon=True).start()
    try:reply=result.get(timeout=seconds)
    except Empty:reply=None
    if isinstance(reply,dict):return reply
    try:
        if proc.poll() is None:proc.kill()
        proc.wait(timeout=2)
    except (OSError,subprocess.TimeoutExpired):pass
    raise TimeoutError()

def chromium(name,args,mod):
    global chrome
    started=time.monotonic()
    try:q=reqdata(name,args,mod)
    except PermissionError:return fail('PC 또는 휴대폰에서 취소했거나 확인 시간이 만료됐습니다. 재시도하지 마세요.')
    except Exception:return fail('공개 HTTPS 주소만 지원합니다. 인증 정보와 사설 주소는 사용할 수 없습니다.')
    if chrome is None or chrome.poll()!=None:
        if q['op']!='open':return fail('열린 전용 Chrome이 없습니다.')
        home=Path.home()
        node=Path(os.environ['ProgramFiles'])/'nodejs/node.exe'
        if not node.is_file():node=home/'.naia-runtime/node-v22.24.0-win-x64/node.exe'
        apps=[home/'AppData/Local/Naia',home/'AppData/Local/Packages/OpenAI.Codex_2p2nqsd0c76g0/LocalCache/Local/Naia']
        pw=next(p/'agent/node_modules/playwright' for p in apps if (p/'agent/node_modules/playwright/index.js').is_file())
        env={k:v for k,v in os.environ.items() if k.upper() in {'SYSTEMROOT','WINDIR','USERPROFILE','TEMP','TMP','HOMEDRIVE','HOMEPATH','APPDATA','LOCALAPPDATA','PROGRAMFILES','PROGRAMFILES(X86)','PROGRAMDATA','COMSPEC','USERNAME','USERDOMAIN','PROCESSOR_ARCHITECTURE'}}
        env.update(NAIA_PLAYWRIGHT=str(pw),PATH=os.path.join(os.environ['SystemRoot'],'System32'))
        chrome=subprocess.Popen([str(node),str(DIR/'chrome.cjs')],cwd=DIR,stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,creationflags=subprocess.CREATE_NO_WINDOW,env=env)
    try:out=exchange(chrome,q,max(0.1,min(45,89-(time.monotonic()-started))))
    except TimeoutError:
        chrome=None
        return fail('Chrome 응답이 지연돼 전용 연결을 닫았습니다. 다시 열어 주세요.')
    if 'error' in out:return fail(out['error'])
    data=json.dumps(out['value'],ensure_ascii=False)
    if mod.get('auth.bin') in data:return fail('비공개 자료 차단')
    return {'content':[{'type':'text','text':data}]}
def dispatch(name,a,mod):
    t=next((t for t in native.specs if t['name']==name),None)
    if not t or not isinstance(a,dict) or set(a)-t['inputSchema']['properties'].keys() or not set(t['inputSchema']['required'])<=a.keys():return fail('입력 항목 오류')
    if name.startswith('chrome_'):return chromium(name,a,mod)
    return mod.handle('tools/call',{'name':name.removeprefix('aichat_'),'arguments':a})
def handle_client(mod,c):
    try:
        with c:
            if not c.poll(6):return
            item=json.loads(c.recv_bytes(40000))
            name=item.get('name')
            if not isinstance(name,str):return
            confirm_ui.origin.source='모바일' if item.get('mobile') is True else 'PC'
            lock=chrome_gate if name.startswith('chrome_') else gate
            if not lock.acquire(blocking=False):
                result=fail('같은 종류의 도구가 이미 실행 중입니다. 진행 중인 작업을 확인하세요.')
            else:
                try:result=dispatch(name,item.get('args'),mod)
                except Exception:result=fail('도구 실행 오류. 나이아 전용 연결을 확인하세요.')
                finally:lock.release()
            audit(name,'error' if result.get('isError') else 'ok')
            c.send_bytes(json.dumps(result,ensure_ascii=False).encode())
    except Exception:pass
    finally:slots.release()

def serve(mod,listener):
    while True:
        slots.acquire()
        try:
            c=listener.accept()
            threading.Thread(target=handle_client,args=(mod,c),daemon=True).start()
        except Exception:
            slots.release()
            time.sleep(.15)
def start(mod):
    addr=r'\\.\pipe\NaiaDesktop-'+secrets.token_hex(20)
    key=secrets.token_bytes(32)
    listener=Listener(addr,family='AF_PIPE',authkey=key)
    put('runtime.bin',dict(pipe=addr,key=key.hex()))
    threading.Thread(target=serve,args=(mod,listener),daemon=True).start()
