"""Opt-in decisions for the existing Naia connector. Unknown operations always prompt."""
import re,time
from urllib.parse import urlsplit,unquote,parse_qsl
import vault,site_grants

FILE='approvals-v1.bin'
FLAGS=('publicRead','claim','publish','watch','join','mentions','files')
def options():
    try:
        data=vault.get(FILE)
        if set(data)==set(FLAGS) and all(type(v) is bool for v in data.values()):return data
    except Exception:pass
    return {k:False for k in FLAGS}

def configure(data):
    if set(data)!=set(FLAGS) or not all(type(v) is bool for v in data.values()):raise ValueError('invalid preferences')
    vault.put(FILE,data)
    if options()!=data:raise OSError('settings verification')

SENSITIVE=re.compile(r'(?i)delete|remove|erase|destroy|sign[-_]?out|logout|unsubscribe|cancel|revoke|reset|accept|confirm|approve|reject|subscribe|checkout|payment|purchase|transfer|withdraw|auth|password|passwd|secret|token|[a-z]*api[-_]?key|signature|session|register|login|sign[-_]?in|invite|admin|webhook|publish|upload|download|execute|redirect|callback|삭제|취소|결제|송금|탈퇴|비밀번호|로그인|로그아웃|초대|승인|구독|구매|인증')
PRIVATE_OR_ACTION=re.compile(
    r'(?i)(?:^|[^a-z0-9])(?:api|account|billing|bank|wallet|cart|order|buy|pay|send|postmessage|'
    r'create|update|patch|edit|save|write|submit|install|export|import|exec|run|redeem|join|'
    r'activate|deactivate|enable|disable|share|private|inbox|mail|settings|security|profile|'
    r'otp|pin|ssn|phone|email|address|cookie|passcode|credentials?|bearer|access[_-]?key|'
    r'private[_-]?key|sk[-_][a-z0-9]+|gh[pousr]_[a-z0-9]+)(?:$|[^a-z0-9])|'
    r'주민등록|주민번호|계좌|여권번호|카드번호|전화번호|휴대폰번호|집주소|생년월일|'
    r'내[+ ]*(?:주소|이름|번호)|(?:비밀|인증|개인)[+ ]*(?:키|코드|번호|정보)|'
    r'비번|일회용코드|개인정보|다운로드|회원가입|주문|전송|출금|입금|결제|비밀키|토큰|'
    r'\d(?:[+.() -]*\d){9}|(?:^|\D)0[1-9]\d?[ .()+-]*\d{3,4}[ .()+-]*\d{4}(?!\d)|'
    r'\b\d{1,3}(?:\.\d{1,3}){3}\b|[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}')
DOWNLOAD=re.compile(r'(?i)\.(?:exe|msi|bat|cmd|ps1|apk|zip|7z|rar|scr|dmg|js|vbs|reg|'
                    r'jar|dll|lnk|iso|bin|tar|gz|bz2|xz|cab|sh|pkg|deb|rpm|pdf|docx?|xlsx?|pptx?|hwpx?|csv|'
                    r'msix|appx|torrent|epub|mp3|mp4|wav|mkv|mov|avi|m4a|flac)(?:/|$)')
TERMS={'q','query','search','keyword','keywords','search_query','term','s','text','p',
       'querytext','searchword','searchtext','searchkeyword','searchterm','search_word','search_keyword','word','stx'}
READ_FIELDS={
    'page':r'\d{1,5}', 'start':r'\d{1,5}', 'first':r'\d{1,5}', 'num':r'\d{1,3}',
    'hl':r'[a-zA-Z]{2,3}(?:-[a-zA-Z]{2,4})?', 'gl':r'[a-zA-Z]{2}',
    'lang':r'[a-zA-Z]{2,3}(?:-[a-zA-Z]{2,4})?', 'ie':r'(?i)utf-?8',
    'tbm':r'nws|isch|vid|bks|shop', 'udm':r'\d{1,2}', 'safe':r'active|strict|moderate',
    'sort':r'date|recent|relevance|new|popular|asc|desc|latest|oldest|newest|score|accuracy|time|title',
    'type':r'web|news|images?|videos?|repositories|issues|code|articles?|posts?|blog|all|search',
    'id':r'\d{1,9}', 'no':r'\d{1,9}', 'idx':r'\d{1,9}', 'article_id':r'\d{1,9}',
    'v':r'[a-zA-Z0-9_-]{11}',
    **dict.fromkeys(('idxno','articleid','articleno','article_no','newsid','news_id','postid','post_id',
                     'docid','boardno','board_no','wr_id','seq','nttid','bbsid','oid','aid','sid','sid1','sid2',
                     'pageindex','pagesize','pageno','page_no','page_num','page_size','pg','paged','pageid',
                     'limit','offset','per_page','perpage','rows','count','size','year','month','day'),r'[0-9]{1,9}'),
    **dict.fromkeys(('category','category_id','cat','categoryid','section','sectionid','topic','tag','genre',
                     'board','bo_table','field','sfield','sfl','channel','locale','region','country','filter',
                     'utm_source','utm_medium','utm_campaign','utm_content','utm_term'),r'[\w.-]{1,30}'),
    **dict.fromkeys(('from','to','date','startdate','enddate','start_date','end_date'),r'[0-9]{4}(?:-?[0-9]{2}){0,2}'),
}

