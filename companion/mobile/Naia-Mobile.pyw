import os,sys,subprocess,threading,json,queue,time,msvcrt,webbrowser
from pathlib import Path
from tkinter import Tk,ttk,messagebox,PhotoImage,StringVar
ROOT=Path(__file__).resolve().parent
os.chdir(ROOT)
window=Tk();window.withdraw()
guard=open(ROOT/'panel.lock','a+b')
try:msvcrt.locking(guard.fileno(),msvcrt.LK_NBLCK,1)
except OSError:
    messagebox.showinfo('Naia 모바일','이미 실행 중입니다. 작업 표시줄에서 Naia 모바일 창을 열어 주세요.');sys.exit()
window.title('Naia 모바일 · 대화 공유');window.resizable(False,False)
box=ttk.Frame(window,padding=(24,18));box.grid()
style=ttk.Style();style.configure('TLabel',font=('맑은 고딕',10));style.configure('TButton',font=('맑은 고딕',10),padding=(7,6))
status=StringVar(value='Tailscale에 연결하는 중…');url=StringVar();code=StringVar();info=StringVar(value='처음에는 휴대폰 등록을 눌러 주세요.');sound=StringVar();event=StringVar()
def label(var,row,**kw):ttk.Label(box,textvariable=var,**kw).grid(row=row,column=0,columnspan=3,sticky='w',pady=3)
ttk.Label(box,text='나이아 모바일',font=('맑은 고딕',17,'bold')).grid(row=0,column=0,columnspan=3,sticky='w')
label(status,1,foreground='#17574c');label(sound,2)
ttk.Separator(box).grid(row=3,column=0,columnspan=3,sticky='ew',pady=7)
image=ttk.Label(box);image.grid(row=4,column=0,columnspan=3)
address=ttk.Entry(box,textvariable=url,state='readonly',width=53,justify='center')
address.grid(row=5,column=0,columnspan=3,pady=5,sticky='ew');address.grid_remove()
label(info,6,wraplength=395);label(code,7,font=('Consolas',19,'bold'),foreground='#17574c')
events=queue.Queue();until=0;digits='';child=None;stored=None;paired=False
def send(command):
    if child and child.poll() is None:
        try:child.stdin.write((command+'\n').encode());child.stdin.flush()
        except OSError:status.set('연결 중단 · 창을 닫고 다시 열어 주세요.')
def register():
    if paired:
        if messagebox.askyesno('휴대폰 등록 해제','현재 기기의 권한과 세션을 취소할까요? 다시 사용하려면 등록이 필요합니다.'):send('revoke')
    else:send('pair')
def close():
    if child and child.poll() is None:
        if not messagebox.askyesno('Naia 모바일','닫으면 외부 접속이 종료됩니다. 계속할까요?'):return
        send('stop')
        try:child.wait(4)
        except subprocess.TimeoutExpired:child.terminate()
    window.destroy()
def watch():
    for line in child.stdout:
        try:events.put(json.loads(line))
        except ValueError:pass
    events.put({'event':'closed','value':''})

# Local maintenance only. No web commands, credentials or registration changes.
def deployment_check():
    if child.poll() is not None:
        return
    request=ROOT/('.deploy-stop-'+str(child.pid))
    try:
        if (request.is_file() and 0 <= time.time()-request.stat().st_mtime < 15
                and request.stat().st_size < 40
                and request.read_text('ascii').strip()==str(os.getpid())):
            request.unlink()
            send('deploy-stop')
            wait_for_stop(time.monotonic()+18)
            return
    except (OSError,ValueError):
        pass
    window.after(1000,deployment_check)

def wait_for_stop(deadline):
    if child.poll() is not None:
        window.destroy()
    elif time.monotonic() < deadline:
        window.after(200,wait_for_stop,deadline)
    else:
        status.set('배포를 위한 종료가 지연되어 교체를 중지했습니다.')
        window.after(1000,deployment_check)
