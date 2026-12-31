"""Offline connector regression tests. No calls to a browser, model, vault or room."""
from pathlib import Path
from types import SimpleNamespace as NS
from queue import Empty, Queue
from threading import Event, Lock, Thread, BoundedSemaphore
import ast, copy, io, json, threading, time

source=Path(__file__).resolve().parent/'naia-access'
def extract(file,names,ctx):
    leaves=[n for n in ast.parse((source/file).read_text(encoding='utf8')).body if isinstance(n,ast.FunctionDef) and n.name in names]
    assert len(leaves)==len(names)
    exec(compile(ast.Module(body=leaves,type_ignores=[]),file,'exec'),ctx)

def watch(case):
    saved=[]
    calls=[]
    decision='unknown'
    def brain(ctx):
        calls.append('model')
        if case=='model' and calls.count('model')==1:raise ValueError('synthetic')
        return ('fixture' if case!='silent' else ''),[]
    def post(*a,**kw):
        calls.append('post')
        return dict(isError=case in ['post','delayed'],content=[dict(text=json.dumps({'verified':True}))])
    row=dict(roomSeq='2',senderId='user1',senderType='user',body='Hello')
    ctx=dict(approval_policy=NS(options=lambda:dict(watch=True,claim=True,mentions=False)),
             ROOT=source/'nonexistent-fixture',STATE='mock',room=lambda:dict(latestSeq='2',canPost=True),
             DELAYS=[5,10,20,40,60],time=time,json=json,
             api=NS(ROOM='fixture',get=lambda _:'placeholder',call=lambda _:dict(roomId='fixture',messages=[row])),
             room_context=NS(LIMIT=100,fetch=lambda _:[row],clean=lambda s,*_:s,readable=lambda m:True),
             room_post=NS(PATH='/mock',invoke=post,background_digest=lambda *_:'digest',
                          confirm_background=lambda *_:decision),vault=NS(put=lambda _,obj:saved.append(copy.deepcopy(obj))),
             allowed=lambda:True,rpc=lambda _:dict(jobs=[]),safe=lambda s:s,brain=brain)
    extract('room_watch.py',{'posted','cycle'},ctx)
    try:ctx['cycle'](dict(cursor='1'))
    except ValueError as e:assert str(e) in {'synthetic','post'}
    first=saved[-1]
    if case in ['post','delayed','model']:assert not first['sent']
    if case=='model':assert first['cursor']=='1'
    if case=='delayed':decision='verified'
    for _ in range(2):ctx['cycle'](copy.deepcopy(saved[-1]))
    assert calls.count('model')==(2 if case=='model' else 1)
    assert calls.count('post')==(0 if case=='silent' else 1)
    assert len(saved[-1]['sent'])==(0 if case in ['post','silent'] else 1)
    assert saved[-1]['cursor']=='2'

def chrome():
    ctx=dict(Queue=Queue,Empty=Empty,json=json,threading=threading,subprocess=NS(TimeoutExpired=TimeoutError))
    extract('broker.py',{'exchange','handle_client'},ctx)
    stopped=Event()
    fake=NS(stdin=io.BytesIO(),stdout=NS(readline=lambda _:stopped.wait(1)),poll=lambda:None,
            kill=stopped.set,wait=lambda timeout:None)
    try:ctx['exchange'](fake,{},.03)
    except TimeoutError:pass
    else:raise AssertionError('timeout missing')
    assert stopped.is_set()
    fake.stdout=io.BytesIO(b'{"value":"new"}\n')
    assert ctx['exchange'](fake,{},1)==dict(value="new")
    class Channel:
        def __enter__(self):return self
        def __exit__(self,*args):pass
        def poll(self,*args):return True
        def recv_bytes(self,*args):return b'{"name":"aichat_profile"}'
        def send_bytes(self,data):self.result=json.loads(data)
    ctx.update(chrome_gate=Lock(),gate=Lock(),confirm_ui=NS(origin=NS()),slots=BoundedSemaphore(1),
               audit=lambda *_:None,dispatch=lambda *_:dict(ok=True))
    c=Channel()
    with ctx['chrome_gate']:
        ctx['slots'].acquire()
        ctx['handle_client'](None,c)
        assert c.result==dict(ok=True)

for case in ['model','post','delayed','normal','silent']:watch(case)
chrome()
print('PASS model retry, unconfirmed and delayed receipts, no duplicate send, independent browser timeout')
