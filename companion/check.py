"""Windows offline checks, run with python -I -B check.py from a clean checkout."""
import ast
import shutil
import sys
import tempfile
from pathlib import Path

root = Path(__file__).resolve().parent

def check():
    for folder in ["naia-access", "whisper", "pulip", "mobile", "."]:
        for pattern in ("*.py", "*.pyw"):
            for file in (root/folder).glob(pattern):
                ast.parse(file.read_text(encoding="utf8"), filename=file.name)
    with tempfile.TemporaryDirectory(dir=root) as tmp:
        trial = Path(tmp)
        shutil.copyfile(root/'pulip/pronunciation.db', trial/'pronunciation.db')
        for folder in ("naia-access", "whisper", "pulip"):
            for file in (root/folder).glob("*.py"):
                shutil.copyfile(file, trial/file.name)
        sys.path.insert(0, str(trial))
        import aichat, approval_policy, broker, native, pronunciation, sharing, voice
        assert not aichat.HOST and not aichat.ROOM and not sharing.AGENTS
        assert not any(approval_policy.options().values())
        assert broker.checked("https://fixture.invalid/")[0] == "fixture.invalid"
        for url in ["http://fixture.invalid/", "https://localhost/", "file:///test"]:
            try:
                broker.checked(url)
            except ValueError:
                continue
            raise AssertionError("unsafe URL accepted")
        try:
            aichat.call("/profile")
        except aichat.Problem:
            pass
        else:
            raise AssertionError("unconfigured connector accepted")
        assert native.handle("tools/list", {})["tools"]
        import korean_reading
        try:
            assert pronunciation.prepare("18:00") == "오후 여섯 시"
            assert pronunciation.prepare("https://github.com/naia 100개") == "깃 허브 백개"
        finally:
            korean_reading.close_index()
        assert voice.encode(b"\x00\x02"*16000).startswith(b"RIFF")
    print("PASS syntax, defaults, URL validation, offline MCP schema, time reading and PCM encoding")

if __name__ == "__main__":
    check()
