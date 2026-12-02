// The chart's layout, in the old desktop's shape (ELK layered, left to right,
// orthogonal lines): each connected group of nodes is layered by its waits,
// ordered to keep lines from crossing and placed so a node sits level with
// what it connects to; groups are packed in rows near a 1.6 aspect ratio, so
// a handful of unlinked cards stack. Pure geometry, in points.

const NODE_GAP = 18;
const LAYER_GAP = 64;
const COMPONENT_GAP = 36;
const PAD = 30;
const DUMMY_H = 8;
const FRAME_PAD = { top: 40, side: 14, bottom: 14 };

// Splits nodes into connected components, each in the order its first node came.
function components(ids, edges) {
  const parent = new Map(ids.map((id) => [id, id]));
  const find = (x) => {
    while (parent.get(x) !== x) {
      parent.set(x, parent.get(parent.get(x)));
      x = parent.get(x);
    }
    return x;
  };
  for (const e of edges) parent.set(find(e.from), find(e.to));
  const groups = new Map();
  for (const id of ids) {
    const r = find(id);
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r).push(id);
  }
  return [...groups.values()];
}

// Lays out one connected component: layers by longest path over its waits
// (a wait that closes a cycle is turned round for this), dummy nodes where a
// line skips layers, barycentre sweeps for the order, then a few passes that
// pull each node level with its neighbours.
function layoutComponent(ids, edges, size) {
  const index = new Map(ids.map((id, i) => [id, i]));
  const out = new Map(ids.map((id) => [id, []]));
  for (const e of edges) out.get(e.from).push(e.to);
  // Back edges found by a depth-first walk in model order are reversed.
  const state = new Map();
  const back = new Set();
  for (const root of ids) {
    if (state.has(root)) continue;
    const stack = [{ id: root, i: 0 }];
    state.set(root, 1);
    while (stack.length) {
      const f = stack[stack.length - 1];
      const next = out.get(f.id);
      if (f.i < next.length) {
        const to = next[f.i++];
        if (state.get(to) === 1) back.add(`${f.id}\u0000${to}`);
        else if (!state.has(to)) {
          state.set(to, 1);
          stack.push({ id: to, i: 0 });
        }
        continue;
      }
      state.set(f.id, 2);
      stack.pop();
    }
  }
  const dag = edges.map((e) => (back.has(`${e.from}\u0000${e.to}`) ? { ...e, from: e.to, to: e.from, reversed: true } : e));
  const preds = new Map(ids.map((id) => [id, []]));
  for (const e of dag) preds.get(e.to).push(e.from);
  const layer = new Map();
  const visit = (id, guard) => {
    if (layer.has(id)) return layer.get(id);
    if (guard.has(id)) return 0;
    guard.add(id);
    let l = 0;
    for (const p of preds.get(id)) l = Math.max(l, visit(p, guard) + 1);
    layer.set(id, l);
    return l;
  };
  for (const id of ids) visit(id, new Set());

  // Nodes per layer, with dummies for lines that skip layers.
  const layers = [];
  const put = (l, n) => {
    while (layers.length <= l) layers.push([]);
    layers[l].push(n);
  };
  const nodes = new Map();
  for (const id of ids) {
    const n = { id, w: size.get(id).w, h: size.get(id).h, layer: layer.get(id), order: index.get(id), real: true };
    nodes.set(id, n);
    put(n.layer, n);
  }
  const chains = [];
  const links = [];
  for (const e of dag) {
    const a = layer.get(e.from);
    const b = layer.get(e.to);
    let prev = e.from;
    const via = [];
    for (let l = a + 1; l < b; l++) {
      const d = { id: `${e.id}#${l}`, w: 0, h: DUMMY_H, layer: l, order: nodes.get(e.from).order, real: false };
      nodes.set(d.id, d);
      put(l, d);
      links.push([prev, d.id]);
      via.push(d.id);
      prev = d.id;
    }
    links.push([prev, e.to]);
    chains.push({ edge: e, via });
  }
  const up = new Map([...nodes.keys()].map((id) => [id, []]));
  const down = new Map([...nodes.keys()].map((id) => [id, []]));
  for (const [a, b] of links) {
    down.get(a).push(b);
    up.get(b).push(a);
  }

  // Order: model order first, then barycentre sweeps down and up.
  for (const L of layers) L.sort((a, b) => a.order - b.order);
  const pos = new Map();
  const reindex = () => layers.forEach((L) => L.forEach((n, i) => pos.set(n.id, i)));
  reindex();
  for (let pass = 0; pass < 6; pass++) {
    const downward = pass % 2 === 0;
    const seq = downward ? layers.slice(1) : layers.slice(0, -1).reverse();
    for (const L of seq) {
      const bary = (n) => {
        const ns = (downward ? up : down).get(n.id);
        return ns.length ? ns.reduce((s, m) => s + pos.get(m), 0) / ns.length : pos.get(n.id);
      };
      const keyed = L.map((n) => [bary(n), pos.get(n.id), n]);
      keyed.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
      L.splice(0, L.length, ...keyed.map((k) => k[2]));
      L.forEach((n, i) => pos.set(n.id, i));
    }
  }

  // Vertical places: stacked, then pulled level with neighbours, keeping order and gaps.
  const y = new Map();
  for (const L of layers) {
    let at = 0;
    for (const n of L) {
      y.set(n.id, at);
      at += n.h + NODE_GAP;
    }
  }
  const centre = (id) => y.get(id) + nodes.get(id).h / 2;
  for (let pass = 0; pass < 10; pass++) {
    const seq = pass % 2 === 0 ? layers : [...layers].reverse();
    for (const L of seq) {
      const want = L.map((n) => {
        const ns = [...up.get(n.id), ...down.get(n.id)];
        return ns.length ? ns.reduce((s, m) => s + centre(m), 0) / ns.length - n.h / 2 : y.get(n.id);
      });
      // Forward then backward, so the layer keeps its order and gaps around its wishes.
      const placed = want.slice();
      for (let i = 1; i < L.length; i++) placed[i] = Math.max(placed[i], placed[i - 1] + L[i - 1].h + NODE_GAP);
      for (let i = L.length - 2; i >= 0; i--) placed[i] = Math.min(placed[i], placed[i + 1] - L[i].h - NODE_GAP);
      for (let i = 1; i < L.length; i++) placed[i] = Math.max(placed[i], placed[i - 1] + L[i - 1].h + NODE_GAP);
      L.forEach((n, i) => y.set(n.id, placed[i]));
    }
  }
  // Straighten one-to-one links: a node whose only neighbour on the left
  // leads only to it sits exactly level with it when its layer has room.
  for (let pass = 0; pass < 3; pass++) for (let li = 1; li < layers.length; li++) {
    const L = layers[li];
    L.forEach((n, i) => {
      const ins = up.get(n.id);
      if (ins.length !== 1 || down.get(ins[0]).length !== 1) return;
      const want = centre(ins[0]) - n.h / 2;
      const above = L[i - 1];
      const below = L[i + 1];
      if (above && want < y.get(above.id) + above.h + NODE_GAP) return;
      if (below && want + n.h + NODE_GAP > y.get(below.id)) return;
      y.set(n.id, want);
    });
  }
  const top = Math.min(...[...y.values()]);
  const widths = layers.map((L) => Math.max(0, ...L.map((n) => n.w)));
  const xs = [];
  let at = 0;
  for (const w of widths) {
    xs.push(at);
    at += w + LAYER_GAP;
  }
  const placed = new Map();
  let height = 0;
  for (const n of nodes.values()) {
    const box = { id: n.id, x: xs[n.layer], y: y.get(n.id) - top, w: n.real ? n.w : widths[n.layer], h: n.h, real: n.real };
    placed.set(n.id, box);
    if (n.real) height = Math.max(height, box.y + box.h);
  }
  return { placed, chains, width: Math.max(0, at - LAYER_GAP), height, layerX: xs, layerW: widths };
}

