"""Small read-only exceptions index and Korean speech forms for Pulip."""
import atexit
from datetime import date
from functools import lru_cache
from pathlib import Path
import re
import sqlite3
from threading import Lock
from urllib.parse import urlsplit

DB = Path(__file__).resolve().with_name('pronunciation.db')
_db_lock = Lock()


@lru_cache(maxsize=1)
def _index(path):
    # The server serializes synthesis, but requests arrive on different threads.
    db = None
    try:
        db = sqlite3.connect(path.as_uri() + '?mode=ro&immutable=1', uri=True,
                             check_same_thread=False, cached_statements=4)
        db.execute('PRAGMA cache_size=-16')
        db.execute('SELECT spoken FROM words LIMIT 0')
        return db
    except sqlite3.Error:
        if db is not None:
            db.close()
        return None


@atexit.register
def close_index():
    with _db_lock:
        if _index.cache_info().currsize:
            db = _index(DB)
            if db is not None:
                db.close()
            _index.cache_clear()


def lookup(term):
    if not 1 < len(term) <= 64:
        return None
    try:
        with _db_lock:
            db = _index(DB)
            if db is None:
                return None
            row = db.execute('SELECT spoken FROM words WHERE term=?', (term.casefold(),)).fetchone()
            return row[0] if row else None
    except sqlite3.Error:
        return None


# Only consume an unprefixed host for a known TLD. Keep file names, e-mail
# addresses, dotted product names and ending punctuation out of this rule.
_TLD = r'com|net|org|kr|io|ai|dev|app|co|me|tv|gg|edu|gov|info|wiki|be|im|us|jp|uk|cn|xyz|cloud|site|tech|so'
_SITE = re.compile(
    r'(?<![a-z0-9@._-])(?:https?://[^\s<>()\[\]]+|'
    r'(?:[a-z0-9][a-z0-9-]{0,62}\.){1,10}(?:' + _TLD + r')'
    r'(?![a-z0-9_-]|\.[a-z0-9])(?::[0-9]+)?(?:[/?#][^\s<>()\[\]]*)?)'
    r'(?:(?:으로|[은는이가와과을를로])(?![가-힣]))?', re.I)
_PARTICLE = re.compile(r'(입니다|이에요|예요|에서는|에서|으로|에는|에|를|을|은|는|이|가|로|와|과|의|도)$')
_ENDINGS = {'com': '닷컴', 'net': '닷넷', 'org': '닷 오알지', 'kr': '닷 케이알',
            'co.kr': '닷 씨오 케이알', 'io': '닷 아이오', 'ai': '닷 에이아이',
            'co': '닷 씨오', 'dev': '닷 데브', 'app': '닷 앱', 'me': '닷 미'}
_COMPOUND = {'co.kr', 'or.kr', 'ne.kr', 'ac.kr', 'go.kr', 'co.uk', 'co.jp'}
_LINK = re.compile(r'!?\[([^\]\n]+)\]\(https?://[^\s)]*\)', re.I)


def _with_particle(name, tail):
    if tail and '가' <= name[-1] <= '힣':
        final = (ord(name[-1]) - ord('가')) % 28
        if tail.rstrip('.,!?;:') in ('으로', '로'):
            return name + ('으로' if final not in (0, 8) else '로') + tail.lstrip('으로')
        for pair in ('는은', '가이', '를을', '와과'):
            if tail[0] in pair and (len(tail) == 1 or tail[1] in '.,!?;:'):
                return name + pair[bool(final)] + tail[1:]
    return name + tail


def sites(text, terms):
    if '.' not in text and '://' not in text:
        return text

    def read_site(match):
        raw = match[0]
        bare = raw.rstrip('.,!?;:')
        tail = raw[len(bare):]
        particle = _PARTICLE.search(bare)
        if particle:
            tail = particle[0] + tail
            bare = bare[:particle.start()]
        try:
            host = urlsplit(bare if '://' in bare else '//' + bare).hostname
        except ValueError:
            host = None
        if not host:
            return '링크' + tail
        host = host.removeprefix('www.')
        name = terms.get(bare.casefold()) or terms.get(host)
        if not name and host.count('.') == 1:
            name = terms.get(host.split('.')[0])
        name = name or lookup(host)
        if not name and host.startswith('m.'):
            name = terms.get(host[2:]) or lookup(host[2:])
        if name or host[-1].isdigit() or '.' not in host:
            return _with_particle(name or host, tail)
        labels = host.split('.')
        suffix = '.'.join(labels[-2:])
        if suffix not in _COMPOUND:
            suffix = labels[-1]
        stem = host[:-len(suffix)-1]
        words = [terms.get(w) or lookup(w) or w for w in re.split('[.-]', stem)]
        return _with_particle(' '.join(words) + _ENDINGS.get(suffix, '닷 ' + suffix.replace('.', '')), tail)

    return _SITE.sub(read_site, _LINK.sub(r'\1', text))


