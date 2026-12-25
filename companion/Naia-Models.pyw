"""Select the main model for this Naia workspace. No access to stored credentials."""
import json,os,sys,subprocess,threading,queue,tempfile,datetime,re
from pathlib import Path
from tkinter import Tk, StringVar, ttk, messagebox
HOME=Path.home()
BASE=Path(__file__).resolve().parent
ADK=HOME/'naia-adk'
CFG=ADK/'naia-settings'/'config.json'
CLI=HOME/'AppData/Local/Programs/OpenAI/Codex/bin/codex.exe'
CLAUDE=('claude-code-cli','claude-sonnet-5')
def load():
    if Path((HOME/'.naia/adk-path').read_text(encoding='utf-8-sig').strip()).resolve()!=ADK.resolve():
        raise ValueError('나이아 작업 공간이 변경되었습니다. 설정은 그대로 두었습니다.')
    raw=CFG.read_bytes()
    c=json.loads(raw)
    if not isinstance(c.get('llmRoles'),dict) or not c.get('model'):
        raise ValueError('지원하지 않는 설정 형식입니다.')
    return raw,c
def catalog():
    flags=subprocess.CREATE_NO_WINDOW
    r=subprocess.run([CLI,'login','status'],cwd=BASE,capture_output=True,timeout=12,creationflags=flags)
    if r.returncode or b'chatgpt' not in (r.stdout+r.stderr).lower():
        raise RuntimeError('Codex에서 ChatGPT 로그인을 확인하세요.')
    p=subprocess.Popen([CLI,'app-server'],cwd=BASE,stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,creationflags=flags)
    timer=threading.Timer(24,lambda:p.kill() if p.poll() is None else None)
    timer.start()
    def rpc(method,params,i):
        req={'method':method,'params':params}
        if i: req['id']=i
        p.stdin.write((json.dumps(req)+'\n').encode());p.stdin.flush()
        if i:
            for b in p.stdout:
                msg=json.loads(b)
                if msg.get('id')==i:
                    if 'error' in msg: break
                    return msg['result']
            raise RuntimeError('Codex 모델 목록을 받지 못했습니다.')
    try:
        rpc('initialize',{'clientInfo':{'name':'naia-model-selector','version':'1.0'}},1)
        rpc('initialized',{},None)
        data=rpc('model/list',{'limit':100},2)['data']
        return [('codex',x['model']) for x in data if not x.get('hidden') and re.fullmatch(r'gpt-[a-zA-Z0-9._-]+',x.get('model',''))]
    finally:
        timer.cancel()
        p.stdin.close()
        try:p.wait(3)
        except subprocess.TimeoutExpired:p.kill();p.wait()
        p.stdout.close()
def save(choice,choices):
    if choice not in choices: raise ValueError('목록에서 모델을 고르세요.')
    raw,c=load()
    provider,model=choice
    c.update(provider=provider,model=model,NAIA_MAIN_PROVIDER=provider,NAIA_MAIN_MODEL=model)
    c['llmRoles']['main']={'provider':provider,'model':model}
    bak=BASE/'backups';bak.mkdir(exist_ok=True)
    (bak/('config-'+datetime.datetime.now().strftime('%Y%m%d-%H%M%S-%f')+'.json')).write_bytes(raw)
    f=tempfile.NamedTemporaryFile(dir=CFG.parent,delete=False)
    try:
        with f:
            f.write((json.dumps(c,ensure_ascii=False,indent=2)+'\n').encode())
            f.flush();os.fsync(f.fileno())
        if CFG.read_bytes()!=raw: raise RuntimeError('설정이 바뀌었습니다. 다시 시도하세요.')
        os.replace(f.name,CFG)
        if load()[1]!=c: raise RuntimeError('저장 후 검증 실패')
    finally:
        Path(f.name).unlink(missing_ok=True)
def ui():
    root=Tk();root.title('Naia · 두뇌 선택');root.resizable(False,False)
    box=ttk.Frame(root,padding=22);box.grid()
    ttk.Label(box,text='나이아 대화 모델',font=('맑은 고딕',15,'bold')).grid(row=0,column=0,columnspan=2,sticky='w')
    current=StringVar();status=StringVar();drop=ttk.Combobox(box,width=42,state='readonly',font=('맑은 고딕',11))
    ttk.Label(box,textvariable=current).grid(row=1,column=0,columnspan=2,sticky='w',pady=(8,12))
    drop.grid(row=2,column=0,columnspan=2,sticky='ew')
    ttk.Label(box,textvariable=status,wraplength=390).grid(row=3,column=0,columnspan=2,sticky='w',pady=(8,4))
    ttk.Label(box,text='나이아를 종료한 뒤 저장하고 다시 열어 주세요.\n음성·메모리 설정과 구독 로그인은 유지됩니다.',foreground='#465469').grid(row=4,column=0,columnspan=2,sticky='w',pady=(8,16))
    choices=[];q=queue.Queue()
    def populate():
        try: q.put((catalog(),''))
        except Exception: q.put(([],'Codex 연결 실패 · ChatGPT 로그인과 네트워크를 확인하세요.'))
    def finish():
        if q.empty():root.after(100,finish);return
        rows,msg=q.get()
        choices[:]=rows+[CLAUDE]
        drop['values']=['Codex  ·  '+m if p=='codex' else 'Claude Code  ·  Claude Sonnet 5' for p,m in choices]
        try:
            c=load()[1];active=(c['provider'],c['model'])
            current.set('저장된 모델   '+c['model'])
            if active in choices:drop.current(choices.index(active))
            else:drop.set('')
            submit['state']='normal'
            status.set(msg or f'ChatGPT 구독에서 확인한 Codex 모델 {len(rows)}개')
        except Exception as e:status.set(str(e)[:110])
        refresh['state']='normal'
    def refresh_list():
        refresh['state']=submit['state']='disabled';status.set('구독 모델을 확인하는 중…')
        threading.Thread(target=populate,daemon=True).start();root.after(100,finish)
    def apply():
        if drop.current()<0:return
        try:
            running=subprocess.check_output([str(Path(os.environ['SystemRoot'])/'System32/tasklist.exe'),'/FI','IMAGENAME eq naia-shell.exe','/NH'],creationflags=subprocess.CREATE_NO_WINDOW,timeout=8)
            if b'naia-shell.exe' in running.lower():
                messagebox.showinfo('Naia','먼저 나이아 창을 닫은 뒤 다시 저장해 주세요.');return
            choice=choices[drop.current()];save(choice,choices)
            current.set('저장된 모델   '+choice[1])
            messagebox.showinfo('저장 완료','나이아를 다시 열면 '+choice[1]+' 모델이 적용됩니다.');root.destroy()
        except Exception as e:messagebox.showerror('저장 실패',str(e)[:180])
    refresh=ttk.Button(box,text='목록 새로고침',command=refresh_list);refresh.grid(row=5,column=0,sticky='w')
    submit=ttk.Button(box,text='모델 저장',command=apply);submit.grid(row=5,column=1,sticky='e')
    refresh_list();root.mainloop()
if __name__=='__main__':ui()
