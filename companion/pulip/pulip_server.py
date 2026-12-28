"""PulipTTS for Naia (local vLLM speech route only). Never retain speech input."""
import io,os,sys,json,hashlib,time,re,threading,subprocess,wave
from pathlib import Path
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
ROOT=Path(__file__).resolve().parent
ENGINE=ROOT/'engine'
PORT=18243
origins={'http://tauri.localhost','https://tauri.localhost','tauri://localhost'}
def load_engine():
    for line in (ROOT/'engine.sha256').read_text('utf8').splitlines():
        digest,name=line.split('  ',1)
        if hashlib.sha256((ENGINE/name).read_bytes()).hexdigest()!=digest: raise RuntimeError('PulipTTS integrity check failed')
    # The Windows desktop launcher may start in the base interpreter with -I.
    # Use the existing Pulip environment without loading user sites or .pth hooks.
    packages=ROOT/'env'/'Lib'/'site-packages'
    if sys.platform=='win32' and packages.is_dir() and str(packages) not in sys.path:
        sys.path.insert(0,str(packages))
    sys.path.insert(0,str(ENGINE))
    import infer_python as t,numpy as np,onnxruntime as ort,lameenc
    opts=ort.SessionOptions()
    opts.intra_op_num_threads=3
    opts.inter_op_num_threads=1
    opts.enable_mem_pattern=False
    opts.log_severity_level=3
    sess=ort.InferenceSession(str(ENGINE/'model.int8.onnx'),sess_options=opts,providers=['CPUExecutionProvider'])
    from pronunciation import prepare
    def render(text,voice,fmt):
        text=prepare(text)
        if len(text)>4500:raise ValueError()
        if voice=='default':voice=current_voice()
        if voice not in t.VOICES:raise ValueError()
        parts=[]
        for sent in t.split_sentences(text):
            while len(sent)>115:
                k=sent.rfind(' ',35,115)
                if k<0:k=110
                parts.append(sent[:k]);sent=sent[k:].strip()
            if sent:parts.append(sent)
        if not parts or len(parts)>45:raise ValueError()
        frames=[]
        def add(sentence):
            ids,spoken=t.phonemize(sentence)
            if len(ids)<3:return
            if len(ids)>380:
                k=sentence.rfind(' ',len(sentence)//3,2*len(sentence)//3)
                if k<0:k=len(sentence)//2
                if k<1:raise ValueError()
                add(sentence[:k]);add(sentence[k:].strip());return
            a=t.synthesize(sess,sentence,t.VOICES[voice])
            if len(a) and np.isfinite(a).all():
                if frames:frames.append(np.zeros(4320,dtype=np.float32))
                frames.append(a)
        for part in parts:
            add(part)
            if sum(map(len,frames))>24000*160:raise ValueError()
        if not frames:raise ValueError()
        pcm=(np.clip(np.concatenate(frames),-1,1)*32767).astype('<i2').tobytes()
        if fmt=='wav':
            out=io.BytesIO()
            with wave.open(out,'wb') as f:
                f.setparams((1,2,24000,0,'NONE','NONE'));f.writeframes(pcm)
            return out.getvalue()
        enc=lameenc.Encoder();enc.set_bit_rate(96);enc.set_in_sample_rate(24000);enc.set_channels(1);enc.set_quality(2)
        return bytes(enc.encode(pcm))+bytes(enc.flush())
    return render
def current_voice():
    try:
        v=(ROOT/'voice.txt').read_text('ascii').strip()
        if v in ('pulip','seori','baram'):return v
    except OSError:pass
    return 'pulip'
lock=threading.Lock()
slots=threading.BoundedSemaphore(8)
counts={'syntheses':0,'naia':0,'errors':0}
class Handler(BaseHTTPRequestHandler):
    def setup(self):
        super().setup();self.connection.settimeout(10)
    def log_message(self,*args):pass
    def allowed(self):
        return self.headers.get('Host') in (f'127.0.0.1:{PORT}',f'localhost:{PORT}') and self.headers.get('Origin') in origins|{None}
    def reply(self,status,value,mime='application/json'):
        data=value if isinstance(value,bytes) else json.dumps(value).encode()
        self.send_response(status)
        if self.allowed() and self.headers.get('Origin') in origins:
            self.send_header('Access-Control-Allow-Origin',self.headers['Origin'])
            self.send_header('Access-Control-Allow-Headers','Content-Type')
            self.send_header('Access-Control-Allow-Methods','GET, POST, OPTIONS')
            self.send_header('Access-Control-Allow-Private-Network','true')
            self.send_header('Vary','Origin')
        self.send_header('Cache-Control','no-store')
        self.send_header('Content-Type',mime)
        self.send_header('Content-Length',str(len(data)))
        self.end_headers();self.wfile.write(data)
    def do_OPTIONS(self):self.reply(200 if self.allowed() else 403,{})
    def do_GET(self):
        if not self.allowed():return self.reply(403,{})
        if self.path=='/health':return self.reply(200,dict(service='naia-pulip-ko',port=PORT,voice=current_voice(),pronunciation='ko-lexicon-v2',**counts))
        if self.path.rstrip('/')=='/v1/models':return self.reply(200,{'object':'list','data':[{'id':'tts','object':'model','owned_by':'local','capabilities':['tts']}]})
        self.reply(404,{})
    def do_POST(self):
        if not self.allowed():return self.reply(403,{})
        if self.path!='/v1/audio/speech':return self.reply(404,{})
        if self.headers.get_content_type()!='application/json':return self.reply(415,{})
        if not slots.acquire(blocking=False):return self.reply(429,{})
        try:
            n=int(self.headers.get('Content-Length','0'))
            if not 0<n<=16384:return self.reply(413,{})
            cfg=json.loads(self.rfile.read(n))
            if not isinstance(cfg,dict):raise ValueError()
            text=cfg.get('input');fmt=cfg.get('response_format','mp3');voice=cfg.get('voice') or 'default'
            if not isinstance(text,str) or not text.strip() or len(text)>1800 or fmt not in ('mp3','wav') or not isinstance(voice,str):raise ValueError()
            with lock:audio=render(text,voice,fmt)
            counts['syntheses']+=1
            if self.headers.get('Origin') in origins:counts['naia']+=1
            self.reply(200,audio,'audio/wav' if fmt=='wav' else 'audio/mpeg')
        except (ConnectionError,TimeoutError):pass
        except (TypeError,ValueError,OverflowError,RecursionError):
            counts['errors']+=1;self.reply(422,{'error':'Invalid or unspeakable input'})
        except Exception:
            counts['errors']+=1;self.reply(500,{'error':'Local TTS failed'})
        finally:slots.release()
class Server(ThreadingHTTPServer):
    allow_reuse_address=False
    def handle_error(self,*args):pass
def active():
    r=subprocess.run([str(Path(os.environ['SystemRoot'])/'System32/tasklist.exe'),'/FI','IMAGENAME eq naia-shell.exe','/FO','CSV','/NH'],capture_output=True,creationflags=subprocess.CREATE_NO_WINDOW,timeout=10)
    return b'naia-shell.exe' in r.stdout.lower()
if __name__=='__main__':
    sys.path.insert(0,str(ROOT))
    render=load_engine()
    with Server(('127.0.0.1',PORT),Handler) as server:
        threading.Thread(target=server.serve_forever,daemon=True).start()
        last=time.monotonic()
        while time.monotonic()-last<90:
            time.sleep(12)
            if active():last=time.monotonic()
        server.shutdown()
