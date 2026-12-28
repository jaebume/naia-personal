"""Offline checks for public collection. No account, storage or network access."""
from pathlib import Path
import sys
import time
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent / "companion" / "naia-access"))
import approval_policy as policy


def decision(source, url):
    return policy.decide({
        "Source": source, "Title": "Chrome 페이지 열기", "Until": time.time()*1000+5000,
        "Detail": "나이아 전용 Chrome에서 이 공개 페이지를 열까요?\n\n"+url+"\n\n자료 조회",
    })


class Collection(unittest.TestCase):
    def setUp(self):
        self.prefs = dict.fromkeys(policy.FLAGS, False)
        self.prefs["publicRead"] = True
        self.enterContext(patch.object(policy, "options", return_value=self.prefs))
        self.enterContext(patch.object(policy.site_grants, "allowed", return_value=False))
        self.review = self.enterContext(patch.object(policy.site_grants, "requires_review", return_value=False))

    def test_read(self):
        for source in ("PC", "모바일"):
            for url in (
                "https://www.aitimes.com/news/articleView.html?idxno=218865",
                "https://n.news.naver.com/mnews/article/001/0012345678?sid=105",
                "https://news.naver.com/article/001/0012345678",
                "https://v.daum.net/v/20261225124301234",
                "https://www.google.com/search?q=꽃&num=10&start=20",
                "https://search.naver.com/search.naver?query=인공지능",
                "https://docs.example.org/문서/検索?category=소식&pageIndex=2",
                "https://example.net/board?bo_table=notice&wr_id=715",
                "https://example.com/news?from=2026-01-01&to=2026-01-15&utm_source=feed",
                "https://another.example.org/list?searchKeyword=기술&pageSize=50&offset=50",
            ):
                with self.subTest(url=url, source=source):
                    self.assertEqual(decision(source, url), "publicRead")

    def test_risky_or_ambiguous(self):
        for source in ("PC", "모바일"):
            for value in (
                "example.org/login", "example.org/account", "example.org/checkout",
                "example.org/files/file.exe", "example.org/submit?articleId=123",
                "example.org/news?idxno=23&token=test", "example.org/news?idxno=23&action=remove",
                "example.org/news?idxno=123&idxNo=456", "example.org/news?idxno=123%26a%3Db",
                "example.org/?category=01012345678", "example.org/news?idxno=0123456789",
                "example.org/news?category=foo&next=https%3A%2F%2Fexample.com",
                "news.naver.com.example.org/article/123/0101234567",
                "n.news.naver.com/article/123/0012345678?q=01012345678",
                "example.org/news?query=010-1234-5678", "example.org/?q=token",
                "localhost/", "192.168.1.1/", "example.ts.net/", "example.internal/",
            ):
                with self.subTest(value=value, source=source):
                    self.assertIn(decision(source, "https://"+value), ("ask", "review"))

    def test_opt_out(self):
        url = "https://example.org/news?idxno=25"
        self.assertEqual(decision("other", url), "ask")
        self.review.return_value = True
        self.assertEqual(decision("PC", url), "ask")
        self.review.return_value = False
        self.prefs["publicRead"] = False
        self.assertEqual(decision("모바일", url), "ask")


if __name__ == "__main__":
    unittest.main()