// Spreads a node's lines along its side, ordered by where the other end sits.
function ports(edges, boxes) {
  const outs = new Map();
  const ins = new Map();
  for (const e of edges) {
    if (!outs.has(e.from)) outs.set(e.from, []);
    if (!ins.has(e.to)) ins.set(e.to, []);
    outs.get(e.from).push(e);
    ins.get(e.to).push(e);
  }
  const at = new Map();
  const spread = (map, side, other) => {
    for (const [id, list] of map) {
      const b = boxes.get(id);
      list.sort((p, q) => boxes.get(p[other]).y - boxes.get(q[other]).y);
      list.forEach((e, i) => at.set(`${e.id}:${side}`, b.y + (b.h * (i + 1)) / (list.length + 1)));
    }
  };
  spread(outs, "out", "to");
  spread(ins, "in", "from");
  return at;
}

// The orthogonal line for one wait, through its dummies when it skips layers;
// a wait running backwards (round a cycle) loops out right, under both ends
// and back in from the left.
function route(e, boxes, port, via, gapX) {
  const a = boxes.get(e.from);
  const b = boxes.get(e.to);
  const y1 = port.get(`${e.id}:out`);
  const y2 = port.get(`${e.id}:in`);
  const x1 = a.x + a.w;
  const x2 = b.x;
  if (x2 <= x1 + 8) {
    const under = Math.max(a.y + a.h, b.y + b.h) + 16;
    return [
      { x: x1, y: y1 },
      { x: x1 + 16, y: y1 },
      { x: x1 + 16, y: under },
      { x: x2 - 16, y: under },
      { x: x2 - 16, y: y2 },
      { x: x2, y: y2 },
    ];
  }
  const pts = [{ x: x1, y: y1 }];
  let y = y1;
  let x = x1;
  for (const d of via) {
    const mid = d.x - gapX / 2;
    pts.push({ x: mid, y }, { x: mid, y: d.y + d.h / 2 });
    y = d.y + d.h / 2;
    x = d.x + d.w;
  }
  const mid = Math.max(x + 8, x2 - Math.min(gapX / 2, (x2 - x) / 2));
  pts.push({ x: mid, y }, { x: mid, y: y2 }, { x: x2, y: y2 });
  return simplify(pts);
}

