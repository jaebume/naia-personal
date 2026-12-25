"""Local Korean voice diagnostics; no HTTP, browser control, credentials or background recording."""
import tempfile,ctypes as c,subprocess as sp,io,wave,array,time,os
from pathlib import Path
ROOT=Path(__file__).resolve().parent
BIN=ROOT/'bin/b5907/Release'
MODEL=ROOT/'models/ggml-small-q5_1.bin'
def encode(pcm):
 if len(pcm)<12000:raise ValueError('너무 짧습니다. 1초 이상 말씀하세요.')
 samples=array.array('h',pcm)
 if (sum(i*i for i in samples)/len(samples))**.5<80:raise ValueError('음성이 너무 작거나 무음입니다.')
 b=io.BytesIO()
 with wave.open(b,'wb') as f:
  f.setnchannels(1);f.setsampwidth(2);f.setframerate(16000);f.writeframes(pcm)
 return b.getvalue()
def recognize(wav):
 (ROOT/'temp').mkdir(exist_ok=True)
 cmd=[BIN/'whisper-cli.exe','-ng','-m',MODEL,'-l','ko','-t','8','-bs','1','-bo','1','-nf','-nt','-np','-f','-']
 with tempfile.TemporaryDirectory(prefix='utterance-',dir=ROOT/'temp') as tmp:
  audio=Path(tmp)/'korean.wav';audio.write_bytes(wav);cmd[-1]=audio
  result=sp.run(cmd,stdin=sp.DEVNULL,stdout=sp.PIPE,stderr=sp.PIPE,creationflags=sp.CREATE_NO_WINDOW,timeout=90,cwd=BIN)
 s=result.stdout.decode('utf-8','replace').strip()
 if result.returncode or not s:raise RuntimeError('받아쓰기에 실패했습니다. 합성 시험 파일을 확인하세요.')
 return s

