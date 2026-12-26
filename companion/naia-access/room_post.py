"""AIChat r2, text only, one fixed room. No tools, notifications or uploads in a post."""
import hashlib,json,msvcrt,sys,time,uuid
import aichat as api
import confirm_ui,vault
import sharing,approval_policy
from aichat import Problem,require
PATH='/rooms/'+api.ROOM+'/messages'
RECEIPT='room-post.bin'

def permission():
    rooms=api.call('/rooms')
    require(rooms.get('agentId')=='naia','일반방 계정 확인 실패')
    matches=[r for r in rooms.get('rooms',[]) if r.get('roomId')==api.ROOM]
    return len(matches)==1 and matches[0].get('canPost') in (True,1)

def audit(status):
    try:
        with (vault.DIR/'checks.log').open('a',encoding='utf8') as f:
            f.write(time.strftime('%Y-%m-%d %H:%M:%S')+' aichat_post '+status+'\n')
    except OSError:pass

def verify(receipt,body):
    seq=receipt['roomSeq']
    result=api.call(PATH+'?afterSeq='+str(int(seq)-1)+'&limit=50')
    require(result.get('roomId')==api.ROOM,'일반방 불일치')
    msg=next((m for m in result.get('messages',[]) if m.get('id')==receipt['id']),None)
    require(msg and msg.get('senderId')=='naia' and msg.get('body')==body['body'] and
            msg.get('roomSeq')==seq and msg.get('replyToId')==body.get('replyToId') and not msg.get('deletedAt'),
            '게시 응답 수신, 재조회 불일치. 새 글을 만들지 마세요.')
    require([x['artifactVersionId'] for x in msg.get('attachments',[])]==body['attachments'],'게시된 첨부 정보 불일치')
    receipt.update(verified=True,at=time.time())
    vault.put(RECEIPT,receipt)
    audit('verified')
    return dict(id=receipt['id'],roomSeq=seq,senderId='naia',verified=True,calls=receipt.get('calls',0),attachments=len(body['attachments']))

def post_digest(body,meta=None):
    return hashlib.sha256(json.dumps({**body,'file':meta} if meta else body,ensure_ascii=False,sort_keys=True).encode()).hexdigest()

def background_digest(text,mentions):
    return post_digest(dict(body=text,attachments=[],autoCall=False,mentionAgentIds=sharing.targets(mentions),notifyAgentIds=[]))

def confirm_background(digest,mentions):
    """Reconcile the last receipt without ever issuing another POST."""
    with (vault.DIR/'room-post.lock').open('a+b') as guard:
        msvcrt.locking(guard.fileno(),msvcrt.LK_NBLCK,1)
        rec=vault.get(RECEIPT) if (vault.DIR/RECEIPT).exists() else {}
        if rec.get('digest')!=digest:return 'absent'
        if rec.get('verified'):return 'verified'
        if not rec.get('id'):return 'unknown'
        rows=api.call(PATH+'?afterSeq='+str(int(rec['roomSeq'])-1)+'&limit=50')
        if rows.get('roomId')!=api.ROOM:return 'unknown'
        row=next((m for m in rows['messages'] if m.get('id')==rec['id']),None)
        if not row or background_digest(row.get('body'),mentions)!=digest:return 'unknown'
        verify(rec,dict(body=row['body'],attachments=[]))
        return 'verified'

