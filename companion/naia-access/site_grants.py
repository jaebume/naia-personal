"""One revocable, per-user grant per public HTTPS hostname. Never store a path or query."""
import hashlib,re
from urllib.parse import urlsplit
import vault

def origin(item):
    if item.get('Title')!='Chrome 페이지 열기':return None
    parts=item.get('Detail','').split('\n\n')
    if len(parts)!=3 or parts[0]!='나이아 전용 Chrome에서 이 공개 페이지를 열까요?':return None
    url=parts[1]
    if re.search(r'[\x00-\x20\x7f\\]',url):return None
    try:
        parsed=urlsplit(url)
        host=parsed.hostname or ''
        if parsed.scheme!='https' or parsed.netloc!=host or not re.fullmatch(r'(?=.{1,253}$)([a-z0-9][a-z0-9-]{0,62}\.)+[a-z]{2,62}',host):return None
        if host.endswith(('.internal','.local','.lan','.ts.net','.localhost','.home.arpa')):return None
        return 'https://'+host
    except ValueError:return None
def file_for(site):
    return 'origin-'+hashlib.sha256(site.encode('ascii')).hexdigest()+'.bin'
def allowed(site):
    if not site:return False
    try:return vault.get(file_for(site))=={'read':site}
    except Exception:return False
def requires_review(site):
    if not site:return True
    return (vault.DIR/file_for(site)).exists() and not allowed(site)
def remember(site):
    if not site or origin({'Title':'Chrome 페이지 열기','Detail':'나이아 전용 Chrome에서 이 공개 페이지를 열까요?\n\n'+site+'/\n\n-'})!=site:raise ValueError('origin')
    vault.put(file_for(site),{'read':site})
    if not allowed(site):raise OSError('save')
def sites():
    saved=[]
    for p in vault.DIR.glob('origin-*.bin'):
        try:
            site=vault.get(p.name)['read']
            if file_for(site)==p.name and allowed(site):saved.append(site)
        except Exception:pass
    return sorted(saved)
def forget(site):
    if allowed(site):vault.put(file_for(site),{'review':site})