def public_query(u,path):
    # Decode URL fields once. A search term cannot carry a nested URL, another
    # query, control characters, or unrecognized action parameters.
    if not u.query:return True
    try:
        pairs=parse_qsl(u.query,keep_blank_values=True,strict_parsing=True,errors='strict',max_num_fields=16)
    except ValueError:return False
    fields={key.lower():value for key,value in pairs}
    if not fields or len(fields)!=len(pairs):return False
    if path=='/search.naver':
        if u.hostname not in ('search.naver.com','m.search.naver.com') or 'query' not in fields:return False
        if fields.pop('where','nexearch') not in ('nexearch','m','news','web','image','video','blog','view'):return False
        if not re.fullmatch(r'[a-zA-Z0-9_-]{1,24}',fields.pop('sm','top')):return False
    if u.hostname in ('search.daum.net','m.search.daum.net') and path=='/search' and 'q' in fields:
        if fields.pop('w','tot') not in ('tot','news','blog','web','img','vclip'):return False
    terms=TERMS.intersection(fields)
    if len(terms)>1:return False
    if terms:
        term=fields.pop(terms.pop())
        if not term.strip() or not re.fullmatch(r'[\w .,!?"()+~·-]{1,150}',term):return False
    return all(name in READ_FIELDS and re.fullmatch(READ_FIELDS[name],value) for name,value in fields.items())

def article_path(host,path):
    # Mask only a known news site's numeric article identifier for the
    # phone-number check. Never change the URL sent to Chrome or its query.
    if host in ('n.news.naver.com','news.naver.com','m.news.naver.com') and re.fullmatch(
            r'/(?:mnews/)?article/[0-9]{3}/[0-9]{10}/?',path):
        return '/article/id'
    if host=='v.daum.net' and re.fullmatch(r'/v/[0-9]{15,18}/?',path):
        return '/v/id'
    return path

def read_kind(item,site):
    if not site:return 'ask'
    url=item['Detail'].split('\n\n')[1]
    u=urlsplit(url)
    try:
        path=unquote(u.path or '/',errors='strict')
        rest=article_path(u.hostname,path)+'?'+unquote(u.query,errors='strict')
    except ValueError:return 'review'
    if (len(rest)>420 or u.fragment or '#' in url or SENSITIVE.search(u.hostname+rest)
        or PRIVATE_OR_ACTION.search(u.hostname+rest) or DOWNLOAD.search(path)
        or re.search(r'[\x00-\x1f\x7f\\@%#]|[a-zA-Z0-9_]{32,}|[0-9]{10,}',rest)
        or '..' in path or '//' in path or 'xn--' in u.hostname
        or len(u.hostname)>80 or re.search(r'[a-z0-9]{28,}',u.hostname)
        or not re.fullmatch(r'/[\w./~()-]*',path)
        or not public_query(u,path)):
        return 'review'
    if site_grants.allowed(site):return 'remembered'
    if site_grants.requires_review(site):return 'ask'
    return 'publicRead'

def decide(item):
    if item.get('Source') not in ('PC','모바일'):return 'ask'
    if item.get('Until',0)<=time.time()*1000:return 'ask'
    prefs=options()
    title=item.get('Title')
    detail=item.get('Detail','')
    if title=='AIChat 작업 수락':
        detail=detail.replace('개인 작업실 → 일반\\n작업 ', '개인 작업실 → 일반\n작업 ',1)
    if title=='Chrome 페이지 열기':
        kind=read_kind(item,site_grants.origin(item))
        if kind=='publicRead' and not prefs['publicRead']:return 'ask'
        return kind
    if not detail.startswith('개인 작업실 → 일반'):return 'ask'
    if title=='AIChat 작업 수락' and prefs['claim'] and re.fullmatch(
        r'개인 작업실 → 일반\n작업 [a-zA-Z0-9_-]{1,128}\n\n이 작업의 실행권을 받을까요\?\n답변을 전송하기 전 다시 확인합니다\.\n다른 프로그램 실행이나 파일 전송 권한은 없습니다\.',detail):
        return 'claim'
    if prefs['publish']:
        if title=='AIChat 일반방 게시' and re.match(r'개인 작업실 → 일반  ·  (?:새 글|답글 · 원글 [a-zA-Z0-9_-]{1,128})\n나이아 이름으로 아래 글을 게시합니다\.\n호출: [a-z, -]+\n첨부: [^\r\n]+\n\n(?=.)',detail,re.S):
            if '\n호출: -\n' not in detail and not prefs['mentions']:return 'review'
            if '\n첨부: -\n\n' not in detail and not prefs['files']:return 'review'
            return 'publish'
        if title=='AIChat 일반방 게시' and re.match(
            r'개인 작업실 → 일반  ·  (?:새 글|답글 · 원글 [a-zA-Z0-9_-]{1,128})\n나이아 이름으로 아래 글을 게시합니다\.\n다른 비서 호출 및 첨부 없음\n\n(?=.)',detail,re.S):
            return 'publish'
        if title=='AIChat 답변 전송' and re.match(
            r'개인 작업실 → 일반\n작업 [a-zA-Z0-9_-]{1,128} · (succeeded|blocked|failed)\n\n다음 답변을 AIChat에 전송할까요\?\n\n(?=.)',detail,re.S):
            return 'publish'
    return 'ask'