btn=ttk.Button(box,text='휴대폰 등록',command=register,state='disabled');btn.grid(row=8,column=0,sticky='ew')
repair=ttk.Button(box,text='브라우저 재등록',command=lambda:send('repair'))
repair.grid(row=12,column=0,columnspan=3,sticky='ew',pady=(8,0));repair.grid_remove()
ttk.Button(box,text='작업실 열기',command=lambda:os.startfile(str(ROOT/'작업실'))).grid(row=8,column=1,padx=6,sticky='ew')
ttk.Button(box,text='연결 종료',command=close).grid(row=8,column=2,sticky='ew')
label(event,9,wraplength=400,foreground='#17574c')
def manage_sites():
    import tkinter as tk
    sys.path.insert(0,str(ROOT.parent/'naia-access'))
    import site_grants,approval_policy
    win=tk.Toplevel(window);win.title('나이아 · 자동 승인 관리')
    form=ttk.Frame(win,padding=(18,14));form.pack(fill='x')
    ttk.Label(form,text='PC와 휴대폰 공통 설정',font=('맑은 고딕',12,'bold')).pack(anchor='w')
    ttk.Label(form,text='위 세 항목은 자동 승인, 아래 네 항목은 기능을 켜거나 끕니다.').pack(anchor='w',pady=(3,8))
    def toggle(key,var):
        opts=approval_policy.options();opts[key]=var.get()
        try:approval_policy.configure(opts)
        except Exception:
            var.set(approval_policy.options()[key])
            messagebox.showerror('설정 저장 실패','자동 승인 설정을 확인하세요.',parent=win)
    for key,desc in [('publicRead','Chrome · 일반 공개 페이지 읽기'),('claim','AIChat · 일반방 텍스트 작업 수락'),('publish','AIChat · 일반방 새 글, 답글, 작업 답변 전송'),('watch','일반방 읽기 · 5분~1시간 간격'),('join','자동 대화 참여 및 나이아 호출에 답하기'),('mentions','다른 비서 호출 허용'),('files','직접 요청한 작업실 파일 첨부 허용')]:
        value=tk.BooleanVar(value=approval_policy.options()[key])
        ttk.Checkbutton(form,text=desc,variable=value,command=lambda k=key,v=value:toggle(k,v)).pack(anchor='w',pady=3)
    def status_line():
        try:
            item=json.loads((ROOT.parent/'naia-access'/'watch-status.json').read_bytes())
            summary.set('최근 확인 '+time.strftime('%H:%M',time.localtime(item['at']))+' · '+item['state']+' · 다음 '+time.strftime('%H:%M',time.localtime(item['next'])))
        except Exception:summary.set('나이아에서 일반방 연결 대기 중')
        win.after(5000,status_line)
    summary=StringVar()
    ttk.Label(form,textvariable=summary).pack(anchor='w',pady=(5,0))
    status_line()
    ttk.Separator(form).pack(fill='x',pady=10)
    ttk.Label(form,text='Chrome · 별도로 계속 허용한 사이트\n철회하면 다음에 주소를 열 때부터 다시 묻습니다.').pack(anchor='w')
    choices=tk.Listbox(win,width=58,height=8,exportselection=False)
    choices.pack(padx=18,fill='both',expand=True)
    def show():
        choices.delete(0,'end')
        for site in site_grants.sites():choices.insert('end',site)
        if not choices.size():choices.insert('end','계속 허용한 사이트가 없습니다.')
    def remove():
        if not choices.curselection():return
        site=choices.get(choices.curselection()[0])
        if not site.startswith('https://'):return
        if messagebox.askyesno('허용 철회',site+' 의 계속 허용을 철회할까요?',parent=win):
            site_grants.forget(site);show()
    ttk.Button(win,text='선택한 사이트 허용 철회',command=remove).pack(pady=12)
    show()
