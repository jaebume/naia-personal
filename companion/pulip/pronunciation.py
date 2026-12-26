"""Korean time, private overrides and local Pulip speech preparation."""
import re
from pathlib import Path
from functools import lru_cache
from korean_reading import numbers, sites, words
LEXICON=Path(__file__).with_name('발음사전.txt')
DIG='영일이삼사오육칠팔구'
HOURS='열두 한 두 세 네 다섯 여섯 일곱 여덟 아홉 열 열한'.split()
def sino(n):
    if n<10:return DIG[n]
    a,b=divmod(n,10)
    return ('' if a==1 else DIG[a])+'십'+(DIG[b] if b else '')
def names(n):
    digits=f'{n:02d}'
    return {digits,sino(n),''.join('공일이삼사오육칠팔구'[int(ch)] for ch in digits),''.join(DIG[int(ch)] for ch in digits)}
def alternatives(items):
    return '(?:'+'|'.join(map(re.escape,sorted(items,key=lambda x:(-len(x),x))))+')'
hours={s:n for n in range(25) for s in names(n)|{str(n)}}
hours['공']=0
mins={s:n for n in range(60) for s in names(n) if len(s)>1 or n in (0,10)}
mins['공']=0
# Naia may collapse the leading zero when the next word starts with a counter ('05부터').
UNIT_MIN='(?:[일이삼사오육칠팔구](?=\\s+(?:부터|분|초|점|일|이상|기준|시작)))'
H=alternatives(hours)
def minute_pattern(short=False):
    keys=sorted(mins,key=lambda k:(len(k) if short else -len(k),k))
    return '(?:'+'|'.join(k+(r'(?!에요|었|라서|면|라고|고\s|죠|네요)' if k.endswith('이') else '') for k in keys)+'|'+UNIT_MIN+')'
M=minute_pattern()
single={DIG[n]:n for n in range(1,10)}
COL=r'\s*[:：]\s*'
AP=r'(?:오전|오후|[AaPp][Mm])'
def pattern(prefix,seconds=False,short=False):
    def group(n,pat):return f'(?P<{prefix}{n}>{pat})'
    return (f'(?:{group("pre",AP)}\\s*)?'+group('h',H)+COL+group('m',minute_pattern(short))
            +(COL+group('s',M) if seconds else '')+r'(?:\s*'+group('post',r'[AaPp][Mm]')+r'(?![A-Za-z]))?')
LEFT=r'(?<![0-9A-Za-z:：])(?<![십백천])(?<![공영일이삼사오육칠팔구]십)'
RIGHT=r'(?![0-9:：])'
SECONDS=re.compile(LEFT+pattern('a',seconds=True)+RIGHT)
PAIR=re.compile(LEFT+pattern('a',short=True)+r'\s*(?:[~〜～–—-]\s*)?'+pattern('b')+RIGHT)
CLOCK=re.compile(LEFT+pattern('a')+RIGHT)
COUNT24={('열'+s if n<20 else '스물'+s if n!=20 else '스무'):n
         for n,s in zip(range(13,25),['세','네','다섯','여섯','일곱','여덟','아홉','','한','두','세','네'])}
COUNT24.update({s:n for n in range(13,25) for s in (str(n),sino(n))})
COUNT24.update({'0':0,'00':0,'영':0})
KOHOUR=re.compile(r'(?<![0-9십백천가-힣])(?:(?:오전|오후)\s*)?('+alternatives(COUNT24)+r')\s*시(?!간|대|즌|청|장|험|작)(?:\s*(?:00|영|공공)\s*분)?')
UNIT_CONTEXT=re.compile(r'(?:비율|축척|화면비|종횡비|배율|스코어|점수|성경|장절|희석|혼합비|경쟁률|포트|버전)\s*(?:은|는|이|가|을|를|로|이란)?\s*[:：]?\s*$')
def ratio(match):
    lead=match.string[max(0,match.start()-40):match.start()]
    return (re.search(r'(?:비율|축척|화면비|종횡비|배율|스코어|점수|혼합비|경쟁률)[^.!?\n]{0,25}[:：][^.!?\n]{1,12}(?:이고|이며|와|과|또는|,)\s*$',lead)
            or UNIT_CONTEXT.search(match.string[max(0,match.start()-16):match.start()])
            or re.match(r'\s*(?:비율|화면비|축척|스코어|비중|비로|배율|희석)',match.string[match.end():]))
def ampm(s):
    return {'오전':'오전','오후':'오후','am':'오전','pm':'오후'}.get((s or '').lower())
def hour_word(h,m=0,s=0,period=None):
    if h in (0,24) and not (m or s):return '자정'
    if h==12 and not (m or s):return '자정' if period=='오전' else '정오'
    half=period if period and 1<=h<=12 else ('오후' if 12<=h<24 else '오전')
    return half+' '+HOURS[h%12]+' 시'
