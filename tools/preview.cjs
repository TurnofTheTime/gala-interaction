// Generate the side-by-side preview from actual disposable browser runs.
const { chromium } = require("playwright");
const fs = require("node:fs");
(async () => {
  const browser = await chromium.launch({channel:process.env.CHANNEL || "msedge", headless:true});
  try {
    const page = await browser.newPage({viewport:{width:1200,height:980}});
    const previews = [
      ["来宾端预览", [["invite","扫码签到"],["arrival","领取入场票"],["souvenir","保存纪念票根"]]],
      ["来宾互动预览", [["home","签到迎宾"],["rain","红包雨"],["quiz","竞速答题"]]],
    ];
    for (const [name, group] of previews) {
      const cards=group.map(([key,title],i)=>`<section>
        <b><i>0${i+1}</i>${title}</b>
        <img src="data:image/png;base64,${fs.readFileSync('.qa/'+key+'.png').toString('base64')}"></section>`).join("");
      await page.setContent(`<!doctype html><meta charset="utf-8"><style>
        *{box-sizing:border-box}
        body{margin:0;background:#211310;color:#ffe5b8;font-family:"Microsoft YaHei",sans-serif;padding:36px 44px}
        header{font:700 32px/44px "SimSun",serif;display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #d09e5f42;padding-bottom:18px}
        span{font:400 18px/1.8 "Microsoft YaHei",sans-serif;color:#dfb996}
        main{display:flex;gap:28px}section{width:352px}
        b{display:block;font-size:21px;line-height:32px;margin:26px 0 14px;color:#ffe8c0}
        i{font:italic 25px Georgia;color:#e7b075;margin-right:15px}
        img{width:352px;display:block;border-radius:18px;border:1px solid #b87848}
      </style><header>看见彼此　<span>年会晚宴　/　来宾手机　·　本地彩排 0.11</span></header><main>${cards}</main>`);
      await page.screenshot({path:name+".png"});
    }
    for (const [src,dest] of [["scan-host","管理台预览"],["scan-wall","大屏预览"],["scan-controller","签到码控制预览"],["ticket","纪念票根样张"]])
      fs.copyFileSync(".qa/"+src+".png",dest+".png");
  } finally {await browser.close()}
})();