_WORD = re.compile(r'[A-Za-z][A-Za-z0-9]*(?:[.-][A-Za-z0-9]+)*|(?<![0-9.])[0-9]+[a-zA-Z]+|[가-힣]{2,}')
_SUFFIX = re.compile(r'(에서도|에서는|으로|에는|에서|까지|부터|처럼|입니다|이에요|예요|하고|에게|이라면|이라도|이나|이랑|[은는이가을를에의도만와과로랑])$')


def words(text):
    def word(m):
        token = m[0]
        if token.endswith('g') and token[0].isdigit():
            return token  # 5g is a weight, 5G is a network.
        reading = lookup(token)
        if reading:
            return reading
        if '가' <= token[0] <= '힣':
            suffix = _SUFFIX.search(token)
            if suffix:
                stem = lookup(token[:suffix.start()])
                if stem:
                    return stem + suffix[0]
        elif '-' in token and not token[0].isdigit() and not token.endswith('-'):
            return ' '.join(lookup(part) or part for part in token.split('-'))
        return token
    return _WORD.sub(word, text)


_DIGITS = '영일이삼사오육칠팔구'
_COUNT = '영 한 두 세 네 다섯 여섯 일곱 여덟 아홉'.split()
_TENS = ['', '열', '스물', '서른', '마흔', '쉰', '예순', '일흔', '여든', '아흔']


def digits(raw, zero='공'):
    return ''.join(_DIGITS[int(c)] if c != '0' else zero for c in raw)


def cardinal(raw):
    raw = raw.lstrip('0')
    if not raw:
        return '영'
    if len(raw) > 20:
        return digits(raw)
    groups = []
    for unit in ('', '만', '억', '조', '경'):
        chunk, raw = raw[-4:], raw[:-4]
        part = ''
        for c, place in zip(reversed(chunk), ('', '십', '백', '천')):
            if c != '0':
                part = ('' if c == '1' and place else _DIGITS[int(c)]) + place + part
        if part:
            groups.append(('' if unit == '만' and part == '일' else part) + unit)
        if not raw:
            break
    return ' '.join(reversed(groups))


