/* global addEventListener, devicePixelRatio, IntersectionObserver, Path2D, requestAnimationFrame */
/**
 * The way from 6 Kilo to the clinic as a small 3D model, drawn on a plain 2D canvas (no WebGL, no
 * library): every wall is a polygon, turned, shaded and painted from back to front. It moves only
 * while it is on screen, and holds still with "reduce motion" on.
 */
export function startCity(cv, opt) {
  const x2 = cv.getContext('2d');
  if (!x2) return { redraw() {} };
  const G = '#0e5c3b',
    S = '#5fc48f',
    W = '#ffffff',
    INK = '#0f2219';
  const quiet = opt.still(),
    cam = { yaw: 0.62, x: 0, y: -1.2, z: 1 };
  let turn = 0,
    drag = null,
    raf = 0,
    seen = false,
    sinP = 0,
    cosP = 0,
    sA = 0,
    cA = 0,
    k = 1,
    ox = 0,
    oy = 0,
    V = [0, 0, 0];
  const pj = (p) => {
    const X = p[0] - cam.x,
      Y = p[1] - cam.y;
    return [ox + (X * cA - Y * sA) * k, oy - ((X * sA + Y * cA) * sinP + p[2] * cosP) * k];
  };
  const deep = (x, y) => (x - cam.x) * sA + (y - cam.y) * cA;
  const memo = {};
  const tint = (c, l) => {
    const q = Math.round(l * 24),
      id = c + q;
    if (memo[id]) return memo[id];
    const n = parseInt(c.slice(1), 16),
      f = q / 24,
      m = (v) => Math.min(255, Math.round(v * f));
    return (memo[id] = `rgb(${m(n >> 16)},${m((n >> 8) & 255)},${m(n & 255)})`);
  };
  const poly = (pts, c, flat) => {
    if (!flat) {
      const [a, b, d] = pts,
        u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]],
        v = [d[0] - b[0], d[1] - b[1], d[2] - b[2]];
      let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      if (n[0] * V[0] + n[1] * V[1] + n[2] * V[2] >= 0) return;
      const L = Math.hypot(...n) || 1;
      c = tint(c, 0.7 + 0.32 * Math.max(0, (n[0] * -0.42 + n[1] * -0.5 + n[2] * 0.76) / L));
    }
    x2.beginPath();
    pts.forEach((p, i) => {
      const s = pj(p);
      if (i) x2.lineTo(s[0], s[1]);
      else x2.moveTo(s[0], s[1]);
    });
    x2.closePath();
    x2.fillStyle = c;
    x2.fill();
    x2.strokeStyle = c;
    x2.lineWidth = 0.6;
    x2.stroke();
  };
  const cone = (x, y, z, w, d, h, c, t = 1, top) => {
    const a = [x - w / 2, y - d / 2],
      b = [x + w / 2, y + d / 2],
      p = [x - (w * t) / 2, y - (d * t) / 2],
      q = [x + (w * t) / 2, y + (d * t) / 2],
      e = z + h;
    poly(
      [
        [a[0], a[1], z],
        [b[0], a[1], z],
        [q[0], p[1], e],
        [p[0], p[1], e],
      ],
      c,
    );
    poly(
      [
        [b[0], a[1], z],
        [b[0], b[1], z],
        [q[0], q[1], e],
        [q[0], p[1], e],
      ],
      c,
    );
    poly(
      [
        [b[0], b[1], z],
        [a[0], b[1], z],
        [p[0], q[1], e],
        [q[0], q[1], e],
      ],
      c,
    );
    poly(
      [
        [a[0], b[1], z],
        [a[0], a[1], z],
        [p[0], p[1], e],
        [p[0], q[1], e],
      ],
      c,
    );
    if (t)
      poly(
        [
          [p[0], p[1], e],
          [q[0], p[1], e],
          [q[0], q[1], e],
          [p[0], q[1], e],
        ],
        top || c,
      );
  };
  const flat = (x0, y0, x1, y1, c, z = 0) =>
    poly(
      [
        [x0, y0, z],
        [x1, y0, z],
        [x1, y1, z],
        [x0, y1, z],
      ],
      c,
      true,
    );
  const ball = (x, y, z, r, c) => {
    const s = pj([x, y, z]);
    x2.beginPath();
    x2.arc(s[0], s[1], r * k, 0, 7);
    x2.fillStyle = tint(c, 0.86);
    x2.fill();
    x2.beginPath();
    x2.arc(s[0] - r * k * 0.2, s[1] - r * k * 0.24, r * k * 0.72, 0, 7);
    x2.fillStyle = tint(c, 1.04);
    x2.fill();
  };
  const shade = (x, y, r) => {
    const s = pj([x, y, 0]);
    x2.beginPath();
    x2.ellipse(s[0], s[1], r * k, r * k * sinP, 0, 0, 7);
    x2.fillStyle = 'rgba(15,34,25,.2)';
    x2.fill();
  };
  // a window or door on a wall: side 0 faces -y, 1 +x, 2 +y, 3 -x
  const pane = (side, x, y, u, z, w, h, c) => {
    const e = 0.02,
      m = {
        0: [
          [u - w / 2, y - e],
          [u + w / 2, y - e],
        ],
        1: [
          [x + e, u - w / 2],
          [x + e, u + w / 2],
        ],
        2: [
          [u + w / 2, y + e],
          [u - w / 2, y + e],
        ],
        3: [
          [x - e, u + w / 2],
          [x - e, u - w / 2],
        ],
      }[side];
    poly(
      [
        [...m[0], z],
        [...m[1], z],
        [...m[1], z + h],
        [...m[0], z + h],
      ],
      c,
    );
  };
  const tree = (x, y, s = 1, tall) => ({
    x,
    y,
    f: () => {
      shade(x, y, 0.5 * s);
      cone(x, y, 0, 0.14 * s, 0.14 * s, 0.9 * s, '#7b5a40');
      if (tall) {
        ball(x, y, 1.1 * s, 0.34 * s, '#12734a');
        ball(x, y, 1.6 * s, 0.36 * s, G);
        ball(x, y, 2.1 * s, 0.26 * s, '#12734a');
      } else {
        ball(x, y, 1.15 * s, 0.55 * s, G);
        ball(x + 0.2 * s, y - 0.2 * s, 1.5 * s, 0.4 * s, '#1a8055');
      }
    },
  });
  const van = (y, x = -0.42) => ({
    x,
    y,
    f: () => {
      shade(x, y, 0.8);
      [
        [-0.36, -0.5],
        [0.36, -0.5],
        [-0.36, 0.5],
        [0.36, 0.5],
      ].forEach(([a, b]) => cone(x + a, y + b, 0, 0.14, 0.3, 0.26, '#1a1f1c'));
      cone(x, y, 0.14, 0.82, 1.7, 0.42, '#2b6fb3');
      cone(x, y, 0.56, 0.82, 1.7, 0.5, W, 0.92);
      [0, 2].forEach((d) => pane(d, 0, y + (d ? 0.83 : -0.83), x, 0.66, 0.62, 0.3, '#24433a'));
      [1, 3].forEach((d) =>
        [-0.5, 0, 0.5].forEach((u) =>
          pane(d, x + (d === 1 ? 0.4 : -0.4), 0, y + u, 0.66, 0.4, 0.28, '#24433a'),
        ),
      );
      [-0.26, 0.26].forEach((u) => pane(0, 0, y - 0.85, x + u, 0.26, 0.16, 0.12, '#f7efc4'));
    },
  });
  const who = (x, y, t, h, c, hair, band, bag) => ({
    x,
    y,
    f: () => {
      const b = quiet ? 0 : Math.abs(Math.sin(t * 7)) * 0.05;
      shade(x, y, 0.2 * h);
      [-0.07, 0.07].forEach((a, i) =>
        cone(x + (quiet ? 0 : Math.sin(t * 7 + i * 3.1) * 0.08), y + a, 0, 0.08, 0.08, 0.3 * h, '#74472d'),
      );
      cone(x, y, 0.25 * h + b, 0.4 * h, 0.34 * h, 0.72 * h, c, 0.62);
      if (band) cone(x, y, 0.32 * h + b, 0.4 * h, 0.35 * h, 0.07, G, 0.97);
      if (bag) cone(x - 0.2, y, 0.5 * h + b, 0.14, 0.24, 0.32, INK);
      ball(x, y, 1.13 * h + b, 0.17 * h, '#8f5c3d');
      ball(x - 0.04, y + 0.03, 1.2 * h + b, 0.16 * h, hair);
    },
  });
  // the whole street, seen from above
  const go = [-1.7, -2.6, 1, 1.25];
  const draw = (ms) => {
    const T = ms / 1000,
      w = cv.clientWidth,
      hgt = cv.clientHeight,
      dpr = Math.min(2, devicePixelRatio || 1);
    if (!w) return;
    if (cv.width !== Math.round(w * dpr)) {
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(hgt * dpr);
    }
    x2.setTransform(dpr, 0, 0, dpr, 0, 0);
    x2.clearRect(0, 0, w, hgt);
    const e = quiet || !cam.on ? 1 : 0.07;
    cam.on = 1;
    cam.x += (go[0] - cam.x) * e;
    cam.y += (go[1] - cam.y) * e;
    cam.z += (go[2] - cam.z) * e;
    cam.yaw += (go[3] - cam.yaw) * e;
    const yaw = cam.yaw + turn + (quiet || drag ? 0 : Math.sin(T * 0.35) * 0.1),
      P = 0.62;
    sA = Math.sin(yaw);
    cA = Math.cos(yaw);
    sinP = Math.sin(P);
    cosP = Math.cos(P);
    V = [sA * cosP, cA * cosP, -sinP];
    k = Math.min(w / 24.5, hgt / 16.6) * cam.z;
    ox = w / 2;
    oy = hgt * (cam.z > 1.1 ? 0.62 : 0.58);
    const lit = opt.night() ? '#f7e9a8' : '#a9cfba';
    // where the monument stands
    const MX = -7.6;
    // ground
    const X0 = -10.4,
      X1 = 6.6,
      Y0 = -10.6,
      Y1 = 5.6;
    const XM = (X0 + X1) / 2;
    const s0 = pj([XM, -2.5, -1.6]);
    x2.beginPath();
    x2.ellipse(s0[0], s0[1], 9.6 * k, 5.2 * k, 0, 0, 7);
    x2.fillStyle = 'rgba(15,34,25,.28)';
    x2.fill();
    cone(XM, (Y0 + Y1) / 2, -0.95, X1 - X0, Y1 - Y0, 0.6, '#8a6a4c');
    cone(XM, (Y0 + Y1) / 2, -0.35, X1 - X0, Y1 - Y0, 0.35, '#4aa676', 1, '#6fcf9b');
    // the road north from 6 Kilo (along x), and the road to the school that leaves it on the left (along y)
    flat(X0, -9.95, X1, -6.45, '#e4eee7');
    flat(-1.75, -8.2, 1.75, Y1, '#e4eee7');
    flat(X0, -9.5, X1, -6.9, '#33463c');
    flat(-1.3, -8.2, 1.3, Y1, '#33463c');
    for (let i = 0; i < 6; i++) flat(-1.15 + i * 0.41, -0.55, -0.92 + i * 0.41, 0.55, W);
    const mc = pj([MX, -8.2, 0]);
    x2.beginPath();
    x2.ellipse(mc[0], mc[1], 2.3 * k, 2.3 * k * sinP, 0, 0, 7);
    x2.fillStyle = '#33463c';
    x2.fill();
    x2.beginPath();
    x2.ellipse(mc[0], mc[1], 1.25 * k, 1.25 * k * sinP, 0, 0, 7);
    x2.fillStyle = '#8fd8b1';
    x2.fill();
    flat(-3, -0.45, -1.75, 0.45, '#e4eee7');
    flat(1.75, -2.2, 6.3, 3.5, '#dfe9e0');
    // the way to the door, as a dotted path with one dot running ahead
    const path = [];
    for (let i = 0; i < 9; i++) path.push([-5 + i * 0.62, -8.2]);
    for (let i = 0; i < 13; i++) path.push([0, -7.75 + i * 0.62]);
    for (let i = 0; i < 7; i++) path.push([i * 0.62, 0]);
    path.push([3.72, 0.62]);
    const lead = quiet ? -1 : Math.floor(T * 6) % (path.length + 5);
    path.forEach((p, i) => {
      const s = pj([p[0], p[1], 0]),
        d = Math.max(3, (i === lead ? 0.26 : 0.18) * k);
      x2.beginPath();
      x2.ellipse(s[0], s[1], d, d * 0.72, 0, 0, 7);
      x2.fillStyle = i === lead ? S : W;
      x2.fill();
      x2.strokeStyle = G;
      x2.lineWidth = Math.max(1, 0.05 * k);
      x2.stroke();
    });
    // things that move
    const t = quiet ? 5.4 : T % 15,
      ease = (v) => v * v * (3 - 2 * v),
      seg = (a, b) => ease(Math.max(0, Math.min(1, (t - a) / (b - a))));
    const items = [];
    const vy = t < 9.2 ? -7.6 + 4.9 * seg(0, 3) : -2.7 + 7.8 * seg(9.2, 12);
    if (vy < 4.7 && vy > -7.5) items.push(van(vy));
    const wx = -2 + 4.3 * seg(3.2, 8.4) + 1.5 * seg(8.8, 11),
      wy = 1.05 * seg(10.6, 12.2);
    if (t > 2.4 && t < 12.6) {
      items.push(who(wx, wy, t, 1, W, '#241712', 1));
      items.push(who(wx - 0.42, wy - 0.12, t + 0.2, 0.68, S, '#241712', 0, 1));
    }
    // monument at 6 Kilo
    items.push({
      x: MX,
      y: -8.2,
      f: () => {
        cone(MX, -8.2, 0, 1.3, 1.3, 0.2, '#e4eee7');
        cone(MX, -8.2, 0.2, 0.9, 0.9, 0.3, '#cfdcd3');
        cone(MX, -8.2, 0.5, 0.52, 0.52, 2.9, '#f3f6f1', 0.62);
        cone(MX, -8.2, 3.4, 0.32, 0.32, 0.35, '#f3f6f1', 0);
      },
    });
    // the university: its wall runs beside the road, and ends at the corner
    items.push(
      { x: -3.9, y: -5.95, f: () => cone(-3.75, -5.95, 0, 3.6, 0.2, 0.95, '#f7faf6') },
      { x: -1.95, y: -5.9, f: () => cone(-1.95, -5.95, 0, 0.34, 0.34, 1.35, G) },
      {
        x: -4,
        y: -4.4,
        f: () => {
          cone(-4, -4.4, 0, 3, 1.3, 1.5, '#e3c9a2');
          [-1.05, -0.35, 0.35, 1.05].forEach((u) => pane(0, 0, -5.05, -4 + u, 0.55, 0.4, 0.6, lit));
          [-0.3, 0.3].forEach((u) => pane(1, -2.5, 0, -4.4 + u, 0.55, 0.4, 0.6, lit));
          cone(-4, -4.4, 1.5, 3.2, 1.5, 0.3, '#a5432a', 0.7);
        },
      },
    );
    // the school
    items.push({
      x: -4.5,
      y: 0.7,
      f: () => {
        cone(-4.5, 1.2, 0, 2.5, 6.2, 1.9, '#f7faf6');
        [-1.3, -0.4, 0.5, 1.9, 2.8, 3.7].forEach((u) => {
          [0.3, 1.15].forEach((z) => {
            pane(1, -3.25, 0, u, z, 0.5, 0.5, lit);
            pane(3, -5.75, 0, u, z, 0.5, 0.5, lit);
          });
        });
        pane(1, -3.25, 0, 1.2, 0, 0.62, 1, G);
        [-5.2, -4.4, -3.7].forEach((u) => pane(0, 0, -1.9, u, 0.7, 0.42, 0.55, lit));
        const a = -5.95,
          b = -3.05,
          m = -4.5,
          y0 = -2.1,
          y1 = 4.5,
          z = 1.9,
          r = 2.85;
        poly(
          [
            [b, y0, z],
            [b, y1, z],
            [m, y1, r],
            [m, y0, r],
          ],
          '#a5432a',
        );
        poly(
          [
            [a, y1, z],
            [a, y0, z],
            [m, y0, r],
            [m, y1, r],
          ],
          '#a5432a',
        );
        poly(
          [
            [a, y0, z],
            [b, y0, z],
            [m, y0, r],
          ],
          '#f7faf6',
        );
        poly(
          [
            [b, y1, z],
            [a, y1, z],
            [m, y1, r],
          ],
          '#f7faf6',
        );
      },
    });
    items.push(
      {
        x: -2.35,
        y: -0.8,
        f: () => {
          cone(-2.35, -0.7, 0, 0.26, 0.26, 1.5, '#f7faf6');
        },
      },
      {
        x: -2.35,
        y: 0.7,
        f: () => {
          cone(-2.35, 0.7, 0, 0.26, 0.26, 1.5, '#f7faf6');
          cone(-2.35, 0, 1.5, 0.3, 1.9, 0.34, G);
        },
      },
    );
    items.push(
      { x: -2.35, y: -1.6, f: () => cone(-2.35, -1.7, 0, 0.14, 1.7, 0.62, '#f7faf6') },
      { x: -2.35, y: 2.6, f: () => cone(-2.35, 2.6, 0, 0.14, 3.5, 0.62, '#f7faf6') },
    );
    // the bank compound
    items.push({
      x: 5.2,
      y: 2.4,
      f: () => {
        cone(5.2, 2.5, 0, 1.9, 1.9, 4.3, '#1a7d54');
        [0.5, 1.2, 1.9, 2.6, 3.3].forEach((z) =>
          [-0.55, 0, 0.55].forEach((u) => {
            pane(0, 0, 1.55, 5.2 + u, z, 0.38, 0.42, lit);
            pane(3, 4.25, 0, 2.5 + u, z, 0.38, 0.42, lit);
            pane(1, 6.15, 0, 2.5 + u, z, 0.38, 0.42, lit);
          }),
        );
        cone(5.2, 2.5, 4.3, 2.05, 2.05, 0.14, W);
      },
    });
    items.push({
      x: 3.9,
      y: 1.3,
      f: () => {
        cone(3.35, 1.95, 0, 1.6, 1.5, 1.35, W);
        pane(0, 0, 1.2, 3.35 + 0.35, 0, 0.44, 0.9, G);
        pane(0, 0, 1.2, 3.35 - 0.35, 0.35, 0.6, 0.5, lit);
        pane(3, 2.55, 0, 1.95, 0.35, 0.7, 0.5, lit);
        cone(3.35, 1.95, 1.35, 1.72, 1.62, 0.36, G);
        cone(3.35, 1.95, 1.71, 1.5, 1.4, 0.08, '#dfe9e0');
      },
    });
    items.push(
      { x: 2, y: -1.6, f: () => cone(2, -1.55, 0, 0.16, 1.5, 0.74, '#f7faf6') },
      { x: 2, y: 2.1, f: () => cone(2, 2.15, 0, 0.16, 2.7, 0.74, '#f7faf6') },
      {
        x: 2,
        y: -0.7,
        f: () => {
          cone(2, -0.72, 0, 0.3, 0.3, 1.15, G);
          ball(2, -0.72, 1.28, 0.13, '#f7e9a8');
        },
      },
      {
        x: 2,
        y: 0.72,
        f: () => {
          cone(2, 0.72, 0, 0.3, 0.3, 1.15, G);
          ball(2, 0.72, 1.28, 0.13, '#f7e9a8');
        },
      },
      { x: 4.2, y: -2.2, f: () => cone(4.2, -2.25, 0, 4.3, 0.16, 0.74, '#f7faf6') },
    );
    items.push({
      x: 5.3,
      y: -1.2,
      f: () => {
        shade(5.3, -1.1, 0.7);
        cone(5.3, -1.1, 0.1, 0.75, 1.4, 0.3, '#dfe9e0');
        cone(5.3, -1.05, 0.4, 0.68, 0.8, 0.28, '#24433a', 0.8, '#dfe9e0');
      },
    });
    [
      [3.8, -5.2, 1.15, 1],
      [5.6, -4.2, 1.1],
      [-6.6, -4.6, 1.1, 1],
      [-8.6, -3.4, 1.2],
      [-9.2, 0.2, 1.1, 1],
      [-7.8, 3.6, 1.2],
      [3.6, 4.7, 1.1],
      [-2, 5, 0.8, 1],
      [5.9, 4.7, 1, 1],
    ].forEach((a) => items.push(tree(...a)));
    items.sort((a, b) => deep(b.x, b.y) - deep(a.x, a.y)).forEach((i) => i.f());
    // the pin and the names
    const bob = quiet ? 0 : Math.abs(Math.sin(T * 2)) * 0.25,
      a = pj([3.35, 1.95, 1.95 + bob]),
      r = Math.max(15, 0.62 * k * 0.8);
    x2.beginPath();
    x2.moveTo(a[0], a[1]);
    x2.bezierCurveTo(a[0] - r * 0.5, a[1] - r * 0.9, a[0] - r, a[1] - r * 1.2, a[0] - r, a[1] - r * 1.8);
    x2.arc(a[0], a[1] - r * 1.8, r, Math.PI, 0);
    x2.bezierCurveTo(a[0] + r, a[1] - r * 1.2, a[0] + r * 0.5, a[1] - r * 0.9, a[0], a[1]);
    x2.fillStyle = W;
    x2.fill();
    x2.strokeStyle = G;
    x2.lineWidth = 2;
    x2.stroke();
    if (!cam.tooth && typeof Path2D === 'function')
      cam.tooth = new Path2D(
        'M0 -14c-8-7-23-4-22 10c1 9 5 12 7 22c1 6 7 6 8 0c1-6 3-8 7-8c4 0 6 2 7 8c1 6 7 6 8 0c2-10 6-13 7-22c1-14-14-17-22-10z',
      );
    x2.save();
    x2.translate(a[0], a[1] - r * 1.84);
    x2.scale(r / 34, r / 34);
    x2.fillStyle = G;
    if (cam.tooth) x2.fill(cam.tooth);
    x2.restore();
    const fs = Math.max(13.5, Math.min(22, w / 58));
    x2.font = `500 ${fs}px Fredoka, 'Noto Sans Ethiopic', sans-serif`;
    x2.textAlign = 'center';
    x2.textBaseline = 'middle';
    [
      [opt.names[0], MX, -8.2, -1.9, 1],
      [opt.names[1], -5.4, -5.2, -0.5, 2],
      [opt.names[2], -5.75, 1.2, 1.5, 3],
      [opt.names[3], 5.2, 2.5, 5.1, 4],
    ].forEach(([n, x, y, z, id]) => {
      const p = pj([x, y, z]);
      if (p[0] < 30 || p[0] > w - 30 || p[1] < -10 || p[1] > hgt - 10) return;
      const tw = x2.measureText(n).width + fs * 3,
        th = fs * 2.1;
      // on a phone the second label moves left, off the monument
      const at = w < 700 && id === 2 ? p[0] - tw * 0.32 : p[0];
      const cx = Math.max(tw / 2 + 4, Math.min(w - tw / 2 - 4, at)),
        cy = Math.max(th / 2 + 4, p[1]);
      x2.beginPath();
      if (x2.roundRect) x2.roundRect(cx - tw / 2, cy - th / 2, tw, th, th / 2);
      else x2.rect(cx - tw / 2, cy - th / 2, tw, th);
      x2.fillStyle = INK;
      x2.fill();
      x2.fillStyle = W;
      x2.fillText(n, cx + fs * 0.5, cy + 1);
      // its number along the way
      x2.beginPath();
      x2.arc(cx - tw / 2 + th / 2, cy, th * 0.37, 0, 7);
      x2.fillStyle = W;
      x2.fill();
      x2.fillStyle = G;
      x2.fillText(String(id), cx - tw / 2 + th / 2, cy + 1);
    });
  };
  let drawn = 0;
  const loop = (ms) => {
    raf = 0;
    if (!seen) return;
    // The street moves slowly: 30 pictures a second look the same and cost a phone half the work.
    // Under a finger it follows at full speed.
    if (drag || ms - drawn > 30) {
      drawn = ms;
      draw(ms);
    }
    if (!quiet) raf = requestAnimationFrame(loop);
  };
  draw(0);
  const cityIO = new IntersectionObserver(
    (es) => {
      seen = es[es.length - 1].isIntersecting;
      if (seen && !raf) raf = requestAnimationFrame(loop);
    },
    { rootMargin: '120px' },
  );
  cityIO.observe(cv);
  cv.onpointerdown = (e) => {
    drag = { x: e.clientX, t: turn };
    try {
      cv.setPointerCapture(e.pointerId);
    } catch {
      /* fine without it */
    }
  };
  cv.onpointermove = (e) => {
    if (drag) {
      turn = drag.t + (e.clientX - drag.x) * 0.008;
      if (quiet) draw(0);
    }
  };
  cv.onpointerup = cv.onpointercancel = () => {
    drag = null;
  };
  addEventListener('resize', () => {
    if (quiet) draw(0);
  });
  return {
    redraw() {
      if (quiet) draw(0);
    },
  };
}
