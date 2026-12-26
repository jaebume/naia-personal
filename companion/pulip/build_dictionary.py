"""Build the bundled, read-only Korean pronunciation index. No user data."""
from pathlib import Path
import re
import sqlite3
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parent


def entries():
    for line in (ROOT / 'readings.txt').read_text('utf-8').splitlines():
        if not line or line.startswith('#'):
            continue
        aliases, spoken = line.split('=')
        if not re.fullmatch('[가-힣 ]{1,60}', spoken):
            raise ValueError(line)
        for term in aliases.lower().split():
            if not re.fullmatch(r'[a-z0-9가-힣.+-]{1,64}', term):
                raise ValueError(term)
            yield term, spoken


def build(target):
    with TemporaryDirectory(dir=target.parent) as tmp:
        path = Path(tmp) / target.name
        db = sqlite3.connect(path)
        try:
            db.execute('PRAGMA page_size=1024')
            db.execute('CREATE TABLE words(term TEXT PRIMARY KEY, spoken TEXT NOT NULL) WITHOUT ROWID')
            db.executemany('INSERT INTO words VALUES (?, ?)', sorted(entries()))
            db.commit()
            db.execute('VACUUM')
        finally:
            db.close()
        path.replace(target)


if __name__ == '__main__':
    build(ROOT / 'pronunciation.db')
