import unittest
from pathlib import Path
from deploy.aliyun.prepare_ip import render


class IPRehearsal(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.folder = Path(__file__).resolve().parents[1] / "deploy" / "aliyun"
        cls.source = (cls.folder / "release.py").read_bytes().replace(b"\r\n",b"\n")

    def test_public_channel_separate_from_internal(self):
        demo_ip = "1.1.1.1"
        code = render(self.source, demo_ip)
        ns = {"__name__": "review"}
        exec(code, ns)
        self.assertEqual(ns["valid_domain"](demo_ip), "https://" + demo_ip)
        with self.assertRaises(ns["Refused"]):
            ns["valid_domain"]("example.com")
        self.assertEqual(ns["PORT"], 18900)
        self.assertEqual(ns["DATA"].name, "yinhui-ip-rehearsal")
        self.assertEqual(ns["ACCOUNT"], "yinhui-ip-qa")
        self.assertEqual(ns["BASE"].name, "yinhui-ip-rehearsal")
        self.assertIn("--rehearsal-only --bind 127.0.0.1 --port 18900", ns["SYSTEMD"])
        self.assertNotIn("18899", ns["SYSTEMD"])
        self.assertIn("write_new(BASE / \"release.py\"", code)
        config = (self.folder / "ip.conf.template").read_text(encoding="utf-8").replace("@IP@", demo_ip)
        self.assertIn("proxy_pass http://127.0.0.1:18900;", config)
        self.assertIn("proxy_set_header X-Real-IP $remote_addr;", config)
        self.assertIn("proxy_set_header Upgrade $http_upgrade;", config)
        self.assertIn("if ($host != "+demo_ip+")", config)
        self.assertNotIn("18899", config)

    def test_no_implicit_private_ip_or_other_release(self):
        for address in ("localhost", "127.0.0.1", "10.0.0.8", "192.168.1.1", "example.test"):
            with self.assertRaises(ValueError):
                render(self.source, address)
        with self.assertRaises(ValueError):
            render(self.source + b" ", "1.1.1.1")
