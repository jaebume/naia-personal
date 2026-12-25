"""On-demand Pulip + Naia launcher, no autostart or scheduled tasks."""
import sys,os,time,threading,subprocess,http.client,json,winsound,queue
from pathlib import Path
from tkinter import Tk,ttk,StringVar,messagebox
ROOT=Path(__file__).resolve().parent
sys.path.insert(0,str(ROOT))
import pulip_server as api
HOME=Path.home()
LOCAL=HOME/'AppData/Local'
APP=LOCAL/'Naia/naia-shell.exe'
STT=ROOT.parent/'whisper/local_stt.py'
def health(port,name):
    c=http.client.HTTPConnection('127.0.0.1',port,timeout=1)
    try:
        c.request('GET','/health')
        r=c.getresponse()
        if r.status!=200:return False
        data=json.loads(r.read(800))
        return data.get('service')==name and data.get('port')==port
    except (OSError,ValueError,http.client.HTTPException):return False
    finally:c.close()
def set_voice(name):
    if name not in ('pulip','seori','baram'):raise ValueError()
    p=ROOT/('voice-'+str(os.getpid())+'.tmp');p.write_text(name,'ascii');os.replace(p,ROOT/'voice.txt')
def ui():
    panel=Tk();panel.title('Naia · 풀잎TTS');panel.resizable(False,False)
    box=ttk.Frame(panel,padding=22);box.grid()
    ttk.Label(box,text='한국어 목소리',font=('맑은 고딕',15,'bold')).grid(row=0,column=0,columnspan=3,sticky='w')
    current=StringVar(value=api.current_voice());msg=StringVar(value='목소리를 선택하면 다음 문장부터 적용됩니다.')
    def pick(key):
        set_voice(key);current.set(key)
        if (ROOT/(key+'.wav')).is_file():winsound.PlaySound(str(ROOT/(key+'.wav')),winsound.SND_FILENAME|winsound.SND_ASYNC|winsound.SND_NODEFAULT)
    for i,(key,caption) in enumerate([('pulip','풀잎'),('seori','서리'),('baram','바람')]):
        ttk.Radiobutton(box,text=caption,value=key,variable=current,command=lambda k=key:pick(k)).grid(row=1,column=i,padx=(0,32),pady=18,sticky='w')
    ttk.Label(box,textvariable=msg,wraplength=390).grid(row=2,column=0,columnspan=3,sticky='w')
    ttk.Label(box,text='이 PC에서만 합성합니다. 음성 사용 중에는 이 창을 최소화하세요.',foreground='#4c576a',wraplength=375).grid(row=3,column=0,columnspan=3,sticky='w',pady=(7,15))
    state={'server':None,'starting':False,'last':time.monotonic()}
    q=queue.Queue()
    def run():
        try:
            if not APP.is_file():raise RuntimeError('Naia 앱을 찾을 수 없습니다.')
            if not health(api.PORT,'naia-pulip-ko'):
                api.render=api.load_engine()
                server=api.Server(('127.0.0.1',api.PORT),api.Handler)
                state['server']=server
                threading.Thread(target=server.serve_forever,daemon=True).start()
            if not health(api.PORT,'naia-pulip-ko'):raise RuntimeError('풀잎TTS의 로컬 포트를 확인하세요.')
            stt=health(18242,'naia-local-whisper-ko')
            if not stt and STT.is_file():
                proc=subprocess.Popen([sys.executable,'-I','-B',str(STT)],cwd=STT.parent,creationflags=subprocess.CREATE_NO_WINDOW)
                for _ in range(30):
                    if health(18242,'naia-local-whisper-ko'):stt=True;break
                    if proc.poll() is not None:break
                    time.sleep(.2)
            if not api.active():
                env=os.environ.copy()
                access=ROOT.parent/'naia-access'
                scoped=access/'codex-only'
                if (access/'service.bin').is_file():
                    python=LOCAL/'Programs/Python/Python314/python.exe'
                    adapter=access/'aichat.py'
                    if any(c.isspace() for c in str(python)+str(adapter)):
                        raise RuntimeError('MCP 실행 경로에 공백이 있습니다. 공백이 없는 설치 경로를 사용하세요.')
                    env.update(NAIA_MCP_CMD=f'{python} -I -B -X utf8 {adapter} --desktop',NAIA_MCP_NAME='aichat',
                               EGO_HOST_BROWSER=str(Path(os.environ['ProgramFiles'])/'Google/Chrome/Application/chrome.exe'))
                if (access/'service.bin').is_file() and (scoped/'codex.cmd').is_file():
                    env['PATH']=str(scoped)+os.pathsep+env.get('PATH','')
                subprocess.Popen([str(APP)],cwd=APP.parent,env=env)
            state['last']=time.monotonic()
            q.put((True,'풀잎TTS 연결됨  ·  '+('Whisper 연결됨' if stt else '음성 인식 서비스 확인 필요')))
        except Exception as e:q.put((False,str(e)[:160]))
    def check():
        if q.empty():panel.after(120,check);return
        ok,text=q.get();msg.set(text);state['starting']=False
        button['state']='normal'
        if ok and '--start' in sys.argv and state['server']:panel.iconify()
        if not ok:messagebox.showerror('나이아 음성 연결',text)
    def start():
        if state['starting']:return
        state['starting']=True;button['state']='disabled';msg.set('로컬 음성 엔진을 준비하고 있습니다…')
        threading.Thread(target=run,daemon=True).start();panel.after(120,check)
    def close():
        if state['starting']:return
        if state['server'] and api.active() and not messagebox.askyesno('풀잎TTS','이 창을 닫으면 나이아의 말하기가 중단됩니다. 닫을까요?'):return
        panel.destroy()
    def monitor():
        if state['server']:
            if api.active():state['last']=time.monotonic()
            if time.monotonic()-state['last']>=90:panel.destroy();return
        panel.after(12000,monitor)
    button=ttk.Button(box,text='음성 연결 및 나이아 열기',command=start);button.grid(row=4,column=0,columnspan=2,sticky='w')
    ttk.Button(box,text='최소화',command=panel.iconify).grid(row=4,column=2,sticky='e')
    ttk.Button(box,text='발음 사전 열기',command=lambda:os.startfile(str(ROOT/'발음사전.txt'))).grid(row=5,column=0,sticky='w',pady=(10,0))
    ttk.Label(box,text='저장하면 다음 문장부터 적용',foreground='#4c576a').grid(row=5,column=1,columnspan=2,sticky='e',pady=(10,0))
    panel.protocol('WM_DELETE_WINDOW',close)
    if '--start' in sys.argv or '--open' in sys.argv:panel.after(150,start)
    panel.after(12000,monitor);panel.mainloop()
if __name__=='__main__':ui()

