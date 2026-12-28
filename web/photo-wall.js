// One turn every beat, with a short rest between groups of three.
// The console and projector use the same server clock and stable photo IDs.
(() => {
  const mod = (n, d) => (n % d + d) % d;
  function beat(time) {
    const ms = time % 4800;
    return 3 * Math.floor(time / 4800) + (ms >= 700) + (ms >= 1400);
  }

  // A print spread on a 32 × 18 baseline. The large squares and the tall
  // portrait have staggered edges so no single seam runs across the wall.
  // Each rectangle is [column, row, width, height]. Last one can hold the QR.
  const spreads = [
    [32, 18, 120, [
      [0,0,5,6], [5,0,4,4], [9,0,5,4], [14,0,6,5], [20,0,7,9], [27,0,5,4],
      [0,6,5,5], [5,4,9,9], [14,5,6,4], [27,4,5,4],
      [0,11,5,7], [14,9,4,4], [18,9,4,4], [22,9,5,5], [27,8,5,5],
      [5,13,6,5], [11,13,4,5], [15,13,7,5], [22,14,5,4], [27,13,5,5]
    ]],
    [24, 14, 160, [
      [0,0,5,6], [5,0,7,8], [12,0,6,5], [18,0,6,4],
      [0,6,5,4], [12,5,6,4], [18,4,6,4],
      [0,10,5,4], [5,8,7,6], [12,9,6,5], [18,8,6,6]
    ]],
    [16, 9, 160, [
      [0,0,6,6], [6,0,5,4], [11,0,5,5], [0,6,6,3], [6,4,5,5], [11,5,5,4]
    ]],
    [9, 5, 160, [[0,0,5,5], [5,0,4,3], [5,3,4,2]]],
    [7, 4, 160, [[0,0,3,4], [3,0,4,4]]],
    [1, 1, 160, [[0,0,1,1]]]
  ];

  // Only a foreground code parked in a lower corner owns a cell. The stage
  // positions all other codes independently of the layout and flip clock.
  function pinCorner(theme) {
    if (!S.qr || theme.qrLayer === "behind" || (theme.qrY ?? 100) !== 100) return null;
    const x = theme.qrX ?? (theme.corner === "left" ? 0 : 100);
    return x === 0 ? "left" : x === 100 ? "right" : null;
  }

  function plan(count, corner) {
    const size = corner ? Math.min(S.config.theme.size, 160) : 0;
    for (const [cols, rows, limit, cells] of spreads) {
      const pin = !!size && cols >= 16;
      const slots = cells.length - Number(pin);
      if (size <= limit && count >= slots && (count > slots || count <= 3))
        return {cols, rows, slots, pin, cells, corner};
    }
  }

  // CSS grid coordinates describe a landscape spread. Transpose the same
  // rectangles for a portrait display, including the reserved QR corner.
  function adapt(layout, ratio) {
    if (ratio < 1) {
      const {cols, rows, cells} = layout;
      layout = {...layout, cols:rows, rows:cols, cells:cells.map(([x,y,w,h]) => [y,x,h,w])};
    }
    return {...layout, ratio};
  }

  function place(el, layout, index) {
    const [x, y, w, h] = layout.cells[index];
    const left = layout.corner === "left" ? layout.cols - x - w : x;
    el.style.gridColumn = (left + 1) + " / span " + w;
    el.style.gridRow = (y + 1) + " / span " + h;
    el.ratio = layout.ratio * (w / layout.cols) / (h / layout.rows);
    el.style.setProperty("--wave", Math.round((left + w*.5) / layout.cols * 1050 + y / layout.rows * 170) + "ms");
    if (w * h >= 60) el.classList.add("feature");
  }

  function picture(post) {
    const image = new Image();
    image.alt = post.name + "的照片";
    image.dataset.post = post.id;
    image.decoding = "async";
    image.src = asset(post.body);
    return image;
  }

  const shape = image => image.naturalWidth / image.naturalHeight || 1;

  function frame(tile, image) {
    const side = document.createElement("div");
    side.className = "photo-face";
    side.append(image);
    // Keep wide group photos intact. Extend the edges with a soft backdrop
    // whenever a full bleed crop would remove a substantial part of the shot.
    function fit() {
      const ratio = shape(image);
      const scale = ratio / tile.ratio;
      if (scale > (ratio > 1.24 ? 1.09 : 1.44) || scale < (ratio < .8 ? .76 : .65)) {
        side.classList.add("fit");
        side.style.setProperty("--matte", "url(" + JSON.stringify(image.src) + ")");
      }
    }
    if (image.naturalWidth) fit();
    else image.addEventListener("load", fit, {once:true});
    return side;
  }

  function still(tile, photo) {
    tile.replaceChildren(frame(tile, photo));
    tile.classList.remove("turning");
    tile.dataset.post = photo.dataset.post;
  }

  function flip(tile, photo) {
    const mirror = document.createElement("div");
    mirror.className = "mirror";
    const front = tile.firstElementChild;
    front.setAttribute("aria-hidden", "true");
    mirror.append(front, frame(tile, photo));
    tile.append(mirror);
    tile.dataset.post = photo.dataset.post;
    tile.classList.add("turning");
    mirror.addEventListener("animationend", e => {
      if (e.target === mirror && mirror.parentElement === tile) still(tile, photo);
    });
  }

  // Unusual aspect ratios have first choice. On subsequent turns favour
  // older tiles and leave recently turned tiles alone.
  function choose(candidates, image, initial = false) {
    const ratio = shape(image);
    if (Math.abs(ratio - 1) < .12) return candidates[0];
    let best = candidates[0], min = Infinity;
    const limit = initial ? candidates.length : Math.max(1, Math.ceil(candidates.length * .78));
    for (let i = 0; i < limit; i++) {
      const tile = candidates[i];
      const loss = Math.abs(Math.log(ratio / tile.ratio)) + (initial ? 0 : i * .014);
      if (loss < min) { min = loss; best = tile; }
    }
    return best;
  }

  async function compose(wall) {
    const images = wall.order.map(tile => tile.querySelector("img"));
    await Promise.race([
      Promise.allSettled(images.map(img => img.decode())),
      new Promise(resolve => setTimeout(resolve, 1200))
    ]);
    if (!wall.grid.isConnected) return;
    // A withdrawal while images are decoding always takes precedence.
    if (images.every((img, i) => wall.order[i].dataset.post === img.dataset.post)) {
      const free = wall.order.slice();
      const unusual = img => Math.abs(Math.log(shape(img)));
      images.sort((a, b) => unusual(b) - unusual(a));
      for (const img of images) {
        const tile = choose(free, img, true);
        free.splice(free.indexOf(tile), 1);
        still(tile, img);
      }
    }
    images.forEach(img=>recordRatio(wall,img));
    wall.grid.classList.remove("developing");
    wall.ready = true;
  }

  function mount(root, list, layout, tick) {
    const stage = root.closest(".stage");
    const grid = document.createElement("div");
    root.classList.remove("wall-reflow");
    grid.className = "gallery developing";
    grid.dataset.layout = "classic";
    const {cols, rows, slots, pin} = layout;
    stage.style.setProperty("--photo-cols", cols);
    stage.style.setProperty("--photo-rows", rows);
    grid.classList.toggle("pinned", pin);
    const tiles = [];
    for (let i = 0; i < slots; i++) {
      const tile = document.createElement("div");
      tile.className = "photo-tile";
      place(tile, layout, i);
      grid.append(tile);
      tiles.push(tile);
    }
    if (pin) {
      const [, , qw, qh] = layout.cells[slots];
      stage.style.setProperty("--pin-width", 100 * qw / cols + "%");
      stage.style.setProperty("--pin-height", 100 * qh / rows + "%");
      stage.style.setProperty("--pin-left", layout.corner === "left" ? "0" : "auto");
      stage.style.setProperty("--pin-right", layout.corner === "right" ? "0" : "auto");
      const unit = Math.min(1, 1.778 / layout.ratio);
      const qrWidth = layout.ratio < 1 ? S.config.theme.size * .70 : S.config.theme.size * .107 * cols / qw;
      stage.style.setProperty("--photo-qr", qrWidth + "%");
      stage.style.setProperty("--photo-font", (layout.ratio < 1 ? 2.15 : 1.17 * unit) + "cqw");
      const space = document.createElement("div");
      space.className = "photo-space";
      place(space, layout, slots);
      grid.append(space);
    }
    // Walk across different rows and columns with a coprime stride.
    const gcd = (a, b) => b ? gcd(b, a % b) : a;
    let stride = Math.max(1, Math.round(slots * .4));
    while (gcd(slots, stride) !== 1) stride++;
    // Feature frames take turns at opposite ends of the sequence.
    const steps = slots === 19 ? [7, 14, 1, 17, 6, 3, 13, 10, 9, 4, 15, 11, 5, 0, 18, 8, 16, 2, 12] : null;
    const order = tiles.map((_, i) => tiles[steps ? steps[i] : (i * stride) % slots]);
    const ids = list.map(p => p.id).sort();
    const posts = new Map(list.map(p => [p.id, p]));
    const waiting = [];
    for (let i = 0; i < ids.length; i++) {
      const turn = tick - slots + 1 + i;
      const id = ids[mod(turn, ids.length)];
      if (i < slots) still(order[mod(turn, slots)], picture(posts.get(id)));
      else waiting.push(id);
    }
    root.replaceChildren(grid);
    const start = mod(tick + 1, slots);
    const wall = {grid, layout, nextReflow:now()+REFLOW_MS, unlock:now()+6000, checked:new Set(), recent:[], round:0, order:order.slice(start).concat(order.slice(0,start)), posts, waiting, tick, run:L.id, next:null, nextTurn:0};
    compose(wall);
    return wall;
  }

  function revise(root, wall, list) {
    const posts = new Map(list.map(p => [p.id, p]));
    const fresh = list.filter(p => !wall.posts.has(p.id)).map(p => p.id);
    wall.waiting = fresh.concat(wall.waiting.filter(id => posts.has(id)));
    wall.posts = posts;
    wall.recent = wall.recent.filter(r=>posts.has(r.id));
    if (wall.swap && [...wall.swap.ids].some(id=>!posts.has(id))) cancelReflow(root,wall);
    // Also remove a withdrawn front face immediately during a flip or pause.
    for (const tile of wall.order) {
      if (!posts.has(tile.dataset.post))
        still(tile, picture(posts.get(wall.waiting.shift())));
      else if (tile.classList.contains("turning") &&
               !posts.has(tile.querySelector("img").dataset.post))
        still(tile, tile.querySelector(".photo-face:last-child img"));
    }
  }

  function prepare(wall) {
    const id = wall.waiting[0];
    if (!id) { wall.next=null; return; }
    if (id === wall.next?.dataset.post) return;
    const img = wall.next = picture(wall.posts.get(id));
    img.started = now();
    // Keep the old face until the new one is decoded. A slow download
    // never creates a blank tile or blocks the rest of the queue.
    img.decode().then(() => { img.ready = true; recordRatio(wall,img); }, () => { img.failed = true; });
  }

  const REFLOW_MS = 180000;
  const extreme = ratio => ratio >= 2 || ratio <= .5;
  function recordRatio(wall, img) {
    const id = img.dataset.post;
    if (!wall.posts.has(id) || !img.naturalWidth || wall.checked.has(id)) return;
    wall.checked.add(id);
    wall.recent.push({id, ratio:shape(img)});
    if (wall.recent.length > 19) wall.recent.shift();
  }

  // Partition the exact grid in whole tracks. Evaluate possible cuts against
  // the dimensions of the actual photos. No pixels or identities are analysed.
  function arrange(base, photos, round) {
    const {cols, rows, slots, pin, ratio} = base;
    const qr = pin ? base.cells[slots] : null;
    const area = (cols * rows - (qr ? qr[2] * qr[3] : 0)) / slots;
    const unit = ratio * rows / cols;
    const aspect = r => unit * r[2] / r[3];
    const sorted = photos.slice().sort((a, b) => shape(a) - shape(b));
    const wide = sorted.filter(p => shape(p) >= 2).length;
    const tall = sorted.filter(p => shape(p) <= .5).length;
    const name = wide && tall && Math.min(wide,tall) >= Math.max(wide,tall) / 4
      ? "mixed" : wide || tall ? (wide > tall ? "wide" : "tall") : "classic";
    let seed = 7717 + round * 191;
    const random = () => ((seed = Math.imul(1664525, seed) + 1013904223 >>> 0) / 4294967296);
    let best = Infinity, chosen;
    function score(rects) {
      if (rects.length !== slots) return;
      const ranked = rects.slice().sort((a,b) => aspect(a) - aspect(b));
      let cost = 0;
      for (let i = 0; i < slots; i++) {
        const r = ranked[i];
        const scale = r[2] * r[3] / area;
        const miss = Math.abs(Math.log(aspect(r) / shape(sorted[i])));
        cost += miss + .19 * Math.abs(Math.log(scale)) + Math.max(0, .42 - scale) * 3;
        if (miss > .7) cost += .6 * (miss - .7);
      }
      if (cost < best) {
        best = cost;
        chosen = ranked;
      }
    }
    // Keep a safe fallback for small collections. For the main wall, try
    // alternating top and side strips around the stationary QR corner.
    if (slots < 5) score(base.cells.slice(0, slots));
    for (let attempt = 0; attempt < 180 && slots >= 5; attempt++) {
      const rects = [];
      function split(x, y, w, h, start, n) {
        if (n === 1) { rects.push([x,y,w,h]); return; }
        const k = Math.max(1, Math.min(n-1, Math.round(n * (.28 + random() * .44))));
        const goal = shape(sorted[start + Math.floor(n/2)]);
        let across = w * unit / h > goal * (.55 + random() * .95);
        if (w < 4) across = false;
        if (h < 4) across = true;
        const side = across ? w : h;
        if (side < 4) return;
        const size = Math.max(2, Math.min(side - 2, Math.round(side * (k / n + (random()-.5)*.19))));
        if (across) {
          split(x, y, size, h, start, k);
          split(x + size, y, w - size, h, start+k, n-k);
        } else {
          split(x, y, w, size, start, k);
          split(x, y + size, w, h - size, start+k, n-k);
        }
      }
      if (!qr) split(0,0,cols,rows,0,slots);
      else if (attempt % 2 === 0) {
        const n = Math.max(1, Math.min(slots-1, Math.round(qr[2] * qr[1] / area + random() - .5)));
        split(qr[0],0,qr[2],qr[1],0,n);
        split(0,0,qr[0],rows,n,slots-n);
      } else {
        const n = Math.max(1, Math.min(slots-1, Math.round(qr[0] * qr[3] / area + random() - .5)));
        split(0,0,cols,qr[1],0,slots-n);
        split(0,qr[1],qr[0],qr[3],slots-n,n);
      }
      score(rects);
    }
    if (!chosen) score(base.cells.slice(0,slots));
    return {name, sorted, layout:{...base, cells:qr ? [...chosen,qr] : chosen}};
  }

  function cancelReflow(root, wall) {
    wall.swap?.grid?.remove();
    root.classList.remove("wall-reflow");
    wall.grid.classList.remove("outgoing");
    wall.swap = null;
  }

  function planReflow(wall, early) {
    const first = early ? wall.recent.filter(x => extreme(x.ratio)).map(x => x.id) : [];
    const ids = [...new Set([...first, ...wall.waiting, ...wall.order.map(t => t.dataset.post)])]
      .filter(id => wall.posts.has(id)).slice(0, wall.order.length);
    const photos = ids.map(id => picture(wall.posts.get(id)));
    const swap = wall.swap = {photos, ids:new Set(ids), start:now(), reason:early ? "ratio" : "timer"};
    Promise.all(photos.map(img => img.decode())).then(
      () => { swap.ready = true; },
      () => { swap.failed = true; }
    );
  }

  function reveal(root, wall, swap) {
    const {layout, name, sorted} = arrange(wall.layout, swap.photos, wall.round+1);
    const grid = swap.grid = document.createElement("div");
    grid.className = "gallery incoming" + (layout.pin ? " pinned" : "");
    grid.dataset.layout = name;
    grid.dataset.reason = swap.reason;
    swap.order = sorted.map((img,i) => {
      const tile = document.createElement("div");
      tile.className = "photo-tile";
      place(tile,layout,i);
      const prior = wall.order.find(t=>t.dataset.post === img.dataset.post);
      if (prior) tile.style.setProperty("--wave",prior.style.getPropertyValue("--wave"));
      still(tile,img);
      grid.append(tile);
      return tile;
    });
    const code = wall.grid.querySelector(".photo-space");
    if (code) grid.append(code.cloneNode(true));
    swap.end = now() + (matchMedia("(prefers-reduced-motion: reduce)").matches ? 100 : 2400);
    root.classList.add("wall-reflow");
    wall.grid.classList.add("outgoing");
    root.append(grid);
  }

  function finishReflow(root, wall, swap, time) {
    const next = wall.waiting.concat(wall.order.map(t=>t.dataset.post));
    wall.waiting = next.filter(id=>!swap.ids.has(id) && wall.posts.has(id));
    wall.grid.remove();
    wall.grid = swap.grid;
    wall.grid.classList.remove("incoming");
    root.classList.remove("wall-reflow");
    // Ripple across the mosaic without leaving all the panorama cells last.
    const order = swap.order.slice();
    wall.order = [];
    while (order.length) wall.order.push(order.splice(Math.floor(order.length*.47),1)[0]);
    wall.next = null;
    wall.nextTurn = 0;
    wall.swap = null;
    wall.round++;
    wall.recent = [];
    swap.photos.forEach(img => wall.checked.add(img.dataset.post));
    wall.tick = beat(time);
    wall.nextReflow = time + REFLOW_MS;
    wall.unlock = time + 30000;
  }

  function reflow(root, wall) {
    const time = now();
    if (held()) {
      wall.frozenAt ??= L.pause || time;
      return true;
    }
    if (wall.frozenAt != null) {
      const gap = Math.max(0,time-wall.frozenAt);
      wall.nextReflow += gap;
      wall.unlock += gap;
      if (wall.brandAt != null) wall.brandAt += gap;
      if (wall.swap) {
        wall.swap.start += gap;
        if (wall.swap.end) wall.swap.end += gap;
      }
      wall.frozenAt = null;
    }
    if (!wall.ready || wall.posts.size < 2) return false;
    if (!wall.swap) {
      const early = time >= wall.unlock && wall.recent.filter(x => extreme(x.ratio)).length >= 5;
      if (!early && time < wall.nextReflow) return false;
      if (wall.retryAt > time) return false;
      planReflow(wall,early && time < wall.nextReflow);
    }
    const swap = wall.swap;
    if (swap.end) {
      if (time >= swap.end) finishReflow(root,wall,swap,time);
    } else if (swap.failed || (!swap.ready && time - swap.start > 4000)) {
      cancelReflow(root,wall);
      wall.retryAt = time + 8000;
      return false;
    } else if (swap.ready && !wall.grid.querySelector(".turning")) {
      reveal(root,wall,swap);
    }
    return true;
  }

  // Only the photo-wall corner rotates. Keep the current QR in the DOM,
  // including while its ticket refreshes. Never hide it for an unloaded logo.
  function syncBrand(root, wall) {
    const scan = root.closest(".stage")?.querySelector(".scan");
    if (!scan) return;
    const logo = scan.querySelector(".photo-brand img");
    if (!logo || !wall?.layout.pin) {
      scan.removeAttribute("data-brand");
      return;
    }
    const time = now();
    if (wall.brandAt == null) wall.brandAt = time + 40000;
    if (held()) return;
    if (wall.swap || time >= wall.brandAt + 5000) {
      if (time >= wall.brandAt) wall.brandAt = time + 40000;
      scan.removeAttribute("data-brand");
    } else if (time >= wall.brandAt && logo.complete && logo.naturalWidth) {
      scan.dataset.brand = "on";
    } else scan.removeAttribute("data-brand");
  }

  window.paintPhotoWall = root => {
    const tick = beat(L.pause || L.resume || now());
    const ratio = role === "screen" ? innerWidth / Math.max(1, innerHeight) : 16 / 9;
    const corner = pinCorner(S.config.theme);
    const config = [corner, corner && S.config.theme.size, ratio.toFixed(3)].join("/");
    let wall = root.wall;
    if (root.snapshot !== S.posts || root.config !== config || root.run !== L.id) {
      root.run = L.id;
      const list = S.posts.filter(p => p.kind === "photo" && p.status === "approved");
      if (!list.length) {
        if (wall || root.snapshot == null)
          root.innerHTML = "<h1>镜头里的年会</h1><p>期待你分享精彩瞬间</p>";
        root.snapshot = S.posts;
        root.config = config;
        root.classList.remove("wall-reflow");
        root.wall = null;
        syncBrand(root,null);
        return;
      }
      const layout = adapt(plan(list.length, corner), ratio);
      if (!wall || wall.run !== L.id || root.config !== config || wall.order.length !== layout.slots)
        root.wall = wall = mount(root, list, layout, tick);
      else revise(root, wall, list);
      root.config = config;
      root.snapshot = S.posts;
    }
    if (!wall) return;
    const moving = reflow(root, wall);
    syncBrand(root,wall);
    if (moving) return;
    if (tick > wall.tick && wall.ready && !held()) {
      wall.tick = tick;
      const next = wall.next;
      const tile = next && (wall.nextTurn >= wall.order.length ? wall.order[0] : choose(wall.order, next));
      if (next && next.dataset.post === wall.waiting[0] && !tile.classList.contains("turning")) {
        if (next.ready) {
          wall.waiting.shift();
          wall.waiting.push(tile.dataset.post);
          wall.nextTurn = tile === wall.order[0] ? 0 : (wall.nextTurn || 0) + 1;
          wall.order.splice(wall.order.indexOf(tile), 1);
          wall.order.push(tile);
          flip(tile, next);
          wall.next = null;
        } else if (next.failed || now() - next.started > 8000) {
          wall.waiting.push(wall.waiting.shift());
          wall.next = null;
        }
      }
    }
    prepare(wall);
  };
})();
