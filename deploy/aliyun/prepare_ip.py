"""Generate an isolated, fixed-address deployment manager for H5 tests only."""
from ipaddress import IPv4Address
import hashlib
import os
from pathlib import Path
import sys


def render(source: bytes, address: str) -> str:
    ip = IPv4Address(address)
    if not ip.is_global or str(ip) != address:
        raise ValueError("Expected the assigned public IPv4 address")
    if hashlib.sha256(source).hexdigest() != '2755c159e462fd9004d336d3061b3aea5374827bf0e065cc9a2bae599ce6f26f':
        raise ValueError("Unexpected version of the release manager")
    result = source.decode().replace("yinhui-rehearsal", "yinhui-ip-rehearsal").replace("yinhui-qa", "yinhui-ip-qa")
    # Do not change the manifest or the baseline site.inc check. The live
    # Nginx file is separate, with its own port, log policy and IP certificate.
    result = result.replace("PORT = 18899", "PORT = 18900").replace("--port 18899", "--port 18900")
    original = result[result.index("def valid_domain("):result.index("def manifest(")]
    result = result.replace(original, f'''def valid_domain(domain):
    require(domain == "{ip}", "This manager is for the assigned rehearsal IP only")
    return "https://" + domain


''')
    result = result.replace('    args = parser.parse_args()', '''    args = parser.parse_args()
    require(not args.internal, "Internal rehearsal uses its own manager")''')
    result = result.replace('(BASE / "release.py").symlink_to("current/deploy/aliyun/release.py")',
                            'write_new(BASE / "release.py", Path(__file__).read_bytes(), 0o700)')
    compile(result, "ip-release.py", "exec")
    return result


if __name__ == "__main__":
    source = Path("/opt/yinhui-rehearsal/release.py").read_bytes()
    content = render(source, sys.argv[1]).encode()
    path = Path("/root/gala-ip-release.py")
    if path.exists():
        if path.is_symlink() or path.read_bytes() != content:
            raise SystemExit("Existing file differs")
    else:
        with os.fdopen(os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o700), "wb") as f:
            f.write(content)
    print("Manager checksum", hashlib.sha256(content).hexdigest())
