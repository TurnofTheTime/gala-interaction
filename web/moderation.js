// Keep the moderator's viewport and the names/IDs under the cursor stable across live updates.
function moderationSummary() {
  const count = S.posts.filter(p => p.kind === "photo" && p.status === "pending").length;
  return btn("待审照片 " + count, "people", "review-inbox" + (count ? " waiting" : ""), "pending");
}

function openPeople(tab = "all") {
  filter = tab || "all";
  if (!dialog.open || !$("#moderation", dialog)) {
    modal("来宾与投稿", `<section id="moderation">
      <div id="review-controls" hidden></div>
      <div class="review-tabs" aria-label="查看投稿">
        ${[["pending","待审"],["photo","照片"],["wish","祝福"],["members","来宾"],["all","全部投稿"]]
          .map(([value,label]) => btn(label + "<span></span>", "people", "", value)).join("")}
      </div>
      <div class="review-tools"><input type="search" placeholder="搜索昵称或编号" aria-label="搜索昵称或编号" maxlength="32">
        ${file("photo", "活动组上传", "image/*")}
      </div>
      <div class="review-caption"><small aria-live="polite"></small>${btn("查看最新", "newestPost", "plain")}</div>
      <div class="review-list" role="region" aria-label="投稿与来宾列表" tabindex="0"></div>
    </section>`);
    $("#moderation input[type=search]").addEventListener("input", refreshPeople);
  }
  refreshPeople();
}

function reviewCard(item, members) {
  const detail = item.who ? pad(item.who) + " · " : "";
  if (members) {
    return `<b>${pad(item.id)} · ${h(item.name)}</b><small>${item.bot ? "虚拟" : "来宾"}</small>${
      item.ban ? btn("解除禁传", "unban", "", item.id) : ""}`;
  }
  const pic = item.kind === "photo";
  const image = pic ? `<button type="button" class="review-image" data-act="enlargePost" aria-expanded="false" aria-label="放大或缩小照片">
    <img loading="lazy" src="${asset(item.body)}" alt="投稿照片"></button>` : "";
  const buttons = !pic ? "" : item.status === "pending"
    ? btn("通过", "review", "lit", "approved:" + item.id) + btn("拒绝", "review", "", "rejected:" + item.id)
    : item.status === "approved" ? btn("撤下", "review", "", "removed:" + item.id) : "";
  return `${image}<div class="review-content">
    <div><b>${detail}${h(item.name)}</b><small>${statuses[item.status]}</small></div>
    ${pic ? '<div class="review-actions">' + buttons + '</div>' : '<span>' + h(item.body) + '</span>'}
  </div>`;
}

function refreshPeople() {
  const panel = $("#moderation", dialog);
  if (!dialog.open || !panel || !S?.people) return;
  const controls = $("#current-controls");
  const live = $("#review-controls", panel);
  live.hidden = !controls || controls.hidden;
  if (!live.hidden) replace(live, controls._html ?? controls.innerHTML);
  const list = $(".review-list", panel);
  const search = $("input[type=search]", panel);
  const changed = panel.dataset.tab !== filter;
  if (changed) {
    panel.dataset.tab = filter;
    search.value = "";
    list.replaceChildren();
    list.scrollTop = 0;
  }
  const query = search.value.trim().toLowerCase();
  const members = filter === "members";
  const pending = S.posts.filter(p => p.kind === "photo" && p.status === "pending");
  for (const tab of all(".review-tabs button", panel)) {
    const value = tab.dataset.v;
    tab.setAttribute("aria-pressed", String(value === filter));
    if (value === "pending") replace($("span", tab), " " + pending.length);
  }
  // A new upload goes to the end of the approval queue, never under the current button.
  const queue = filter === "pending" || filter === "photo";
  let items = members ? S.people : filter === "pending" ? pending :
    S.posts.filter(x => filter === "all" || x.kind === filter);
  if (queue) items.reverse();
  if (query) {
    items = items.filter(x => x.name.toLowerCase().includes(query) ||
      ((members || x.who) && pad(members ? x.id : x.who).includes(query)));
  }
  const count = items.length;
  const hint = members ? "位来宾" : "条记录";
  const rule = queue ? (S.photoAuto ? "本机自动审核，存疑请复核" : "人工复核，按上传顺序") :
    filter === "wish" ? (demo ? "模拟审核" : S.ai ? "自动审核" : "审核服务未配置") : "";
  replace($(".review-caption small", panel), count + " " + hint + (rule ? " · " + rule : ""));
  $(".review-caption button", panel).hidden = count < 2;
  if (!count) {
    const message = query ? "没有匹配的来宾或投稿" : filter === "pending" ? "暂无待审照片" : "当前暂无记录";
    if (list.textContent !== message) list.innerHTML = "<p>" + message + "</p>";
    return;
  }
  $("p", list)?.remove();
  const previous = new Map(Array.from(list.children, n => [n.dataset.id, n]));
  const scroll = list.scrollTop;
  const oldAnchor = scroll > 0 && Array.from(previous.values()).find(n => n.offsetTop + n.offsetHeight > scroll);
  const anchorOffset = oldAnchor ? oldAnchor.offsetTop - scroll : 0;
  let cursor = list.firstElementChild;
  for (const item of items) {
    const id = String(item.id);
    const row = previous.get(id) ?? document.createElement("div");
    if (!previous.has(id)) {
      row.className = "post";
      row.dataset.id = id;
    }
    previous.delete(id);
    replace(row, reviewCard(item, members));
    if (cursor !== row) list.insertBefore(row, cursor);
    cursor = row.nextElementSibling;
  }
  for (const row of previous.values()) row.remove();
  if (oldAnchor?.isConnected) list.scrollTop = oldAnchor.offsetTop - anchorOffset;
}

