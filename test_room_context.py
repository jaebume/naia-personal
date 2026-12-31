"""Offline tests for AIChat room history, quotes and assistant isolation."""
from pathlib import Path
import sys
import json
import unittest
from unittest.mock import patch
from datetime import datetime
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parent/"companion"/"naia-access"))
import aichat as api
import daily
import native
import room_context as rc
import room_watch as watch

LINK="https://example.org/news/this-is-a-long-news-article-slug-followed-by-a-reference-and-example/"
KEY="synthetic-key-never-include"


def row(seq,body="글",**values):
    return dict(dict(id=f"item{seq}",roomSeq=str(seq),body=body,senderType="user",senderId="owner"),**values)


class Context(unittest.TestCase):
    def setUp(self):
        self.enterContext(patch.object(api,"ROOM","general"))
        self.enterContext(patch.object(api,"get",return_value=KEY))
        self.call=self.enterContext(patch.object(api,"call",side_effect=AssertionError("must be offline")))

    def test_keep_readable_article_slugs(self):
        for link in (LINK, LINK.replace("slug-","slug_"), "https://www.youtube.com/watch?v=123456789ab",
                     "https://example.org/article?idxno=218865"):
            self.assertEqual(watch.safe("글 "+link),"글 "+link)
        self.assertEqual(rc.clean("문장\u200b 끝",KEY),"문장 끝")

    def test_separate_url_credentials_from_body(self):
        for url in ("https://example.org/path?token=hideMe&id=381#hideMe",
                    "https://example.org/path?%61ccess_token=hideMe&id=381",
                    "https://example.org/path?id=381&sig=hideMe"):
            self.assertEqual(rc.clean("참고 "+url,KEY),"참고 https://example.org/path?id=381")
        self.assertEqual(rc.clean("참고 https://youtu.be/abc123?si=hideMe",KEY),"참고 https://youtu.be/abc123")
        for url in ("https://127.0.0.1/auth","https://example.ts.net/private","https://user:pw@example.org/x",
                    "https://example.org/reset/auth123","https://example.org/"+("a"*60),
                    "https://example.org/session%2Fabc","https://example.org/%74oken/value",
                    "https://example.org/%2574oken/value","https://example.org/%0afoo"):
            self.assertEqual(rc.public_link(url),"",url)
            self.assertNotIn(url,rc.clean("자료 "+url,KEY))

    def test_secret_and_non_text(self):
        self.assertFalse(rc.clean(KEY,KEY))
        for secret in ["Authorization: Bearer abc","password = private","token=abc","-----BEGIN PRIVATE KEY-----","x"*64]:
            self.assertFalse(watch.safe(secret))
        self.assertEqual(rc.clean("머리\ncookie: hidden\n마지막",KEY),"머리\n"+rc.HIDDEN+"\n마지막")
        self.assertFalse(rc.clean(None,KEY))
        self.assertNotIn("https://",rc.clip("앞말 "+LINK,24))

    def test_history_fixed_room_no_write(self):
        rows=[row(i,"가"*420,replyToId="item1" if i==2 else None) for i in range(1,101)]
        rooms={"agentId":"naia","rooms":[{"roomId":"general","latestSeq":"100"}]}
        batch={"roomId":"general","messages":rows}
        self.call.side_effect=[rooms,batch,rooms,batch]
        result=rc.history({"limit":100})
        self.assertEqual(len(result["messages"]),100)
        self.assertLessEqual(sum(len(m["body"]) for m in result["messages"]),16000)
        self.assertTrue(result["messages"][0]["truncated"])
        self.assertEqual(self.call.call_args_list[1].args,("/rooms/general/messages?afterSeq=0&limit=100",))
        full=rc.history({"limit":1,"throughSeq":2})["messages"]
        self.assertEqual(len(full),1)
        self.assertEqual(full[0]["replyToSeq"],1)
        self.assertEqual(len(full[0]["body"]),420)
        self.assertTrue(next(t for t in native.specs if t["name"]=="aichat_history")["annotations"]["readOnlyHint"])

    def test_no_other_room(self):
        for args in ({"room":"elsewhere"},{"limit":101},{"limit":0},{"limit":True},{"throughSeq":"1"},{"throughSeq":None}):
            with self.assertRaises(api.Problem):
                rc.history(args)
        self.call.assert_not_called()
        self.call.side_effect=[dict(roomId="other",messages=[]),dict(roomId="general",messages=[row(1,roomId="other")])]
        for _ in range(2):
            with self.assertRaises(api.Problem):
                rc.fetch(0)

    def test_quoted_task_and_no_followup(self):
        question="위 내용을 읽고 의견을 주세요"
        request=row(611,question,replyToId="item610",replyTo={"body":"preview"},addressedToMe=True)
        original=row(610,"앞글 "+LINK+" 유튜브 "+"예"*3500,attachments=[{"name":"private"}])
        rows=[row(609,"unrelated"),original,request,row(612,"future",replyToId="item610")]
        ref=rc.anchor({"trigger":{"messageId":"item611"},"recentMessages":rows})
        self.assertEqual(ref,dict(id="item611",seq=611,replyToId="item610"))
        for hint in (ref,{}):
            task={"active":True,"instruction":question,"jobId":"local","roomRef":hint}
            with patch.object(watch,"brain",return_value=("",[])) as brain,patch.object(watch,"rpc",side_effect=AssertionError):
                watch.directed({"mine":"local"},task,rows)
                payload=brain.call_args.args[0]
                self.assertEqual(payload["room"],[dict(seq=610,sender="user",relation="quoted",body=original["body"])])
                self.assertTrue(brain.call_args.args[1])
                self.assertNotIn("private",json.dumps(payload))

    def test_reference_chain_and_deleted(self):
        rows=[row(1,"first"),row(2,"second",replyToId="item1"),row(3,"ask",replyToId="item2",addressedToMe=True)]
        task=dict(instruction="ask",roomRef=rc.anchor({"trigger":rows[-1]}))
        self.assertEqual([m["seq"] for m in rc.directed(task,rows,KEY)],[2,1])
        rows[0]["deletedAt"]="gone"
        self.assertEqual([m["seq"] for m in rc.directed(task,rows,KEY)],[2])
        self.assertEqual(rc.directed({"instruction":"ask"},[row(1),row(2,"ask",addressedToMe=True),row(3,"ask",addressedToMe=True)],KEY),[])
        self.assertEqual(rc.directed({"instruction":"#2"},rows,KEY)[0]["seq"],2)

    def test_editorial_context(self):
        at=datetime(2026,12,29,8,tzinfo=daily.KST)
        rows=[row(i,"브리핑 "+LINK+" "+"가"*1800,senderType="agent",senderId=name,
                  createdAt="2026-12-29T07:45:00+09:00") for i,name in enumerate(("editor_a","editor_b"),1)]
        rows.extend([row(3,"브리핑 room owner"),row(4,"브리핑",senderType="agent",deletedAt="gone")])
        with patch.object(daily.sharing,"AGENTS",{"editor_a":"A","editor_b":"B"}):
            picked=daily.samples(rows,"briefing",at)
        self.assertEqual([m["seq"] for m in picked],[2,1])
        self.assertEqual({m["source"] for m in picked},{"peer-1","peer-2"})
        self.assertNotIn("editor_",json.dumps(picked))
        self.assertTrue(all(LINK in m["text"] and len(m["text"])>1600 for m in picked))

    def test_briefing_peer_budget(self):
        at=datetime(2026,12,29,8,tzinfo=daily.KST)
        agents={"editor_a":"A","editor_b":"B","editor_c":"C","naia":"self"}
        names=["editor_a","editor_b","editor_c","editor_c","naia","visitor",None]
        rows=[row(i,"브리핑 "+"새 소식 "*240,senderType="agent",senderId=name,
                  createdAt="2026-12-29T07:45:00+09:00") for i,name in enumerate(names,1)]
        rows.append(row(8,"브리핑 "+"x"*1200,senderType="agent",senderId="editor_a",
                        createdAt="2026-12-29T07:50:00+09:00"))
        with patch.object(daily.sharing,"AGENTS",agents):
            picked=daily.samples(rows,"briefing",at)
        self.assertEqual([m["seq"] for m in picked if "source" in m],[4,2])
        self.assertNotIn(8,[m["seq"] for m in picked])
        self.assertLessEqual(len(picked),6)
        self.assertTrue(all(len(m["text"])<=420 for m in picked if "source" not in m))
        self.assertNotIn("editor_",json.dumps(picked))

    def test_cli_effort_and_no_tools(self):
        fake=SimpleNamespace(returncode=0,stdout=b'{"type":"item.completed","item":{"type":"agent_message","text":"{}"}}\n{"type":"turn.completed"}')
        with patch.object(Path,"read_text",return_value='{"provider":"codex","model":"gpt-test"}'),patch.object(watch.subprocess,"run",return_value=fake) as run:
            self.assertEqual(watch.generate("mock",[]),{})
            flags=run.call_args.args[0]
            self.assertEqual(flags[flags.index("--effort")+1],"high")
            self.assertEqual(flags[flags.index("--web-search")+1],"disabled")
            self.assertIn("--no-subagents",flags)


if __name__=="__main__":
    unittest.main()
