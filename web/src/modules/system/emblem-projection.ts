type Point = [number, number];
type Brush = string | CanvasGradient;

const tau = Math.PI * 2;
const polar = (r: number, a: number): Point => [r * Math.cos(a), r * Math.sin(a)];
// Model the twelve stars and the two notches on each side of the GNV bolt
// in the same coordinate system as the original 128px insignia.
const bolt: Point[] = [
  [63, 28], [91, 28], [70, 53], [89, 53], [70, 76], [90, 76],
  [48, 104], [62, 86], [43, 86], [59, 63], [36, 63],
].map(([x, y]) => [(x - 64) * 3.02, (y - 65) * 3.02]);
const stars = Array.from({ length: 12 }, (_, i) => {
  const [x, y] = polar(161, i * tau / 12);
  return Array.from({ length: 10 }, (_, j): Point => {
    const [dx, dy] = polar(j % 2 ? 15 : 31, j * tau / 10 - tau / 4);
    return [x + dx, y + dy];
  });
});

// Two outward-facing reliefs share one rim. Rotate the entire assembly,
// including the edge markings, in a single perspective coordinate system.
export function drawEmblem(c: CanvasRenderingContext2D, seconds: number, yaw: number, lookX = 0, lookY = 0) {
  const w = c.canvas.width, h = c.canvas.height;
  c.resetTransform();
  c.clearRect(0, 0, w, h);
  const unit = Math.min(w / 650, h / 604);
  c.setTransform(unit, 0, 0, unit, w / 2, h / 2);
  c.lineJoin = "round";
  const tilt = -0.075 + 0.035 * Math.sin(seconds * 0.68) + lookY * 0.13;
  const cy = -36 + 4 * Math.sin(seconds * 1.15) + lookY * 13;
  const cx = lookX * 32;
  const cos = Math.cos(yaw), sin = Math.sin(yaw);
  const near = cos >= 0 ? 1 : -1;
  const rim = 7;
  const project = (x: number, y: number, z: number): Point => {
    const depth = z * cos - x * sin;
    const factor = 980 / (980 - depth * Math.cos(tilt) - y * Math.sin(tilt));
    return [cx + (x * cos + z * sin) * factor,
      cy + (y * Math.cos(tilt) - depth * Math.sin(tilt)) * factor];
  };
  function path(points: Point[], fill: Brush | null, line = "", width = 1) {
    c.beginPath();
    c.moveTo(...points[0]);
    for (let i = 1; i < points.length; i++) c.lineTo(...points[i]);
    if (fill) { c.closePath(); c.fillStyle = fill; c.fill(); }
    if (line) { c.strokeStyle = line; c.lineWidth = width; c.stroke(); }
  }
  function glow(x: number, y: number, rx: number, ry: number, color: string) {
    c.save();
    c.translate(x, y);
    c.scale(rx, ry);
    const light = c.createRadialGradient(0, 0, 0, 0, 0, 1);
    light.addColorStop(0, color);
    light.addColorStop(1, "#ff550000");
    c.fillStyle = light;
    c.fillRect(-1, -1, 2, 2);
    c.restore();
  }

  // Horizontal emitter, light shafts and rising dust.
  const base = 230;
  glow(0, base, 287, 65, "#ff7612ae");
  const light = c.createLinearGradient(0, base, 0, -95);
  light.addColorStop(0, "#ffe89fbf");
  light.addColorStop(0.17, "#ffad385c");
  light.addColorStop(1, "#ff8a0000");
  path([[-62, base], [-227, -95], [227, -95], [62, base]], light);
  // The emitter stays fixed while its inner beams track the moving rim.
  const reach = 56 + Math.abs(cos) * 122;
  for (const sign of [-1, 1]) {
    const x = cx + sign * reach;
    path([[sign * 23, base], [x - 16, cy], [x + 16, cy]], light);
    path([[sign * 37, base], [x, cy]], null, "#ffe4a45c", 1.4);
  }
  glow(cx, cy + 193, 126, 44, "#ffb03b85");
  for (let i = 0; i < 37; i++) {
    const x = Math.sin(i * 234.1 + seconds * 0.16);
    const spread = i % 6 ? 1.5 : 14;
    path([[x * 42, base], [x * 222 - spread, -95], [x * 222 + spread, -95]], light);
  }
  for (let i = 0; i < 7; i++) {
    const radius = [45, 73, 108, 125, 144, 169, 186][i];
    c.beginPath();
    c.ellipse(0, base, radius, radius * 0.173, 0, 0, tau);
    c.setLineDash(i === 4 ? [1.1, 5] : i === 5 ? [75, 15, 7, 4] : []);
    c.lineDashOffset = seconds * (i % 2 ? 28 : -16);
    c.lineWidth = [1, 3, 1, 1, 4, 2, 0.7][i];
    c.strokeStyle = i < 3 ? "#ffefb6" : "#ffb74ea8";
    c.stroke();
  }
  c.setLineDash([]);
  glow(0, base, 259, 5, "#fff1ac");
  glow(0, base, 100, 24, "#ffce55");
  glow(0, base, 79, 10, "#ffffef");
  for (let i = 0; i < 145; i++) {
    const f = (i * 0.618 + seconds * (0.038 + (i % 7) * 0.007)) % 1;
    const x = Math.sin(i * 71 + 0.3 * f) * (65 + f * 250);
    c.fillStyle = "rgba(255,213,128," + (1 - f) * 0.92 + ")";
    c.fillRect(x, base - f * 510, i % 3 + 0.6, i % 4 + 0.7);
  }

  // Only the section of the far relief beyond the silhouette can be seen.
  // Fade it in as the rim turns edge-on, where both reliefs are visible.
  if (Math.abs(cos) < 0.46) {
    c.save();
    c.globalAlpha = Math.min(1, (0.46 - Math.abs(cos)) / 0.19);
    relief(-near, "#ae4807", "#b5540a");
    c.restore();
  }

  // Draw the cylindrical edge before the nearer face.
  const edge = c.createLinearGradient(0, cy - 200, 0, cy + 200);
  edge.addColorStop(0, "#ffe28b");
  edge.addColorStop(0.28, "#943901");
  edge.addColorStop(0.49, "#ffbe45");
  edge.addColorStop(0.74, "#862701");
  edge.addColorStop(1, "#ffdc72");
  const segments = 96;
  for (let i = 0; i < segments; i++) {
    const a = i * tau / segments, b = (i + 1) * tau / segments;
    if (-Math.cos((a + b) / 2) * sin < 199 / 980) continue;
    const p = polar(199, a), q = polar(199, b);
    path([project(...p, -rim), project(...q, -rim), project(...q, rim), project(...p, rim)],
      edge, i % 4 === 0 ? "#ffd273cc" : "#d77f35", 0.8);
  }

  // A transparent, engraved circular field behind the solid emblem.
  const disk = c.createRadialGradient(0, cy, 12, 0, cy, 227);
  disk.addColorStop(0, "#971200ad");
  disk.addColorStop(0.65, "#350911ce");
  disk.addColorStop(1, "#c8550c42");
  function arc(radius: number, z: number, from: number, length: number, stroke: string, width: number, fill: Brush | null = null) {
    const count = Math.ceil(length * 21);
    const points: Point[] = [];
    for (let i = 0; i <= count; i++) points.push(project(...polar(radius, from + i * length / count), z));
    path(points, fill, stroke, width);
  }
  glow(0, cy, 281, 278, "#fc640981");
  arc(199, -near * rim, 0, tau, "#ff92387d", 1.3);
  arc(199, near * rim, 0, tau, "#ffcc77d9", 1.3, disk);
  arc(202, 3, 0, tau, "#ffd895a8", 1.2);
  arc(223, -8, 0, tau, "#ffb34c5c", 0.8);
  arc(124, -4, 0, tau, "#ffb34762", 1);
  arc(120, -5, 0, tau, "#ffb34738", 1);
  for (let i = 0; i < 12; i++) {
    const a = i * tau / 12 + seconds * 0.09;
    arc(215, -4, a, 0.42, i % 3 ? "#ffb14c96" : "#ffedb4", i % 3 ? 1.6 : 3.4);
    arc(228, -1, i * tau / 12 - seconds * 0.13, 0.115, "#ffcc83b5", 1.4);
  }
  for (let i = 0; i < 180; i++) {
    const a = tau * i / 180 - seconds * 0.06;
    path([project(...polar(205, a), 0), project(...polar(i % 5 ? 208 : 212, a), 0)], null,
      i % 5 ? "#ffaf6680" : "#ffeabd", i % 5 ? 1 : 1.7);
  }

  const scan = ((seconds * 87 + 195) % 620) - 350;
  const shift = 84 * sin * cos;
  const face = c.createLinearGradient(-85 + shift, cy - 105, 77 + shift, cy + 123);
  face.addColorStop(0, "#fffad4");
  face.addColorStop(0.22, "#ffc835ee");
  face.addColorStop(0.43, "#fa7405c8");
  face.addColorStop(0.48, "#d54900d8");
  face.addColorStop(0.49, "#ff9615de");
  face.addColorStop(0.68, "#ffdb60f5");
  face.addColorStop(0.76, "#fff8cf");
  face.addColorStop(1, "#e86100e8");
  const starlight = c.createLinearGradient(0, cy - 165, 0, cy + 180);
  starlight.addColorStop(0, "#fffce7");
  starlight.addColorStop(0.52, "#ffdf7f");
  starlight.addColorStop(1, "#ff990f");
  function extrude(shape: Point[], side: number, depth: number, paint: Brush) {
    const z = rim + depth;
    const front = shape.map(([x, y]) => project(side * x, y, side * z));
    const back = shape.map(([x, y]) => project(side * x, y, side * rim));
    path(back, "#b74904", "#ffa334", 1.6);
    const sides = shape.map(([x, y], i) => {
      const j = (i + 1) % shape.length;
      const [x1, y1] = shape[j];
      const shade = (x - x1) / Math.hypot(x1 - x, y1 - y);
      return { points: [back[i], back[j], front[j], front[i]], shade, distance: (x + x1) * sin * side - (y + y1) * Math.sin(tilt) };
    });
    for (const { points, shade } of sides.sort((a, b) => b.distance - a.distance)) {
      path(points, shade > 0.4 ? "#983202" : shade < -0.4 ? "#ffa51c" : "#da5600", "#ffbd50ab", 1);
    }
    // The camera must be in front of the raised cap, not just the rim.
    if (cos * side * Math.cos(tilt) * 980 <= z) return;
    path(front, paint, "#fff7c3", depth > 20 ? 3 : 1.6);
    c.save();
    c.clip();
    if (shape === bolt) {
      c.lineWidth = 10;
      c.strokeStyle = "#fff0997a";
      c.stroke();
    } else {
      const [x, y] = project(side * shape[0][0], shape[0][1] + 31, side * z);
      for (let i = 0; i < 10; i += 2) {
        path([[x, y], front[i], front[i + 1]], i === 8 ? "#fffbe480" : "#c74b0048");
      }
    }
    const ys = front.map((p) => p[1]);
    c.fillStyle = "#72240059";
    const bottom = Math.max(...ys);
    for (let y = Math.ceil(Math.min(...ys) / 4) * 4; y <= bottom; y += 4) c.fillRect(-215, y, 430, 1);
    c.fillStyle = "#fffde6a3";
    c.fillRect(-242, scan, 484, 3);
    c.restore();
  }
  function relief(side: number, metal: Brush, gold: Brush) {
    const ordered = [...stars, bolt].sort((a, b) =>
      ((b === bolt ? 0 : b[0][0]) - (a === bolt ? 0 : a[0][0])) * sin * side);
    for (const shape of ordered) {
      if (shape === bolt) extrude(shape, side, 29, metal);
      else extrude(shape, side, 14, gold);
    }
  }
  relief(near, face, starlight);
  const [gx, gy] = project(near * bolt[1][0], bolt[1][1], near * (rim + 29));
  c.save();
  c.globalAlpha = Math.min(1, Math.abs(cos) * 3);
  glow(gx, gy, 44, 44, "#fff6bdb5");
  glow(gx, gy, 91, 2.2, "#fffce9");
  c.restore();
  for (let i = 0; i < 3; i++) {
    const [x, y] = project(...polar(215, seconds * 0.09 + i * tau / 3), -4);
    glow(x, y, 21, 21, "#ffa943cb");
    glow(x, y, 40, 2, "#fffcda");
  }
  if (Math.abs(scan - cy) < 201) {
    const beam = 45 + 193 * Math.abs(cos);
    glow(cx, scan, beam, 9, "#ffbb485c");
    glow(cx, scan, beam + 4, 1.25, "#fff8d9cf");
  }
}
