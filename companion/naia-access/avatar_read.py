"""House worker tools. No generic proxy, shared tab reads, chat history or writes."""
import json
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import native

TOOLS = [
    dict(name="read_public_web", description="사용자가 요청한 공개 HTTPS 페이지를 나이아 전용 Chrome으로 열어 본문과 링크를 읽습니다. 터미널의 인터넷 연결과 별개입니다.",
         inputSchema=dict(type="object", properties={"url": dict(type="string")}, required=["url"], additionalProperties=False)),
    dict(name="aichat_status", description="AIChat에 나이아 계정으로 인증되는지만 확인합니다. 메시지 조회·게시 기능이 없습니다.",
         inputSchema=dict(type="object", properties={}, additionalProperties=False)),
]


def read(name, args):
    if not isinstance(args, dict):
        return native.error("잘못된 조회 요청입니다.")
    if name == "aichat_status" and not args:
        action, params = "aichat_profile", {}
    elif name == "read_public_web" and set(args) == {"url"} and isinstance(args["url"], str):
        url = args["url"]
        if not url.startswith("https://") or len(url) > 1200:
            return native.error("공개 HTTPS 주소가 필요합니다.")
        action, params = "chrome_open", {"url": url}
    else:
        return native.error("허용되지 않은 조회입니다.")
    # A single broker operation includes the result. Never consult the
    # shared tab afterwards, even if another avatar opens a different page.
    for wait in (0, .4, .9, 1.8, 3.5):
        if wait:
            time.sleep(wait)
        result = native.relay(action, params)
        text = result["content"][0]["text"]
        if not result.get("isError"):
            break
        if not text.startswith("같은 종류의 도구가 이미 실행 중입니다."):
            return native.error(text[:180] if action == "chrome_open" else "AIChat 인증 상태 확인 실패")
    else:
        return native.error("다른 조회가 진행 중입니다. 잠시 후 다시 확인하세요.")
    data = json.loads(text)
    if name == "aichat_status":
        if data.get("agentId") != "naia" or data.get("ok") is not True:
            return native.error("AIChat 인증 상태 확인 실패")
        out = {"service": "AIChat", "authenticated": True}
    else:
        out = {k: data[k] for k in ("origin", "status", "title", "text", "more", "links", "notice") if k in data}
    return {"content": [{"type": "text", "text": json.dumps(out, ensure_ascii=False)}]}


def handle(method, params):
    if method == "initialize":
        return dict(protocolVersion=params.get("protocolVersion", "2025-06-18"),
                    capabilities={"tools": {}}, serverInfo=dict(name="naia_read", version="1.0.0"))
    if method == "tools/list":
        return {"tools": TOOLS}
    if method == "ping":
        return {}
    if method == "tools/call":
        return read(params.get("name"), params.get("arguments", {}))
    raise KeyError(method)


if __name__ == "__main__":
    for line in sys.stdin:
        if len(line) > 16384:
            break
        req = json.loads(line)
        if "id" not in req:
            continue
        try:
            reply = {"result": handle(req.get("method"), req.get("params", {}))}
        except KeyError:
            reply = {"error": {"code": -32601, "message": "Unknown method"}}
        except Exception:
            reply = {"result": native.error("나이아 읽기 연결을 확인하세요.")}
        print(json.dumps({"jsonrpc": "2.0", "id": req["id"], **reply}, ensure_ascii=False), flush=True)