// Drops repeated points and the middle of three in a straight run.
function simplify(pts) {
  const out = [];
  for (const p of pts) {
    const last = out[out.length - 1];
    if (last && Math.abs(p.x - last.x) < 0.5 && Math.abs(p.y - last.y) < 0.5) continue;
    const prev = out[out.length - 2];
    if (prev && last && ((Math.abs(prev.x - last.x) < 0.5 && Math.abs(last.x - p.x) < 0.5) || (Math.abs(prev.y - last.y) < 0.5 && Math.abs(last.y - p.y) < 0.5))) out.pop();
    out.push(p);
  }
  return out;
}

// The midpoint of a line's longest run, where a count pill sits.
function labelAt(points) {
  let best = 0;
  let at = points[0];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len > best) {
      best = len;
      at = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    }
  }
  return at;
}

// Packs boxes (components or frames) in rows near a 1.6 aspect ratio.
function pack(items) {
  const area = items.reduce((s, c) => s + (c.width + COMPONENT_GAP) * (c.height + COMPONENT_GAP), 0);
  const target = Math.max(Math.max(0, ...items.map((c) => c.width)), Math.sqrt(area * 1.6));
  let x = 0;
  let y = 0;
  let row = 0;
  let width = 0;
  for (const c of items) {
    if (x > 0 && x + c.width > target) {
      x = 0;
      y += row + COMPONENT_GAP;
      row = 0;
    }
    c.ox = x;
    c.oy = y;
    x += c.width + COMPONENT_GAP;
    row = Math.max(row, c.height);
    width = Math.max(width, c.ox + c.width);
  }
  return { width, height: y + row };
}

// Lays out nodes (in model order) and their edges with no frames.
function layoutPlain(spec) {
  const ids = spec.nodes.map((n) => n.id);
  const size = new Map(spec.nodes.map((n) => [n.id, { w: n.w, h: n.h }]));
  const comps = components(ids, spec.edges).map((cids) => {
    const set = new Set(cids);
    const r = layoutComponent(cids, spec.edges.filter((e) => set.has(e.from)), size);
    return { ...r, ids: cids };
  });
  const box = pack(comps);
  const nodes = new Map();
  const dummies = new Map();
  const chainOf = new Map();
  for (const c of comps) {
    for (const [id, b] of c.placed) (b.real ? nodes : dummies).set(id, { ...b, x: b.x + c.ox, y: b.y + c.oy });
    for (const ch of c.chains) chainOf.set(ch.edge.id, ch.via);
  }
  return { nodes, dummies, chainOf, width: box.width, height: box.height };
}

