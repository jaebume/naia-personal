"""Naia's /v1/audio/transcriptions and /v1/models. Korean, loopback only."""
import sys,os,io,json,subprocess,time,wave,threading,ipaddress,contextlib
from pathlib import Path
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from email import policy
from email.parser import BytesParser
BASE=Path(__file__).resolve().parent
sys.path.insert(0,str(BASE))
from voice import encode,recognize
PORT=18242
MODEL='whisper-small-ko'
ORIGINS={'http://tauri.localhost','https://tauri.localhost','tauri://localhost'}
LOCK=threading.Lock()
import array,re
join_cv=threading.Condition()
pending={}
def collect(pcm,origin,filename):
 # Rejoin consecutive three-second frames if speech continues at the boundary.
 if not origin or not 82000 <= len(pcm) <= 112000:return pcm
 # Requests from different recordings can share the same WebView origin.
 # Old clients without an identifier should get independent transcripts.
 if not re.fullmatch(r'audio-[a-f0-9-]{36}\.wav',filename or ''):return pcm
 origin=(origin,filename)
 owner=object()
 tail=array.array('h',pcm[-8000:])
 speaking=sum(x*x for x in tail)>len(tail)*125**2
 with join_cv:
  prev=pending.pop(origin,None)
  if prev is not None:
   pcm=prev[1]+pcm
   join_cv.notify_all()
  if not speaking or len(pcm)>480000:return pcm
  pending[origin]=(owner,pcm)
  if join_cv.wait_for(lambda:pending.get(origin,(None,))[0] is not owner,timeout=3.7):return None
  pending.pop(origin,None)
  return pcm
class Api(BaseHTTPRequestHandler):
 def setup(self):
  super().setup();self.connection.settimeout(12)
 def log_message(self,*_):pass
 def allow(self):
  if self.headers.get('Host') not in {f'127.0.0.1:{PORT}',f'localhost:{PORT}'}: return False
  origin=self.headers.get('Origin')
  return not origin or origin in ORIGINS
 def send(self,status,obj):
  data=json.dumps(obj,ensure_ascii=False).encode('utf8')
  self.send_response(status)
  if self.headers.get('Origin') in ORIGINS:
   self.send_header('Access-Control-Allow-Origin',self.headers['Origin'])
   self.send_header('Access-Control-Allow-Headers','Content-Type, Authorization')
   self.send_header('Access-Control-Allow-Methods','GET, POST, OPTIONS')
   self.send_header('Access-Control-Allow-Private-Network','true')
   self.send_header('Vary','Origin')
  self.send_header('Content-Type','application/json; charset=utf-8')
  self.send_header('Cache-Control','no-store')
  self.send_header('Content-Length',str(len(data)))
  self.end_headers();self.wfile.write(data)
 def do_OPTIONS(self): self.send(200 if self.allow() else 403,{})
 def do_GET(self):
  if not self.allow():return self.send(403,{})
  if self.path.rstrip('/')=='/v1/models':
   return self.send(200,{'object':'list','data':[{'id':MODEL,'object':'model','owned_by':'local','capabilities':['asr']}]})
  if self.path=='/health':return self.send(200,{'service':'naia-local-whisper-ko','port':PORT})
  self.send(404,{})
 def do_POST(self):
  if not self.allow():return self.send(403,{})
  if self.path!='/v1/audio/transcriptions':return self.send(404,{})
  ct=self.headers.get('Content-Type','')
  if not ct.lower().startswith('multipart/form-data;'):return self.send(415,{})
  held=False
  try:
   n=int(self.headers.get('Content-Length','0'))
   if not 0<n<4000000:return self.send(413,{})
   raw=self.rfile.read(n)
   msg=BytesParser(policy=policy.default).parsebytes(b'Content-Type: '+ct.encode('ascii')+b'\r\n\r\n'+raw)
   files=[x for x in msg.iter_parts() if x.get_param('name',header='content-disposition')=='file']
   if len(files)!=1:return self.send(400,{})
   with wave.open(io.BytesIO(files[0].get_payload(decode=True))) as f:
    if f.getparams()[:3]!=(1,2,16000) or f.getnframes()>16000*110:return self.send(422,{'error':'16 kHz mono PCM16 WAV required'})
    pcm=f.readframes(f.getnframes())
   pcm=collect(pcm,self.headers.get('Origin'),files[0].get_filename())
   if pcm is None:return self.send(200,{'text':''})
   held=LOCK.acquire(timeout=40)
   if not held:return self.send(429,{'error':'busy'})
   try: data=encode(pcm)
   except ValueError:return self.send(200,{'text':''})
   self.send(200,{'text':recognize(data)})
  except (wave.Error,ValueError,EOFError):self.send(400,{})
  except Exception:self.send(500,{'error':'local transcription failed'})
  finally:
   if held:LOCK.release()
class Server(ThreadingHTTPServer):
 def handle_error(self,*args):pass
def running():
 r=subprocess.run(['tasklist.exe','/FI','IMAGENAME eq naia-shell.exe','/FO','CSV','/NH'],capture_output=True,creationflags=subprocess.CREATE_NO_WINDOW)
 return b'naia-shell.exe' in r.stdout.lower()
if __name__=='__main__':
 with Server(('127.0.0.1',PORT),Api) as server:
  t=threading.Thread(target=server.serve_forever,daemon=True);t.start()
  last=time.monotonic()
  while time.monotonic()-last<90:
   time.sleep(15)
   if running():last=time.monotonic()
  server.shutdown()

