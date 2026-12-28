import getpass
import io
import os
from pathlib import Path
import secrets
import tempfile
import unittest
from unittest.mock import Mock, patch

from deploy.aliyun import enable_wechat as setup


class WechatSetup(unittest.TestCase):
    def setUp(self):
        folder = self.enterContext(tempfile.TemporaryDirectory())
        self.env = Path(folder) / "test.env"
        self.old = (b"GALA_PUBLIC_ORIGIN=https://party.example.org\nGALA_USER=admin\n"
                    b"GALA_REHEARSAL_WX=0\nBANQUET_WX_SECRET=unused\n")
        self.env.write_bytes(self.old)
        self.site = Mock(ENV=self.env, PORT=18900)
        self.site.inspect_site.return_value = ("ip-origin", "version", None)
        self.site.system_value.return_value = "active"
        self.appid, self.secret = "wx" + secrets.token_hex(8), secrets.token_hex(16)
        self.confirm = self.enterContext(patch("builtins.input", return_value="YES"))
        self.read = self.enterContext(patch.object(getpass, "getpass", side_effect=[self.appid, self.secret]))
        self.output = self.enterContext(patch("sys.stdout", new_callable=io.StringIO))
        self.conn = self.enterContext(patch("http.client.HTTPConnection")).return_value
        self.response = self.conn.getresponse.return_value
        self.response.status = 302
        self.response.getheader.return_value = "/mobile?env=rehearsal"

    def test_enable(self):
        setup.enable(self.site)
        lines = self.env.read_text().splitlines()
        self.assertEqual(len(lines), 6)
        fields = dict(line.split("=", 1) for line in lines)
        self.assertEqual(fields["GALA_USER"], "admin")
        self.assertEqual(fields["GALA_REHEARSAL_WX"], "1")
        self.assertEqual(fields["BANQUET_WX_HOST"], "party.example.org")
        self.assertEqual(fields["BANQUET_WX_APPID"], self.appid)
        self.assertEqual(fields["BANQUET_WX_SECRET"], self.secret)
        self.assertNotIn(self.secret, self.output.getvalue())
        self.assertNotIn(self.appid, self.output.getvalue())
        if os.name == "posix":
            self.assertEqual(self.env.stat().st_mode & 0o777, 0o600)
        self.site.start_and_check.assert_called_once_with("ip-origin", "version")
        self.conn.request.assert_called_once_with("GET", "/wx/begin?env=rehearsal",
                                                  headers={"Host": "party.example.org"})

    def test_bad_redirect_restores_original(self):
        self.response.getheader.return_value = "https://example.org/"
        with self.assertRaisesRegex(setup.Refused, "已恢复"):
            setup.enable(self.site)
        self.assertEqual(self.env.read_bytes(), self.old)
        self.assertEqual(self.site.start_and_check.call_count, 2)
        self.assertEqual(list(self.env.parent.iterdir()), [self.env])

    def test_failed_start_restores_original(self):
        self.site.start_and_check.side_effect = [RuntimeError(self.secret), None]
        with self.assertRaisesRegex(setup.Refused, "已恢复") as caught:
            setup.enable(self.site)
        self.assertEqual(self.env.read_bytes(), self.old)
        self.assertNotIn(self.secret, str(caught.exception) + self.output.getvalue())

    def test_refuse_echo_or_invalid_secret(self):
        for value in (getpass.GetPassWarning(), self.secret + "\nOTHER=1"):
            self.read.side_effect = [self.appid, value]
            with self.assertRaises(setup.Refused):
                setup.enable(self.site)
        self.site.ctl.assert_not_called()
        self.assertEqual(self.env.read_bytes(), self.old)

    def test_cancel_or_started_during_prompt(self):
        self.confirm.return_value = "no"
        with self.assertRaises(setup.Refused):
            setup.enable(self.site)
        self.read.assert_not_called()
        self.confirm.return_value = "YES"
        self.site.check_idle.side_effect = [None, setup.Refused()]
        with self.assertRaises(setup.Refused):
            setup.enable(self.site)
        self.site.ctl.assert_not_called()

    def test_no_argument_or_pipe(self):
        for args in (["setup", self.secret], ["setup"]):
            with patch("sys.argv", args), patch("sys.stdin", io.StringIO()), self.assertRaises(setup.Refused):
                setup.main()
        self.read.assert_not_called()

    def test_require_one_https_domain(self):
        for data in (b"", self.old * 2, b"GALA_PUBLIC_ORIGIN=https://example.org:443",
                     b"GALA_PUBLIC_ORIGIN=http://example.org", b"GALA_PUBLIC_ORIGIN=https://192.0.2.1"):
            with self.assertRaises(setup.Refused):
                setup.public_host(data)
