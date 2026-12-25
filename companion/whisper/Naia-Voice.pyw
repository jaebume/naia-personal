"""Launch Naia and the localhost-only Korean recognition service on demand."""
import os,sys,time,subprocess,http.client,json,ctypes
from pathlib import Path
BASE=Path(__file__).resolve().parent
APPDATA=Path(os.environ["LOCALAPPDATA"])
def ready():
 try:
  c=http.client.HTTPConnection("127.0.0.1",18242,timeout=1)
  c.request('GET','/health')
  r=c.getresponse()
  return r.status==200 and json.loads(r.read(400))=={'service':'naia-local-whisper-ko','port':18242}
 except Exception:return False
 finally:c.close()
def start():
 paths=[APPDATA/'Naia'/'naia-shell.exe']
 exe=next((p for p in paths if p.is_file()),None)
 if not exe:raise RuntimeError("Naia 설치 폴더를 찾을 수 없습니다.")
 if not ready():
  p=subprocess.Popen([sys.executable,'-B',str(BASE/'local_stt.py')],cwd=BASE,creationflags=subprocess.CREATE_NO_WINDOW)
  for _ in range(45):
   if ready():break
   if p.poll() is not None:break
   time.sleep(.2)
  if not ready():raise RuntimeError("Whisper를 시작하지 못했습니다. 127.0.0.1의 18242 포트를 확인해 주세요.")
 subprocess.Popen([str(exe)],cwd=exe.parent)
if __name__=='__main__':
 try:start()
 except Exception as e:ctypes.windll.user32.MessageBoxW(0,str(e),'Naia · 한국어 음성',16)
