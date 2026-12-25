"""PC and phone confirmation. Only Chrome reads can be remembered."""
import ctypes,json,msvcrt,os,queue,re,subprocess,sys,threading,time
from pathlib import Path

origin=threading.local()
def ask(title,detail):
    if not 0<len(detail)<4200:return False
    message={'Title':title,'Detail':detail,'Source':getattr(origin,'source','PC'),'Until':int(time.time()*1000)+58000}
    try:
        result=subprocess.run([sys.executable,'-I','-B','-X','utf8',str(Path(__file__).resolve())],
            input=json.dumps(message,ensure_ascii=False).encode(),stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,
            creationflags=subprocess.CREATE_NO_WINDOW,timeout=61)
        return result.returncode==0 and result.stdout.strip()==b'allow'
    except Exception:return False

def main():
    import tkinter as tk
    from tkinter import ttk
    item=json.loads(sys.stdin.buffer.read(30000))
    sys.path.insert(0,str(Path(__file__).resolve().parent))
    import site_grants,approval_policy
    site=site_grants.origin(item)
    try:kind=approval_policy.decide(item)
    except Exception:kind='review'
    if kind in ('remembered','publicRead','claim','publish'):
        try:
            with (site_grants.vault.DIR/'checks.log').open('a',encoding='utf8') as f:
                f.write(time.strftime('%Y-%m-%d %H:%M:%S')+' auto '+kind+'\n')
        except OSError:pass
        print('allow',flush=True)
        return
    if kind=='review':site=None
    if item['Title']=='AIChat 작업 수락':
        item['Detail']=item['Detail'].replace('답변을 전송하기 전 다시 확인합니다.','답변은 일반방 전송 설정에 따라 처리합니다.')
    if site:
        item['Site']=site
        item['Detail']=site+' · 계속 허용 시 이 사이트의 공개 페이지 읽기에만 적용됩니다.\n\n'+item['Detail']
    end=time.monotonic()+min(58,item['Until']/1000-time.time())
    events=queue.Queue()
    def phone():
        try:
            addr=json.loads(Path(__file__).with_name('confirmation-endpoint.json').read_bytes())
            prefix='\\\\.\\pipe\\NaiaConfirm-'
            path=addr['pipe']
            if not path.startswith(prefix) or not re.fullmatch('[a-zA-Z0-9_-]{43}',path[len(prefix):]):return
            with open(path,'r+b',buffering=0) as f:
                pid=ctypes.c_ulong()
                if not ctypes.windll.kernel32.GetNamedPipeServerProcessId(ctypes.c_void_p(msvcrt.get_osfhandle(f.fileno())),ctypes.byref(pid)) or pid.value!=addr['pid']:return
                f.write(json.dumps(item,ensure_ascii=False,separators=(',',':')).encode()+b'\n')
                vote=f.readline(16)
                if vote not in (b'allow\n',b'deny\n') and not (site and vote==b'always\n'):return
                events.put((vote.strip().decode('ascii'),f))
                finished.wait(60)
        except Exception:pass
    finished=threading.Event()
    win=tk.Tk();win.title('Naia · '+item['Title']);win.attributes('-topmost',True)
    box=ttk.Frame(win,padding=20);box.pack(fill='both',expand=True)
    ttk.Label(box,text=item['Title']+'   ·   '+item['Source']+' 요청',font=('맑은 고딕',13,'bold')).pack(anchor='w')
    detail=tk.Text(box,width=55,height=min(15,6+len(item['Detail'])//38),wrap='char',font=('맑은 고딕',10),padx=10,pady=8)
    detail.insert('1.0',item['Detail']);detail.configure(state='disabled')
    detail.pack(pady=12,fill='both',expand=True)
    label=ttk.Label(box);label.pack(anchor='w',pady=(0,10))
    decision='deny'
    def choose(value,channel=None):
        nonlocal decision
        if time.monotonic()<end:
            if value=='always':
                try:
                    if site:
                        site_grants.remember(site)
                        decision='allow'
                except Exception:decision='deny'
            elif value=='allow':decision='allow'
            if channel:
                try:channel.write(b'ok\n' if value=='deny' or decision=='allow' else b'error\n')
                except OSError:decision='deny'
        finished.set();win.destroy()
    def tick():
        left=end-time.monotonic()
        if left<=0:return choose('deny')
        try:return choose(*events.get_nowait())
        except queue.Empty:pass
        label.configure(text=f'PC 또는 등록한 휴대폰에서 확인  ·  {int(left)+1}초 후 자동 거절')
        win.after(100,tick)
    def local(value):events.put((value,None))
    win.protocol('WM_DELETE_WINDOW',lambda:local('deny'))
    win.bind('<Escape>',lambda _:local('deny'))
    ttk.Button(box,text='거절',command=lambda:local('deny')).pack(side='left')
    if site:ttk.Button(box,text='이 사이트 계속 허용',command=lambda:local('always')).pack(side='right',padx=6)
    ttk.Button(box,text='이번 한 번 승인',command=lambda:local('allow')).pack(side='right')
    threading.Thread(target=phone,daemon=True).start()
    tick();win.mainloop()
    print(decision,flush=True)
if __name__=='__main__':main()