// Lays out a chart spec: `{nodes: [{id, w, h, group}], edges: [{id, from,
// to}], groups: [{id, label}]}`. A node in a group is laid out inside its
// group's frame; frames and loose nodes are then laid out as one chart.
// Answers placed nodes, routed edges (points, labelAt), frames and the size.
export function layoutChart(spec) {
  const groups = new Map((spec.groups ?? []).map((g) => [g.id, g]));
  const nodeIds = new Set(spec.nodes.map((n) => n.id));
  const edges = spec.edges.filter((e) => e.from !== e.to && nodeIds.has(e.from) && nodeIds.has(e.to));
  const groupOf = new Map(spec.nodes.filter((n) => n.group && groups.has(n.group)).map((n) => [n.id, n.group]));
  let nodes;
  let dummies = new Map();
  let chainOf = new Map();
  let width;
  let height;
  const frames = [];
  if (groupOf.size === 0) {
    ({ nodes, dummies, chainOf, width, height } = layoutPlain({ nodes: spec.nodes, edges }));
  } else {
    // Inside each frame first, then the frames and loose nodes as boxes.
    const inner = new Map();
    for (const g of groups.values()) {
      const members = spec.nodes.filter((n) => groupOf.get(n.id) === g.id);
      if (!members.length) continue;
      const set = new Set(members.map((n) => n.id));
      const r = layoutPlain({ nodes: members, edges: edges.filter((e) => set.has(e.from) && set.has(e.to)) });
      inner.set(g.id, r);
    }
    const outer = [];
    const seenGroup = new Set();
    for (const n of spec.nodes) {
      const gid = groupOf.get(n.id);
      if (!gid) outer.push({ id: n.id, w: n.w, h: n.h });
      else if (!seenGroup.has(gid) && inner.has(gid)) {
        seenGroup.add(gid);
        const r = inner.get(gid);
        outer.push({ id: `frame:${gid}`, w: r.width + FRAME_PAD.side * 2, h: r.height + FRAME_PAD.top + FRAME_PAD.bottom });
      }
    }
    const lift = (id) => (groupOf.has(id) ? `frame:${groupOf.get(id)}` : id);
    const outerEdges = [];
    const pairs = new Set();
    for (const e of edges) {
      const a = lift(e.from);
      const b = lift(e.to);
      if (a === b || pairs.has(`${a}\u0000${b}`)) continue;
      pairs.add(`${a}\u0000${b}`);
      outerEdges.push({ id: `${a}->${b}`, from: a, to: b });
    }
    const o = layoutPlain({ nodes: outer, edges: outerEdges });
    nodes = new Map();
    for (const [id, b] of o.nodes) {
      if (!id.startsWith("frame:")) {
        nodes.set(id, b);
        continue;
      }
      const gid = id.slice(6);
      frames.push({ id: gid, label: groups.get(gid).label, x: b.x, y: b.y, w: b.w, h: b.h });
      for (const [nid, nb] of inner.get(gid).nodes) nodes.set(nid, { ...nb, x: nb.x + b.x + FRAME_PAD.side, y: nb.y + b.y + FRAME_PAD.top });
    }
    width = o.width;
    height = o.height;
  }
  for (const [id, b] of nodes) nodes.set(id, { ...b, x: b.x + PAD, y: b.y + PAD });
  for (const [id, b] of dummies) dummies.set(id, { ...b, x: b.x + PAD, y: b.y + PAD });
  for (const f of frames) {
    f.x += PAD;
    f.y += PAD;
  }
  const port = ports(edges, nodes);
  const routed = edges.map((e) => {
    const via = (chainOf.get(e.id) ?? []).map((id) => dummies.get(id)).filter(Boolean);
    // A wait laid out reversed (round a cycle) has its dummies the other way.
    const a = nodes.get(e.from);
    const b = nodes.get(e.to);
    const ordered = b.x > a.x ? via.sort((p, q) => p.x - q.x) : [];
    const points = route(e, nodes, port, ordered, LAYER_GAP);
    return { ...e, points, labelAt: labelAt(points) };
  });
  return { nodes, edges: routed, frames, width: width + PAD * 2, height: height + PAD * 2 };
}