def parts(match,p):
    get=lambda key:match.group(p+key)
    mm=get('m');ss=match.groupdict().get(p+'s')
    return hours[get('h')],mins.get(mm,single.get(mm)),mins.get(ss,single.get(ss)) if ss else 0,ampm(get('pre') or get('post'))
def spoken(h,m,s,period,overrides):
    if not s and 0<=h<24:
        hour=(h%12+12*(period=='오후')) if period and 1<=h<=12 else h
        custom=overrides.get((hour,m))
        if custom:return custom
    if h==24 and (m or s):return None
    return hour_word(h,m,s,period)+(' '+sino(m)+' 분' if m else '')+(' '+sino(s)+' 초' if s else '')
def replace_clock(match,overrides):
    h,m,s,period=parts(match,'a')
    if ratio(match):return sino(h)+' 대 '+sino(m) if not match.groupdict().get('as') else match[0]
    word=spoken(h,m,s,period,overrides)
    if not word:return match[0]
    if match.string[match.end():].lstrip().startswith(word):return ''
    return word
def replace_pair(match,overrides):
    a=parts(match,'a');b=parts(match,'b')
    if ratio(match):return match[0]
    if not b[3] and a[3] and 1<=a[0]<=b[0]<=12:b=(*b[:3],a[3])
    first,second=spoken(*a,overrides),spoken(*b,overrides)
    if not first or not second:return match[0]
    if first[:3]==second[:3] and first.startswith(('오전 ','오후 ')):second=second[3:]
    tail=match.string[match.end():]
    return first+'부터 '+second+('' if tail.lstrip().startswith(('까지','사이')) else '까지')
def clock_text(text,overrides=None):
    if not any(x in text for x in (':','：','시')):return text
    overrides=overrides or {}
    text=re.sub(r'(?<=[가-힣])([:：])(?=(?:'+H+r')'+COL+r')',r'\1 ',text)
    text=SECONDS.sub(lambda m:replace_clock(m,overrides),text)
    text=PAIR.sub(lambda m:replace_pair(m,overrides),text)
    text=CLOCK.sub(lambda m:replace_clock(m,overrides),text)
    text=KOHOUR.sub(lambda m:hour_word(COUNT24[m[1]]),text)
    text=re.sub(r'(?<=시)\s+(?:영|공공|00)\s*분(?=$|[\s.,?!]|에|까|부|입|이)', '', text)
    text=re.sub(r'(?:(?<=자정)|(?<=정오)|(?<=[시분초])) (?=부터|까지|입니다|이에요|예요|에(?:\s|$))','',text)
    text=re.sub(r'(?<=시)이에요','예요',text)
    text=re.sub(r'(?<=시)이야(?=$|[.?!,\s])','야',text)
    text=re.sub(r'(?<=[분초])예요','이에요',text)
    text=text.replace('까지에 ','까지 ')
    return text.strip()
def dictionary(data):
    terms={};overrides={}
    for line in data.splitlines()[:1000]:
        if line.lstrip().startswith('#') or '=' not in line:continue
        k,v=map(str.strip,line.split('=',1))
        if not 0<len(k)<=70 or not 0<len(v)<=140:continue
        clock=re.fullmatch(r'([01]?\d|2[0-3]):([0-5]\d)',k)
        if clock:
            overrides[tuple(map(int,clock.groups()))]=v
        else:terms[k.casefold()]=v
    if not terms:return None,{},overrides
    patterns=[]
    for key in sorted(terms,key=lambda k:-len(k)):
        lead=r'(?<![a-z0-9])' if re.match('[a-z0-9]',key) else ''
        end=r'(?![a-z0-9])' if re.search('[a-z0-9]$',key) else ''
        patterns.append(lead+re.escape(key)+end)
    return re.compile('|'.join(patterns),re.I),terms,overrides
@lru_cache(maxsize=1)
def load_private(path,mtime,size):
    return dictionary(path.read_text('utf-8-sig'))

def prepare(text,path=LEXICON):
    rx,terms,overrides=None,{},{}
    try:
        stat=path.stat()
        if stat.st_size<=65536:
            rx,terms,overrides=load_private(path,stat.st_mtime_ns,stat.st_size)
    except (OSError,UnicodeError,re.error):
        pass
    text=sites(text,terms)
    text=clock_text(text,overrides)
    if not rx:
        return numbers(words(text))
    # Private readings are literal. Do not run them through the built-in index.
    result=[]
    start=0
    for m in rx.finditer(text):
        result.append(numbers(words(text[start:m.start()])))
        result.append(terms.get(m[0].casefold(),m[0]))
        start=m.end()
    result.append(numbers(words(text[start:])))
    return ''.join(result)
