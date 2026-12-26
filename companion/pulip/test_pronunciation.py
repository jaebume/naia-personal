"""Offline speech regressions. No model, microphone or private files needed."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import sqlite3
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent))
import build_dictionary
import korean_reading as ko
from pronunciation import prepare


class Readings(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.lexicon = Path(tmp.name) / 'private.txt'

    def check(self, examples):
        for original, expected in examples.items():
            with self.subTest(original=original):
                self.assertEqual(prepare(original, self.lexicon), expected)

    def test_sites(self):
        self.check({
            'https://www.naver.com에서 검색': '네이버에서 검색',
            'HTTPS://id:pw@github.com:443/x?q=test#abc.': '깃 허브.',
            'github.com과 www.google.co.kr은': '깃 허브와 구글은',
            '주소는 https://naver.com입니다.': '주소는 네이버입니다.',
            'news.naver.com에서 m.youtube.com으로': '네이버 뉴스에서 유튜브로',
            'example.com/path?id=3': '이그잼플닷컴',
            '[설명서](https://github.com/org/a?x=abc)를 봐요.': '설명서를 봐요.',
            'https://youtu.be/clip?x=abc': '유튜브',
            '11st.co.kr': '십일번가',
            'data.json sample.txt': 'data.json sample.txt',
        })

    def test_korean_and_names(self):
        self.check({
            'CoPiLoT과 Wi-Fi로 SQLite 연결': '코파일럿과 와이파이로 에스큐엘 라이트 연결',
            '서울역에서 꽃잎이 담요에': '서울력에서 꼰닢이 담뇨에',
            '읽기와 사용법을 알려줘': '일끼와 사용뻡을 알려줘',
            'NaiaX myGitHubTest 방법론': 'NaiaX myGitHubTest 방법론',
            'Naia PulipTTS Node.js': '나이아 풀잎 티티에스 노드 제이에스',
            '3D 4K 5G 5g 4.5g': '쓰리디 포케이 파이브지 오 그램 사 점 오 그램',
            'MP3와 GPT-4o': '엠피쓰리와 지피티 포오',
        })

    def test_quantities(self):
        self.check({
            '0 10 100 1000 10000 100000000': '영 십 백 천 만 일억',
            '1,234,567원입니다.': '백이십삼만 사천오백육십칠 원입니다.',
            '₩12,500, $3.05': '만 이천오백 원, 삼 점 영오 달러',
            '3개월 3개 20개 21명 100개 120개': '삼 개월 세 개 스무 개 스물한 명 백개 백이십개',
            '3개국 2번 출구 2번 반복': '삼 개국 이 번 출구 두 번 반복',
            '3~5개, 1~2시간': '세 개에서 다섯 개, 한 시간에서 두 시간',
            '3.5kg 16GB 512MB 12.05% -3℃': '삼 점 오 킬로그램 십육 기가바이트 오백십이 메가바이트 십이 점 영오 퍼센트 마이너스 삼 도',
            '1/3 2+3 2×3 1+1': '삼 분의 일 이 더하기 삼 이 곱하기 삼 원 플러스 원',
            '01012345678 02-123-4567': '공일공 일이삼사 오육칠팔 공이 일이삼 사오육칠',
            '인증번호는 123456, 00123': '인증번호는 일이삼사오육, 공공일이삼',
            '버전 0.2.3': '버전 영 점 이 점 삼',
        })

    def test_dates_and_clocks(self):
        self.check({
            '2026-06-15 14:30': '이천이십육 년 유월 십오 일 오후 두 시 삼십 분',
            '2026/10/03, 2024.02.29': '이천이십육 년 시월 삼 일, 이천이십사 년 이월 이십구 일',
            '6월 10월 3시 5분 10초': '유월 시월 세 시 오 분 십 초',
            '18:00~19:30': '오후 여섯 시부터 일곱 시 삼십 분까지',
            '비율은 16:9, 24시간': '비율은 십육 대 구, 스물네 시간',
            '지금은 십팔:공공입니다.': '지금은 오후 여섯 시입니다.',
            '00:00, 12:00': '자정, 정오',
        })

    def test_overrides_reload(self):
        self.lexicon.write_text('GitHub=깃허브\n18:00=저녁 여섯 시\nnaver.com=검색 포털\n', 'utf-8-sig')
        self.check({'GitHub와 18:00': '깃허브와 저녁 여섯 시', 'https://naver.com': '검색 포털'})
        self.lexicon.write_text('GitHub=코드 저장소\n', 'utf-8')
        self.check({'GITHUB': '코드 저장소'})
        for data in [b'\xff', b'x'*65537]:
            self.lexicon.write_bytes(data)
            self.check({'GitHub 100개': '깃 허브 백개'})

    def test_index(self):
        db = ko._index(ko.DB)
        self.assertEqual(db.execute('PRAGMA integrity_check').fetchone(), ('ok',))
        self.assertEqual(db.execute('SELECT * FROM words ORDER BY term').fetchall(),
                         sorted(build_dictionary.entries()))
        self.assertLessEqual(ko.DB.stat().st_size, 32 * 1024)
        with self.assertRaises(sqlite3.OperationalError):
            db.execute('CREATE TABLE unexpected(x)')
        with ThreadPoolExecutor(4) as pool:
            self.assertEqual(list(pool.map(ko.lookup, ['naia']*30)), ['나이아']*30)

    def test_unavailable_db(self):
        ko.close_index()
        path = self.lexicon.with_suffix('.db')
        with patch.object(ko, 'DB', path):
            for corrupt in (False, True):
                if corrupt:
                    path.write_bytes(b'broken')
                self.lexicon.write_text('Test=테스트', 'utf-8')
                self.check({'Test 18:00 3개': '테스트 오후 여섯 시 세 개'})
                self.assertEqual(path.exists(), corrupt)
                ko.close_index()


if __name__ == '__main__':
    unittest.main()
