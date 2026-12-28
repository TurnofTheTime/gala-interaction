"""H5 nickname and identity from verified WeChat OAuth. No payout."""

import json
import os
import re
import secrets
from threading import Lock
from time import monotonic
from urllib.parse import urlencode
from urllib.request import HTTPRedirectHandler, build_opener


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def wechat_get(endpoint, **params):
    url = "https://api.weixin.qq.com/sns/" + endpoint + "?" + urlencode(params)
    with build_opener(NoRedirect).open(url, timeout=4) as resp:
        result = json.loads(resp.read(65536).decode("utf-8"))
    if not isinstance(result, dict) or result.get("errcode"):
        raise ValueError("微信资料暂不可用")
    return result


class WechatNames:
    @classmethod
    def configured(cls):
        host = os.getenv("BANQUET_WX_HOST", "").strip().lower()
        appid = os.getenv("BANQUET_WX_APPID", "").strip()
        secret = os.getenv("BANQUET_WX_SECRET", "").strip()
        if not (host and appid and secret):
            return None
        if not re.fullmatch(r"(?:[a-z0-9-]+\.)+[a-z]{2,}", host) or host.endswith(
            ".localhost"
        ):
            raise ValueError("BANQUET_WX_HOST 应为已备案的网页授权域名，不含协议和路径")
        return cls(host, appid, secret)

    def __init__(self, host, appid, secret):
        self.host = host
        self.origin = "https://" + host
        self.appid = appid
        self.secret = secret
        self.lock = Lock()
        self.pending = {}
        self.suggestions = {}
        self.generation = 0

    def clear(self):
        with self.lock:
            self.generation += 1
            self.pending.clear()
            self.suggestions.clear()

    def clean(self):
        now = monotonic()
        for cache in (self.pending, self.suggestions):
            for key in [k for k, v in cache.items() if v[0] <= now]:
                del cache[key]

    def begin(self, env, key):
        state = secrets.token_hex(24)
        with self.lock:
            self.clean()
            if len(self.pending) >= 4096:
                return "/mobile?env=" + env + "&wx=manual"
            self.pending[state] = (monotonic() + 300, env, key)
        args = urlencode(
            dict(
                appid=self.appid,
                redirect_uri=self.origin + "/wx/callback?env=" + env,
                response_type="code",
                scope="snsapi_userinfo",
                state=state,
            )
        )
        return (
            "https://open.weixin.qq.com/connect/oauth2/authorize?"
            + args
            + "#wechat_redirect"
        )

    def finish(self, env, key, state, code):
        with self.lock:
            self.clean()
            record = self.pending.get(state)
            if not record or record[1:] != (env, key):
                return False
            del self.pending[state]
            generation = self.generation
        if not code or len(code) > 512:
            return False
        try:
            token = wechat_get(
                "oauth2/access_token",
                appid=self.appid,
                secret=self.secret,
                code=code,
                grant_type="authorization_code",
            )
            if "snsapi_userinfo" not in token["scope"].split(","):
                return False
            profile = wechat_get(
                "userinfo",
                access_token=token["access_token"],
                openid=token["openid"],
                lang="zh_CN",
            )
            name = profile["nickname"]
            if (
                profile["openid"] != token["openid"]
                or not isinstance(name, str)
                or not name.strip()
            ):
                return False
        except (OSError, KeyError, TypeError, ValueError, AttributeError):
            return False
        with self.lock:
            if generation != self.generation:
                return False
            self.suggestions[env, key] = (
                monotonic() + 600,
                name.strip(),
                token["openid"],
            )
        return True

    def suggestion(self, env, key):
        with self.lock:
            record = self.suggestions.get((env, key))
            if not record or record[0] <= monotonic():
                self.suggestions.pop((env, key), None)
                return ""
            return record[1:]

    def forget(self, env, key):
        with self.lock:
            self.suggestions.pop((env, key), None)
