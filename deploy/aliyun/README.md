# 看见彼此 · 年会 · 阿里云 ECS 网页彩排站

适用于现有 Linux ECS、systemd 和宝塔 Nginx。此包只开放 H5 彩排，关闭正式场、小程序接口、真实发放和在线 AI 调用。公众号网页授权默认关闭。来宾扫大屏动态码进入，祝福使用模拟规则，照片需管理员审核。请用测试昵称和无敏感内容的图片。

## 部署前

- 指定一个空闲子域名。下文的 gala-test.example.com 只是示例。核对该域名、实例、公网 IP、资源余量，以及[阿里云建站要求](https://help.aliyun.com/zh/ecs/user-guide/build-a-website/)。检查备案和接入状态。
- 仅为测试子域名新增解析，保留主站、www 及其他现有记录。核对 A 记录指向 ECS 的公网 IPv4。如已有 AAAA 记录，也需验证 IPv6 通路。
- 需要有效 HTTPS 证书与公网 TCP 443。按证书签发或跳转需要配置 80。应用只监听 127.0.0.1:18899，不对公网开放。SSH 和面板限授权来源。参见[阿里云安全组说明](https://help.aliyun.com/zh/ecs/user-guide/start-using-security-groups)。
- 首选 CPython 3.11 包含 venv、ensurepip、SQLite 和 SSL，使用系统级可执行文件。离线依赖包面向 Linux x86_64、glibc ≥ 2.28 和 CPython 3.11。其他架构和 Python 版本用 online 包，预先确认依赖的二进制轮子可获得。不要用位于个人主目录中的 Python 安装系统服务。

## 首次安装

将部署包通过受信的服务器管理通道上传到管理员专用目录，例如 /root。不要上传到网站目录。在空目录解压，只选一个包。命令以离线依赖包为例。先核对交付包的 SHA-256，再运行预检。

```bash
cd /root
sha256sum yinhui-ecs-rehearsal-cp311-x86_64.tar.gz
mkdir -m 700 yinhui-release && cd yinhui-release
tar -xzf ../yinhui-ecs-rehearsal-cp311-x86_64.tar.gz
cd yinhui-ecs-rehearsal
bash deploy/aliyun/install.sh --check gala-test.example.com
```

确认同机网站的备份和资源余量后，在同一目录以管理员身份执行下列命令。可在两条脚本命令前分别设置 GALA_PYTHON=/实际路径/python3.11。若已有相同路径、用户、端口或服务，安装器会退出，禁止直接覆盖。

```bash
bash deploy/aliyun/install.sh --install gala-test.example.com
systemctl status yinhui-rehearsal --no-pager
curl -fsS http://127.0.0.1:18899/api/health
```

安装器只创建年会应用、yinhui-qa 服务账户、私有数据目录和 systemd 单进程服务，不改主站、Nginx、DNS 或安全组。随机密码保存在仅 root 可读的 /etc/yinhui-rehearsal.env。管理员请在私密终端本地查看，账号为 admin。不要在聊天、截图、日志或安装包中分享密码。安装中断时检查已有文件和 journalctl -u yinhui-rehearsal，勿盲目清理重装。

## 宝塔反向代理

在宝塔中新建仅绑定测试子域名的独立空站点，配置该子域名的有效证书及 HTTPS。不要编辑公司主站或全局配置。先备份这个新站的配置。在其 HTTPS server 块内引入以下文件，替换仅该子站原有的 location /，避免冲突。保留证书校验路径。测试站的访问日志应避免记录含签到票据的查询串。

```nginx
include /opt/yinhui-rehearsal/site.inc;
```

片段覆盖 /host、/mobile、/screen、/enter、/ui 和 /api，保留同源手机预览，单独处理 [WebSocket 升级](https://nginx.org/en/docs/http/websocket.html)，不做缓存。明文请求默认拒绝，可在该站单独配置 HTTPS 跳转。上线前核对 Nginx 配置测试通过，再平滑重载并复查公司主站。若使用 Apache 或其他面板代理配置，请先改用对应平台的配置方式。

## 给已上线的独立 IP 彩排站加一个域名

独立 IP 发行版保留原 `GALA_ORIGIN`，可在同一个服务的环境文件中另加一行 `GALA_PUBLIC_ORIGIN=https://event.example.com`。只接受一个小写 HTTPS 域名，不带路径、端口或末尾斜杠。没有配置时保持原行为。该选项对内部彩排和正式场无效。

新建单独的 Nginx 站点，使用该域名自己的证书，不设为默认站。上游为 IP 发行版的 `127.0.0.1:18900`，将 Host 固定为配置的域名，保留浏览器的 Origin、WebSocket 升级、上传上限及禁用缓存的设置。原 IP 入口不动。两个入口共用数据，登录 Cookie 分开。大屏从哪个入口打开，动态签到码就使用哪个入口。

发布包含双入口支持的版本后，分别检查两个地址的健康状态、登录、大屏和签到码。回退至尚未支持附加域名的版本前，先停用新增入口，使用原 IP。不要将旧版的域名登录失败误判为密码错误。

## 公众号网页授权联测（可选）

先核对公众号后台的网页授权域名已保存、账号有 `snsapi_userinfo` 权限。仅域名校验文件可访问还不足以证明授权成功。开关和公众号凭据只放在服务端私有环境文件中，禁止写入仓库、命令记录、发布包或小程序。凭据泄露时先在微信后台更换，并协调其他使用该凭据的服务同步更新。

双入口站点只有在 `GALA_REHEARSAL_WX=1`、`BANQUET_WX_HOST` 为 `GALA_PUBLIC_ORIGIN` 对应的裸域名、且 `BANQUET_WX_APPID` 和 `BANQUET_WX_SECRET` 已配置时才开放公众号授权。纯 IP 入口仍可手填。通过已配置域名打开大屏，在微信里重新扫码，点「使用微信资料」。联测会处理真实微信身份，向测试人说明用途。登录回跳检查昵称可编辑、头像可移除、同一微信再次授权能恢复原编号。拒绝授权时彩排允许手填，手填身份与微信身份分开。关闭开关并重启可停用网页授权，已保存的签到记录仍保留。此开关不启用微信支付。

公网 IP 双入口站的管理员可在可信的服务器 root 终端运行下面的命令。确认域名后，按提示隐藏输入公众号 AppID 和新 AppSecret。不要用支付密钥，不要把凭据附在命令后面。配置保留在发布目录外，普通版本更新不会覆盖。请等彩排空闲后操作，启用时服务会短暂重启。

```bash
python3 -I -B /opt/yinhui-ip-rehearsal/current/deploy/aliyun/enable_wechat.py
```

脚本只检查服务及网页授权入口。请再用微信扫域名大屏的新码，确认实际资料能回填。此前在同一域名手填签到的来宾可以在入场票下方点「绑定微信资料」，预览后选择微信昵称或原昵称。绑定保留编号和记录，已有另一张票的微信不会自动合并。

## 验收与回退

```bash
/opt/yinhui-rehearsal/venv/bin/python /opt/yinhui-rehearsal/tools/check_cloud.py https://gala-test.example.com --login
```

可从另一台带项目依赖的电脑运行同一个脚本。默认检查证书、站点资源、正式入口拒绝和 WSS 首帧。--login 在非回显终端读取密码并核对安全 Cookie、彩排地址及注销，不启动环节。服务器本机通过不代表外网可达。

1. 电脑访问 https://gala-test.example.com/host，登录并开启大屏。核对正式模式不可见。大屏链接含授权，仅供现场使用。
2. 用微信扫码，另一台手机切换为流量扫码。使用不同测试昵称签到，核对顺序编号、祝福滚动和大屏人数。不要把 /mobile 当成签到入口。
3. 先试一轮模拟红包，对照大屏与手机倒计时。测试暂停恢复、锁屏重连、结束与直接切换、抽奖和答题，再试少量照片。人数和图片量按资源余量逐步扩大。
4. 到空闲状态再导出测试档案。先不要重置，确认账目后按约定处理数据。停用时在宝塔关闭本测试子站或恢复它的配置，然后运行 `systemctl disable --now yinhui-rehearsal`。保留 /var/lib/yinhui-rehearsal 及凭据，核对主站仍正常。