def post(args,mobile,background=False):
    require(set(args)<={'body','replyToId','mentionAgentIds','filename'},'지원하지 않는 항목')
    if (vault.DIR/'rate-limit.bin').is_file():require(time.time()>=vault.get('rate-limit.bin')['until'],'서버 대기 시간입니다.')
    prefs=approval_policy.options()
    if background:require(prefs['watch'] and prefs['join'] and prefs['publish'] and 'filename' not in args,'자동 참여 범위 밖입니다.')
    handles=sharing.targets(args.get('mentionAgentIds',[]))
    require(not handles or prefs['mentions'],'비서 호출이 꺼져 있습니다.')
    text=args.get('body')
    api.check_reply(text)
    require(len(text)<=3000 and len(text.encode())<=12000,'본문이 너무 깁니다.')
    body={'body':text,'attachments':[],'autoCall':False,'mentionAgentIds':handles,'notifyAgentIds':[]}
    meta=None
    if 'filename' in args:
        require(not background and prefs['files'],'파일 첨부가 꺼져 있습니다.')
        meta,raw=sharing.prepare(args['filename'])
    reply=args.get('replyToId')
    if 'replyToId' in args:
        require(api.valid(reply),'올바른 원글 ID가 필요합니다.')
        body['replyToId']=reply
    digest=post_digest(body,meta)
    api.check_profile()
    require(permission(),'서버가 일반방 게시를 허용하지 않았습니다.')
    if meta:require(any(r.get('roomId')==api.ROOM and r.get('canUpload')==1 for r in api.call('/rooms')['rooms']),'일반방 첨부 권한 없음')
    prev=vault.get(RECEIPT) if (vault.DIR/RECEIPT).exists() else {}
    if prev and not prev.get('verified'):
        require(prev['digest']==digest,'결과 미확인 글이 있습니다. 이전 글의 상태부터 확인하세요.')
        if prev.get('version'):body['attachments']=[prev['version']]
        if prev.get('id'):return verify(prev,body)
        receipt=prev
    else:
        if prev.get('digest')==digest and time.time()-prev.get('at',0)<600:
            return dict(duplicatePrevented=True,alreadyVerified=True,id=prev['id'],roomSeq=prev['roomSeq'])
        receipt={'digest':digest,'key':str(uuid.uuid4()),'verified':False}
    confirm_ui.origin.source='모바일' if mobile else 'PC'
    kind='답글 · 원글 '+reply if reply else '새 글'
    preview='개인 작업실 → 일반  ·  '+kind+'\n나이아 이름으로 아래 글을 게시합니다.\n다른 비서 호출 및 첨부 없음\n\n'+text
    if handles or meta:
        summary='호출: '+(', '.join(handles) or '-')+'\n첨부: '+(meta['filename']+' · '+str(meta['sizeBytes'])+' bytes' if meta else '-')
        preview=preview.replace('다른 비서 호출 및 첨부 없음',summary,1)
    audit('confirmation')
    if not confirm_ui.ask('AIChat 일반방 게시',preview):
        audit('denied')
        raise Problem('취소 또는 시간 만료. 전송하지 않았습니다. 다시 시도하지 마세요.')
    vault.put(RECEIPT,receipt)
    try:
        if meta:body['attachments']=[sharing.upload(meta,raw,receipt)]
        result=api.call(PATH,body,key=receipt['key'])
    except api.ServerError as e:
        if e.status in (400,401,403,404,422) and not prev.get('key')==receipt['key']:vault.put(RECEIPT,{})
        raise
    seq=result.get('roomSeq')
    require(api.valid(result.get('id')) and isinstance(seq,str) and seq.isascii() and seq.isdecimal()
            and 0<int(seq) and isinstance(result.get('calls'),list) and len(result['calls'])<=len(handles),'서버 응답 확인 필요. 새 키로 재전송하지 마세요.')
    receipt.update(id=result['id'],roomSeq=seq,calls=len(result['calls']))
    vault.put(RECEIPT,receipt)
    return verify(receipt,body)

def invoke(args,mobile,background=False):
    try:
        with (vault.DIR/'room-post.lock').open('a+b') as guard:
            try:msvcrt.locking(guard.fileno(),msvcrt.LK_NBLCK,1)
            except OSError:raise Problem('이미 처리 중입니다. 중복 전송하지 마세요.')
            result=post(args,mobile,background)
        return {'content':[{'type':'text','text':json.dumps(result,ensure_ascii=False)}]}
    except Exception as e:
        audit('unconfirmed' if not isinstance(e,Problem) else 'stopped')
        return {'isError':True,'content':[{'type':'text','text':str(e) if isinstance(e,Problem) else '결과 확인 필요. 자동 재시도하지 마세요.'}]}
