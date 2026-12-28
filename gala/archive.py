from io import BytesIO
from datetime import datetime, timezone, timedelta
from zipfile import ZipFile, ZIP_DEFLATED
from openpyxl import Workbook, load_workbook
from .config import check
from .engine import pack
from .program import drawing_groups


def date(t):
    return datetime.fromtimestamp(t / 1000, timezone(timedelta(hours=8))).strftime(
        "%Y-%m-%d %H:%M:%S"
    )


def book(rows):
    wb = Workbook()
    sheet = wb.active
    for row in rows:
        sheet.append(list(row))
        for cell in sheet[sheet.max_row]:
            if cell.data_type == "f":
                cell.data_type = "s"
    sheet.freeze_panes = "A2"
    target = BytesIO()
    wb.save(target)
    return target.getvalue()


def questions(raw):
    with ZipFile(BytesIO(raw)) as z:
        check(sum(x.file_size for x in z.infolist()) <= 8_000_000, "Excel 解压后过大")
    sheet = load_workbook(BytesIO(raw), read_only=True, data_only=True).active
    result = []
    for n, row in enumerate(sheet.iter_rows(min_row=2, max_col=7, values_only=True), 2):
        if all(x is None for x in row):
            continue
        t, *opts, key, note = row
        key = str(key).strip().upper()
        opts = [str(x).strip() if x is not None else "" for x in opts]
        while opts and not opts[-1]:
            opts.pop()
        check(
            len(result) < 100
            and key in list("ABCD")
            and t is not None and str(t).strip()
            and len(opts) >= 2 and all(opts)
            and "ABCD".index(key) < len(opts),
            f"请检查第 {n} 行",
        )
        result.append(
            dict(
                text=str(t),
                options=opts,
                correct="ABCD".index(key),
                note="" if note is None else str(note),
            )
        )
    return result


def archive(room):
    data = BytesIO()
    people = room.members()
    with ZipFile(data, "w", ZIP_DEFLATED) as z:

        def table(title, head, rows):
            z.writestr(title + ".xlsx", book([head.split(), *rows]))

        table(
            "01-签到",
            "编号 昵称 签到时间 虚拟来宾",
            (
                (i, n, date(t), bot)
                for i, n, t, bot in room.sql(
                    "select id,name,joined,bot from people where env=?"
                )
            ),
        )
        table(
            "02-祝福",
            "编号 祝福 状态 时间",
            (
                (i, b, s, date(t))
                for i, b, s, t in room.sql(
                    "select who,body,status,created from posts where env=? and kind='wish'"
                )
            ),
        )
        table(
            "03-抽奖",
            "轮次 奖项 编号 昵称 结束时间",
            (
                (n, h["name"], i, people[i], date(h["finished"]))
                for n, h in enumerate(drawing_groups(room), 1)
                for i in h["shown"]
            ),
        )
        table(
            "04-红包明细",
            "轮次 编号 金额分 抢取时间 发放状态",
            (
                (r, i, v, date(t), "模拟未出款")
                for r, i, v, t in room.sql(
                    "select run,who,amount,created from ledger where env=?"
                )
            ),
        )
        table(
            "04-红包汇总",
            "轮次 轮次标识 预算分 已分分 余额分",
            (
                (r["number"], r["id"], r["budget"], r["budget"] - r["left"], r["left"])
                for r in room.history("rain")
            ),
        )
        table(
            "05-答题",
            "轮次 编号 分数 名次 奖品",
            (
                (
                    n,
                    x["id"],
                    x["score"],
                    x["rank"] if x["score"] else "未上榜",
                    r["prize"]
                    if x["score"] and x["rank"] <= r["places"] and not r["aborted"]
                    else "",
                )
                for n, r in enumerate(room.history("quiz"), 1)
                for x in r.get("board", [])
            ),
        )
        photos = []
        for i, p in room.sql(
            "select who,body from posts where env=? and kind='photo' and status='approved'"
        ):
            photos.append([i, p + ".jpg"])
            z.writestr(
                "photos/" + p + ".jpg",
                room.one("select body from assets where env=? and id=?", p)[0],
            )
        table("06-照片", "上传者 文件", photos)
        table(
            "07-统计",
            "场次 来宾 投稿 抽奖 红包 答题",
            [
                [
                    room.env,
                    len(people),
                    room.one("select count(*) from posts where env=?")[0],
                    len(drawing_groups(room)), len(room.history("rain")), len(room.history("quiz")),
                ]
            ],
        )
        z.writestr("08-配置.json", pack(room.cfg))
    return data.getvalue()