Object.assign(actions, {
  enlargePost: (_, el) => {
    el.setAttribute("aria-expanded", String(el.getAttribute("aria-expanded") !== "true"));
    el.scrollIntoView({block:"nearest"});
  },
  newestPost: () => {
    const list = $("#moderation .review-list");
    list.scrollTop = ["photo","pending","members"].includes(filter) ? list.scrollHeight : 0;
  },
});

// The operator sees the selected files before publishing. A guest upload can
// never enter this batch, even when it arrives between two operator uploads.
function previewWarmPhotos(files) {
  const urls = files.map(f=>URL.createObjectURL(f));
  modal("暖场照片",`<p>核对活动组的照片，移除不需要的图片。确认后将选中的照片加入轮播，来宾投稿仍单独审核。</p>
    <form id="warm-form" data-act="publishWarm">
      <div class="warm-gallery">${urls.map((src,i)=>`<figure data-index="${i}"><img src="${src}" alt="第 ${i+1} 张暖场照片">
        ${btn("移除","omitPhoto","plain")}<small></small></figure>`).join("")}</div>
      <p role="status"></p><button class="primary">确认并上墙（${files.length} 张）</button>
    </form>`);
  $("#warm-form").batch=files;
  dialog.addEventListener("close",()=>urls.forEach(url=>URL.revokeObjectURL(url)),{once:true});
  dialog.scrollTop=0;
}
Object.assign(actions,{
  omitPhoto:(_,button)=>{
    const form=button.form;
    button.closest("figure").remove();
    const count=all("figure",form).length;
    if(!count) return dialog.close();
    $("button.primary",form).textContent="确认并上墙（"+count+" 张）";
  },
  publishWarm:async(_,form)=>{
    const rows=all("figure",form);
    const status=$("[role=status]",form);
    const submit=$("button.primary",form);
    submit.disabled=true;
    const close=$(".close",dialog);
    close.disabled=true;
    const wait=e=>e.preventDefault();
    dialog.addEventListener("cancel",wait);
    let posted=0, queued=0, failed=0;
    try {
      for(const row of rows) $("button",row).disabled=true;
      for(const [i,row] of rows.entries()) {
        status.textContent=`正在上传第 ${i+1} / ${rows.length} 张`;
        const caption=$("small",row);
        try {
          const {key}=await api("upload&kind=photo",form.batch[+row.dataset.index]);
          await refresh(true);
          const post=S.posts.find(x=>!x.who && x.kind==="photo" && x.body===key);
          if (post?.status==="pending") await send("review",{id:post.id,status:"approved"});
          const approved=S.posts.some(x=>x.id===post?.id && x.status==="approved");
          if (approved) posted++;
          else queued++;
          caption.textContent=approved ? "已上墙" : "请在照片审核中核对";
        } catch(e) {
          failed++;
          caption.textContent=e.message || "上传失败";
        }
        $("button",row).remove();
      }
    } finally {
      dialog.removeEventListener("cancel",wait);
      close.disabled=false;
      submit.remove();
    }
    const text=`已上墙 ${posted} 张`+(queued ? `，待核对 ${queued} 张`:"")+(failed ? `，失败 ${failed} 张`:"");
    if (!failed && !queued) {dialog.close(); toast(text);}
    else {status.textContent=text; status.scrollIntoView({block:"nearest"});}
  },
});
