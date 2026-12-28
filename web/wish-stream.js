// Independent horizontal tracks. Only messages crossing the stage own a DOM node.
(() => {
  const streams = new WeakMap();
  const rows = [
    { top: 0,     speed: 4.78, offset: 6 },
    { top: 6.15,  speed: 5.45, offset: 13 },
    { top: 12.35, speed: 4.95, offset: 1 },
    { top: 18.55, speed: 5.28, offset: 9 },
    { top: 24.75, speed: 4.70, offset: 14 },
  ];
  const sizes = [1.97, 2.26, 2.62, 1.89, 2.12, 2.56, 1.91, 2.28, 2.51, 1.92, 2.19, 2.58, 1.94];

  function card(post, row, serial) {
    const node = document.createElement("div");
    const size = sizes[serial * 7 % sizes.length];
    node.className = "wish-stream-item" + (size < 2 ? " warm" : size > 2.4 ? " bright" : "");
    node.dataset.post = post.id;
    node.style.top = "calc(" + row.top + "cqw * var(--lane-gap, 1))";
    node.style.fontSize = size + "cqw";
    const line = document.createElement("div");
    line.textContent = post.body;
    const author = document.createElement("div");
    author.className = "wish-stream-author";
    if (post.who) {
      const number = document.createElement("i");
      number.textContent = String(post.who).padStart(3, "0");
      author.append(number);
    }
    author.append(post.name);
    node.append(line, author);
    return node;
  }

  function create(rot) {
    const root = document.createElement("div");
    root.className = "wish-stream";
    rot.replaceChildren(root);
    // The stage's cached HTML may still refer to its previous two-message layout.
    rot._html = null;
    const active = new Map(), stage = rot.closest(".stage") || rot;
    let known = new Map(), waiting = [], replay = [], serial = 0, timer, paused = false;
    let extent = 0;
    const resize = new ResizeObserver(fill);
    resize.observe(root);

    // Watch direct removals along the mounting path, not every change inside
    // each card. Leaving the wall must also release paused animations.
    const removal = new MutationObserver(() => {
      if (root.isConnected && root.parentNode === rot) return;
      removal.disconnect();
      resize.disconnect();
      clearTimeout(timer);
      for (const {animation} of active.values()) {
        animation.onfinish = null;
        animation.cancel();
      }
      streams.delete(root);
    });
    for (let parent = rot; parent; parent = parent.parentElement) {
      removal.observe(parent, {childList: true});
    }

    function fit(node, unit) {
      // Leave a fully readable interval between the two edge fades, including
      // when the QR code reserves the middle of a narrow screen.
      const width = node.getBoundingClientRect().width / unit;
      const limit = extent * .84;
      if (width <= limit) return width;
      node.style.fontSize = parseFloat(node.style.fontSize) * limit / width + "cqw";
      return node.getBoundingClientRect().width / unit;
    }

    function enter(row, start, unit, step) {
      const first = waiting.length > 0;
      const id = (first ? waiting : replay).shift();
      const node = card(known.get(id), row, serial++);
      root.append(node);
      const width = fit(node, unit);
      const gap = 5.2 + (serial * 7 % 11) * .32;
      const space = Math.max(step, width + gap);
      const move = x => ({transform: "translate3d(" + x + "cqw,0,0)"});
      // All messages in a lane share exactly one velocity regardless of length.
      const animation = node.animate([move(start), move(-width - 1)], {
        duration: (start + width + 1) * 1000 / row.speed, easing: "linear", fill: "both",
      });
      if (paused) animation.pause();
      active.set(id, {row, node, animation, first, start, gap, space});
      animation.onfinish = () => {
        if (active.get(id)?.node !== node) return;
        node.remove();
        active.delete(id);
        replay.push(id);
        fill();
      };
      return start + space;
    }

    function fill() {
      clearTimeout(timer);
      if (!root.isConnected || !known.size) return;
      const unit = stage.getBoundingClientRect().width / 100;
      const width = root.getBoundingClientRect().width;
      if (!unit || !width) return;
      const narrower = width / unit < extent - .01;
      extent = width / unit;
      const lanes = known.size < 10 ? [rows[0], rows[2], rows[4]] : rows;
      const step = Math.min(48, extent * lanes.length / known.size);
      if (narrower) {
        // Preserve the position and clock of visible messages. Only requeue
        // those now wholly behind the QR column, ahead of later arrivals.
        const unseen = [], repeats = [];
        for (const [id, item] of active) {
          const {start, row, node, animation} = item;
          if (start - row.speed * animation.currentTime / 1000 >= extent) {
            animation.cancel();
            active.delete(id);
            node.remove();
            (item.first ? unseen : repeats).push(id);
          } else {
            item.space = Math.max(step, fit(node, unit) + item.gap);
          }
        }
        waiting = unseen.concat(waiting);
        replay = repeats.concat(replay);
      }
      if ((!waiting.length && !replay.length) || (paused && active.size)) return;
      const initial = !active.size;
      const edges = new Map(lanes.map(row => [row, initial ? row.offset * extent / 100 : -Infinity]));
      for (const {row, start, space, animation} of active.values()) {
        if (!edges.has(row)) continue;
        const x = start + space - row.speed * animation.currentTime / 1000;
        edges.set(row, Math.max(edges.get(row), x));
      }
      // Initially distribute several complete phrases across the whole stage.
      // Later arrivals always enter at the right edge, never over a visible phrase.
      let delay = Infinity;
      do {
        let added = false;
        for (const [row, edge] of edges) {
          if (!waiting.length && !replay.length) return;
          if (edge <= extent) {
            edges.set(row, enter(row, initial ? edge : extent, unit, step));
            added = true;
          } else {
            delay = Math.min(delay, (edge - extent) * 1000 / row.speed);
          }
        }
        if (!added) break;
      } while (waiting.length || replay.length);
      if (!paused && (waiting.length || replay.length)) timer = setTimeout(fill, delay + 8);
    }

    function sync(posts) {
      const hold = typeof held === "function" && held();
      const changed = paused !== hold;
      if (changed) {
        paused = hold;
        for (const {animation} of active.values()) {
          if (paused) animation.pause();
          else animation.play();
        }
      }
      const fresh = [], next = new Map();
      for (const {id, body, name, who} of posts) {
        if (next.has(id)) continue;
        const old = known.get(id);
        if (old && old.body === body && old.name === name && old.who === who) next.set(id, old);
        else {
          next.set(id, {id, body, name, who});
          fresh.push(id);
        }
      }
      if (fresh.length || known.size !== next.size) {
        for (const [id, {node, animation}] of active) {
          if (known.get(id) === next.get(id)) continue;
          animation.cancel();
          node.remove();
          active.delete(id);
        }
        // Server snapshots are newest first. Keep the existing first-play
        // queue in place even during a continuous burst of approvals.
        const retained = id => known.get(id) === next.get(id);
        waiting = waiting.filter(retained).concat(fresh.reverse());
        replay = replay.filter(retained);
        known = next;
        fill();
      } else if (changed) fill();
    }
    streams.set(root, sync);
    return sync;
  }

  window.syncWishStream = (rot, posts) => {
    const sync = streams.get(rot.firstElementChild) || create(rot);
    sync(posts);
  };
})();