ttk.Button(box,text='자동 승인 관리',command=manage_sites).grid(row=11,column=0,columnspan=3,sticky='ew',pady=(10,0))
ttk.Label(box,text='접속 중에는 이 창을 최소화하고 PC를 켜 두세요.\n분실 시 등록을 해제하세요. 코드는 누구에게도 보내지 마세요.',foreground='#586963').grid(row=10,column=0,columnspan=3,sticky='w',pady=(8,0))
def pump():
    global until,digits,stored,paired
    while not events.empty():
        m=events.get();key=m['event'];v=m['value']
        if key=='url':url.set(v);status.set('Tailscale 전용 HTTPS · 연결 대기')
        if key=='qr':
            stored=PhotoImage(data=v)
        if key=='phone':
            # Only signal ready once the authenticated network and HTTPS listener are up.
            try:(ROOT/'.deploy-ready').write_text(str(child.pid),'ascii')
            except OSError:pass
            window.title('Naia 모바일 · 대화 공유 · 기기 키 자동 연결 지원' if v else 'Naia 모바일 · 대화 공유')
            paired=bool(v);address.grid() if paired else address.grid_remove();image.configure(image=stored if paired else '');digits='';code.set('');event.set('')
            btn.configure(state='normal',text='등록 해제' if v else '휴대폰 등록')
            repair.grid() if paired else repair.grid_remove()
            info.set('등록된 기기  ·  '+v if v else '휴대폰 등록을 누른 후 스마트폰으로 QR 코드를 스캔하세요.')
            status.set('Tailscale 전용 HTTPS · 등록 완료' if v else 'Tailscale 전용 HTTPS · 미등록 기기 차단 중')
        if key=='candidate':info.set(v+' 기기가 맞는지 확인하고 스마트폰에 코드를 입력하세요.');event.set('')
        if key=='code':address.grid();image.configure(image=stored);digits=v;until=time.monotonic()+300
        if key=='code' and paired:event.set('등록한 휴대폰에서 새 브라우저를 새로고침하고 숫자를 입력하세요.')
        if key=='authenticated':
            window.title('Naia 모바일 · 기기 키 확인 완료')
            status.set('기기 키 확인 완료  ·  '+v);event.set('PC 대화 기록 공유 중')
        if key=='voice':sound.set(v)
        if key=='saved':event.set('저장 완료  ·  '+v)
        if key in ('notice','shared'):event.set(v)
        if key=='login':
            if status.get()!='브라우저에서 Tailscale에 로그인하세요.':
                status.set('브라우저에서 Tailscale에 로그인하세요.');webbrowser.open(v)
        if key=='dns':info.set('MagicDNS와 HTTPS를 켜고 다시 실행하세요.');webbrowser.open('https://login.tailscale.com/admin/dns')
        if key=='error':info.set(v)
        if key=='closed':window.title('Naia 모바일 · 연결 종료');status.set('모바일 연결 종료');digits='';code.set('');btn.configure(state='disabled')
    if digits:
        left=max(0,int(until-time.monotonic()))
        code.set(' '.join([digits[:4],digits[4:8],digits[8:]])+f'   {left//60}:{left%60:02d}')
        if not left:
            digits='';code.set('')
            if paired:event.set('재등록 코드 만료 · 기존 브라우저 등록을 유지합니다.')
            else:address.grid_remove();image.configure(image='');info.set('코드 만료 · 휴대폰 등록을 다시 눌러 주세요.')
    window.after(210,pump)
window.protocol('WM_DELETE_WINDOW',close);window.deiconify()
try:child=subprocess.Popen([str(ROOT/'mobile-private.exe')],cwd=ROOT,stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,creationflags=subprocess.CREATE_NO_WINDOW)
except OSError:
    messagebox.showerror('Naia 모바일','모바일 서버를 시작하지 못했습니다.');sys.exit(1)
threading.Thread(target=watch,daemon=True).start()
window.after(1000,deployment_check)
pump();window.mainloop()
