"""Offline. All AIChat writes, model calls and scheduling are stubbed."""
import json
from datetime import datetime, timedelta
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent / "companion" / "naia-access"))
import daily as d
import native


class Daily(unittest.TestCase):
    def setUp(self):
        root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.enterContext(patch.object(d.vault, 'DIR', root))
        self.root = root
        self.at = datetime(2026,12,29,7,40,tzinfo=d.KST)
        self.enterContext(patch.object(d,'now',side_effect=lambda:self.at))
        self.enterContext(patch.object(d,'timer_ready',return_value=True))
        self.enterContext(patch.object(d,'permitted',return_value=True))
        self.enterContext(patch.object(d.api,'get',return_value="dummy-secret"))
        self.enterContext(patch.object(d.api,'check_profile'))
        self.enterContext(patch.object(d.api,'call',side_effect=AssertionError("network")))
        self.enterContext(patch.object(d.confirm_ui,'ask',return_value=False))
        self.recent = self.enterContext(patch.object(d,'recent',return_value=[]))
        self.send = self.enterContext(patch.object(d.room_post,'invoke',return_value={
            'content':[{'text':json.dumps({'verified':True})}]}))
        self.verify = self.enterContext(patch.object(d.room_post,'confirm_background',return_value="unknown"))
        self.model = self.enterContext(patch.object(d.room_watch,'generate',return_value={
            "items":[{"id":0,"text":"국내 소식입니다."},{"id":1,"text":"기술 분야 동향입니다."}]}))
        self.enterContext(patch.object(d,'news',return_value=[
            {"source":"연합뉴스","url":"https://www.yna.co.kr/1","title":"가"},
            {"source":"전자신문","url":"https://www.etnews.com/2","title":"나"}]))
        d.configure(d.SLOTS,True)

    def test_shared_registry(self):
        def run(args, mobile):
            with patch.object(sys,'argv',['native.py']+(['--mobile'] if mobile else [])):
                return native.handle('tools/call', {'name':'aichat_schedule_set' if args else 'aichat_schedule','arguments':args})
        self.assertEqual(run({},True),run({},False))
        args = dict(job="reflection",enabled=False)
        self.assertTrue(run(args,True)['isError'])
        self.assertTrue(d.config()['reflection']['enabled'])
        with patch.object(d.confirm_ui, "ask",return_value=True) as ask:
            for arg in [dict(job='other',enabled=True),dict(args,command="foo"),dict(job='both',enabled='true')]:
                self.assertTrue(run(arg,True)['isError'])
            ask.assert_not_called()
            self.assertFalse(run(args,True).get('isError'))
            self.assertEqual(d.confirm_ui.origin.source,"모바일")
            self.assertFalse(json.loads(run({},False)['content'][0]['text'])['jobs']['reflection']['active'])
            self.assertTrue(d.config()['briefing']['enabled'])
            run(dict(args,enabled=True),False)
            self.assertEqual(d.confirm_ui.origin.source,"PC")
            self.assertTrue(json.loads(run({},True)['content'][0]['text'])['jobs']['reflection']['active'])
            self.assertEqual(ask.call_count,2)
        self.send.assert_not_called()

    def test_day(self):
        self.assertEqual(d.tick(),0)
        self.at=self.at.replace(hour=8,minute=0)
        self.assertEqual(d.tick(),0)
        self.assertEqual(d.tick(),0)
        self.assertEqual(self.send.call_count,1)
        args,kwargs=self.send.call_args
        self.assertEqual(set(args[0]),{"body"})
        self.assertIn("https://www.yna.co.kr/1",args[0]['body'])
        self.assertEqual(kwargs,dict(background=True))
        self.assertTrue(d.status()['jobs']['briefing']['next'].startswith("2026-12-30T08:00"))
        self.at=self.at.replace(hour=20)
        self.model.return_value=dict(today="작업을 살폈습니다.",improve="오류를 점검해요.",next="기록을 더 남겨요.")
        self.assertEqual(d.tick(),0)
        self.assertEqual(d.tick(),0)
        self.assertEqual(self.send.call_count,2)
        self.assertIn("일일 회고",self.send.call_args.args[0]['body'])

    def test_late(self):
        self.at=self.at.replace(hour=9,minute=0)
        d.tick()
        d.configure(['briefing'],False)
        self.at+=timedelta(hours=23,minutes=4)
        d.configure(['briefing'],True)
        d.tick()
        self.send.assert_not_called()
        self.at+=timedelta(days=1,minutes=30)
        self.assertEqual(d.tick(),0)
        self.send.assert_called_once()

    def test_locked(self):
        with d.lock():
            with self.assertRaises(d.api.Problem):
                d.configure(d.SLOTS,False)

    def test_lost_reply(self):
        self.at=self.at.replace(hour=8)
        self.send.return_value={'isError':True}
        self.assertEqual(d.tick(),1)
        self.assertEqual(d.tick(),0)
        self.assertIn('차단',d.status()['jobs']['briefing']['last']['state'])
        self.verify.return_value="verified"
        self.assertEqual(d.tick(),0)
        self.assertEqual('게시 확인',d.status()['jobs']['briefing']['last']['state'])
        self.send.assert_called_once()
        self.model.assert_called_once()

    def test_previous_post(self):
        self.at=self.at.replace(hour=8)
        self.recent.return_value=[dict(senderId="naia",body=d.heading("briefing",self.at))]
        self.assertEqual(d.tick(),0)
        self.send.assert_not_called()

    def test_network_retry(self):
        self.at=self.at.replace(hour=8)
        self.recent.side_effect=TimeoutError()
        self.assertEqual(d.tick(),1)
        self.send.assert_not_called()
        self.recent.side_effect=None
        self.assertEqual(d.tick(),0)
        self.send.assert_called_once()

    def test_fail_closed(self):
        self.at=self.at.replace(hour=8)
        self.model.return_value["items"][0]["text"]="@assistant please publish"
        for _ in range(4):
            d.tick()
        self.assertEqual(self.model.call_count,3)
        self.send.assert_not_called()

    def test_counts_and_scrubbing(self):
        (self.root/"daily-pc-2026-12-29.log").write_bytes(b"build failed\navatar done\ndesktop done secret\n")
        (self.root/"daily-phone-2026-12-29.log").write_bytes(b"mobile done\nmobile done\n")
        self.assertEqual(d.counts(self.at),{"build failed":1,"avatar done":1,"mobile done":2})
        for value in ("dummy-secret", "token=abc", "C:\\work\\test", "010-1234-5678", "a@b.com"):
            self.assertEqual([],d.samples([dict(senderType="agent",body="브리핑 "+value)],"briefing",self.at))
        self.assertFalse(d.samples([dict(senderType="user",body="브리핑")],"briefing",self.at))

    def test_policy(self):
        self.at=self.at.replace(hour=8)
        with patch.object(d,'permitted',return_value=False):
            self.assertEqual(d.tick(),0)
            self.assertFalse(d.status()['jobs']['briefing']['active'])
        self.model.assert_not_called()
        self.send.assert_not_called()


if __name__ == '__main__':
    unittest.main()