def counting(n):
    if n == 20:
        return '스무'
    return _TENS[n // 10] + (_COUNT[n % 10] if n % 10 else '')


def month(n):
    return {6: '유월', 10: '시월'}.get(n) or cardinal(str(n)) + '월'


_NATIVE = set('시 시간 개 명 살 마리 장 잔 권 병 대 번 벌 척 채 곡 줄 판 편 팀 알 쌍 컵 달 곳 가지 군데 봉지 조각 켤레 그루 송이 묶음 다발 상자 그릇 접시 포기 마디 자루 건'.split())
_SINO = set('개월 개국 개소 번지 번가 년대 년 월 일 분 초 원 달러 유로 엔 위안 퍼센트 페이지 년생 세기 주일 주년 학년 회 층 세 점 배 도 차 위 평 주 인분 호선 단계 차원 차선 비트 바이트 인치 킬로 미터'.split())
_UNITS = {
    '%': '퍼센트', '℃': '도', '°C': '도', '°': '도',
    'KB': '킬로바이트', 'MB': '메가바이트', 'GB': '기가바이트', 'TB': '테라바이트',
    'Mbps': '메가비피에스', 'Gbps': '기가비피에스', 'GHz': '기가헤르츠',
    'MHz': '메가헤르츠', 'kHz': '킬로헤르츠', 'Hz': '헤르츠', 'ms': '밀리초',
    'km': '킬로미터', 'm': '미터', 'cm': '센티미터', 'mm': '밀리미터',
    'kg': '킬로그램', 'g': '그램', 'mg': '밀리그램', 'mL': '밀리리터', 'L': '리터',
}
_CURRENCY = {'₩': '원', '$': '달러', '€': '유로', '¥': '엔'}
_UNIT = '|'.join(map(re.escape, sorted(_NATIVE | _SINO | _UNITS.keys(), key=lambda u: (-len(u), u))))
_LABELS = {unit.lower(): label for unit, label in _UNITS.items()}
_NUM = r'(?:[0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)(?:\.[0-9]+)?'
_NUMBER = re.compile(
    r'(?:(?P<currency>[₩$€¥])\s*)?(?P<sign>(?<![a-zA-Z0-9])[-−])?(?P<first>' + _NUM + r')'
    r'(?:\s*[~〜～–]\s*(?P<last>' + _NUM + r'))?'
    r'(?:[ \t]*(?P<unit>' + _UNIT + r')(?![a-zA-Z]))?', re.I)
_DATE = re.compile(r'(?<![0-9])([12][0-9]{3})([-./]) *([0-9]{1,2})\2 *([0-9]{1,2})(?![0-9])')
_PHONE = re.compile(r'(?<![0-9])(?:(0(?:2|[1-6][0-9]|70|80))[-. ]?([0-9]{3,4})[-. ]?([0-9]{4})|(1[568][0-9]{2})-([0-9]{4}))(?![0-9])')
_VERSION = re.compile(r'(?<![0-9.])([vV]?)([0-9]+(?:\.[0-9]+){2,})(?![0-9])')
_FRACTION = re.compile(r'(?<![0-9/])([0-9]+)\s*/\s*([0-9]+)(?![0-9/])')
_RATIO = re.compile(r'(?<![0-9:])([0-9]+)\s*[:：]\s*([0-9]+)(?![0-9:])')
_CODE = re.compile(r'((?:인증번호|인증 번호|인증코드|인증 코드|우편번호|비밀번호|핀번호|PIN|OTP)(?:는|은|가|이)?\s*[:：]?\s*)([0-9]{3,12})(?![0-9])', re.I)


def _date(m):
    y, mo, d = int(m[1]), int(m[3]), int(m[4])
    try:
        date(y, mo, d)
    except ValueError:
        return m[0]
    return f'{cardinal(m[1])} 년 {month(mo)} {cardinal(m[4])} 일'


def _quantity(raw, unit, following):
    whole, _, frac = raw.replace(',', '').partition('.')
    if frac:
        return cardinal(whole) + ' 점 ' + digits(frac, '영')
    if len(whole) <= 2 and 1 <= int(whole) <= 99:
        n = int(whole)
        if unit == '월' and n <= 12:
            return month(n)[:-1]
        if unit == '번' and re.match(r'\s*(?:버스|출구|국도|문제|선수)', following):
            return cardinal(whole)
        if unit in _NATIVE:
            return counting(n)
    if not unit and (len(whole) > 16 or (whole.startswith('0') and len(whole) > 1)):
        return digits(whole)
    return cardinal(whole)


def _number(m):
    unit = m['unit'] or ''
    after = m.string[m.end():m.end()+10]
    label = _LABELS.get(unit.lower(), unit)
    if (unit == '시' and after.startswith(('작', '험', '장', '청', '즌', '대')) or
            unit == '개' and after.startswith(('발', '선', '인', '편', '방')) or
            unit == '대' and re.match(r'\s*(?:청소년|남성|여성|초반|중반|후반|이상|이하)', after)):
        unit = ''
    def quantity(raw):
        number = _quantity(raw, unit, after)
        # Keep 백개 together for Pulip's tensification, but give 년/일 a
        # boundary so the last digit doesn't blend into the date suffix.
        join = label == '월' or (label == '개' and number.endswith(('백', '십')))
        return number + ('' if join or not label else ' ') + label

    spoken = quantity(m['first'])
    if m['last']:
        spoken += '에서 ' + quantity(m['last'])
    if m['sign']:
        spoken = '마이너스 ' + spoken
    if m['currency']:
        currency = _CURRENCY[m['currency']]
        if label != currency:
            spoken += ' ' + currency
    return spoken


def numbers(text):
    if not re.search('[0-9]', text):
        return text
    text = _DATE.sub(_date, text)
    text = _CODE.sub(lambda m: m[1] + digits(m[2]), text)
    text = _PHONE.sub(lambda m: ' '.join(digits(g) for g in m.groups() if g), text)
    text = _RATIO.sub(lambda m: cardinal(m[1]) + ' 대 ' + cardinal(m[2]), text)
    text = _VERSION.sub(lambda m: ('버전 ' if m[1] else '') +
                        ' 점 '.join(cardinal(n) for n in m[2].split('.')), text)
    text = _FRACTION.sub(lambda m: cardinal(m[2]) + ' 분의 ' + cardinal(m[1]), text)
    text = re.sub(r'(?<![0-9])([12])\s*\+\s*1(?![0-9])',
                  lambda m: ('원' if m[1] == '1' else '투') + ' 플러스 원', text)
    text = re.sub(r'(?<=[0-9])\s*\+\s*(?=[0-9])', ' 더하기 ', text)
    text = re.sub(r'(?<=[0-9])\s*×\s*(?=[0-9])', ' 곱하기 ', text)
    return _NUMBER.sub(_number, text)
