/**
 * The light that answers a press on a Studio or MedArt Lab tile. It is born on
 * the tile's outline, next to the finger, opens into its colours as it gathers
 * speed, runs once around the tile, folds them back where it started, and is
 * gone.
 *
 * It is drawn in <body>, over the tile and never inside it: no panel cuts its
 * glow, nothing moves, nothing is covered for the pointer. What the press opens
 * often takes the tile's place at once: a picture of the tile melts into it, and
 * the light still ends its lap. Only `transform` and `opacity` are animated, so
 * it keeps its pace while the page is busy opening that panel.
 */

type Rgb = readonly [number, number, number];

/** From the head of the light to the end of its trail. */
const DARK: readonly Rgb[] = [
  [125, 211, 252],
  [59, 150, 255],
  [104, 102, 255],
  [158, 86, 255],
  [221, 64, 240],
  [255, 56, 132],
  [255, 76, 76],
];
const LIGHT: readonly Rgb[] = [
  [14, 165, 233],
  [37, 99, 235],
  [88, 70, 240],
  [147, 51, 234],
  [200, 40, 215],
  [236, 32, 116],
  [239, 56, 60],
];

function colourAt(palette: readonly Rgb[], u: number): Rgb {
  const x = u * (palette.length - 1);
  const i = Math.min(palette.length - 2, Math.floor(x));
  const mix = (k: 0 | 1 | 2) => Math.round(palette[i][k] + (palette[i + 1][k] - palette[i][k]) * (x - i));
  return [mix(0), mix(1), mix(2)];
}

/** A soft spot of light: a bell, not a disc. */
function spot([r, g, b]: Rgb, strength: number): string {
  const at = (alpha: number, stop: number) => `rgba(${r},${g},${b},${(alpha * strength).toFixed(3)}) ${stop}%`;
  return `radial-gradient(circle closest-side,${at(1, 0)},${at(0.8, 20)},${at(0.44, 42)},${at(0.16, 66)},${at(0.04, 84)},${at(0, 100)})`;
}

/** The outline of a rounded box, walked clockwise from the end of its top left corner: its length, where each distance falls, and the distances at which it turns. */
function outline(w: number, h: number, r: number) {
  const arc = (Math.PI / 2) * r;
  const sides = [w - 2 * r, h - 2 * r];
  const length = 2 * (sides[0] + sides[1]) + 4 * arc;
  const at = (distance: number): [number, number] => {
    let d = ((distance % length) + length) % length;
    for (let i = 0; i < 4; i++) {
      const side = sides[i % 2];
      if (d <= side) return [[r + d, 0], [w, r + d], [w - r - d, h], [0, h - r - d]][i] as [number, number];
      d -= side;
      if (d <= arc) {
        const angle = ((i - 1) * Math.PI) / 2 + d / (r || 1);
        return [(i < 2 ? w - r : r) + r * Math.cos(angle), (i === 0 || i === 3 ? r : h - r) + r * Math.sin(angle)];
      }
      d -= arc;
    }
    return [r, 0];
  };
  const stops: number[] = [];
  const stride = Math.max(22, length / 26);
  for (let i = 0, from = 0; i < 4; i++) {
    const side = sides[i % 2];
    const pieces = Math.max(1, Math.round(side / stride));
    for (let k = 0; k < pieces; k++) stops.push(from + (side * k) / pieces);
    for (let k = 0; k < 4; k++) stops.push(from + side + (arc * k) / 4);
    from += side + arc;
  }
  return { length, at, stops };
}

/** When the light has covered this share of the lap: it leaves quickly, and lands softly. */
const timeOf = (covered: number) => (1 - (1 - covered) ** (1 / 2.1)) ** (1 / 1.5);

/** How much of the tile is hidden between a point that shows and one of its edges: scrolled out of its panel, or under a bar. */
function hiddenTowards(tile: HTMLElement, x: number, shown: number, edge: number): number {
  const shows = (y: number) => tile.contains(document.elementFromPoint(x, y));
  // The tile is a little smaller under the finger: its last pixels don't count.
  if (shows(edge + Math.sign(shown - edge) * 4)) return 0;
  let hidden = edge;
  while (Math.abs(hidden - shown) > 0.5) {
    const middle = (hidden + shown) / 2;
    if (shows(middle)) shown = middle;
    else hidden = middle;
  }
  return Math.abs(edge - shown);
}

let count = 0;

function lightTile(tile: HTMLElement, x: number, y: number): void {
  const style = getComputedStyle(tile);
  const w = parseFloat(style.width);
  const h = parseFloat(style.height);
  if (!(w > 0 && h > 0)) return;
  const box = tile.getBoundingClientRect();
  // From its middle: the tile may still be a little smaller, under the finger.
  const left = box.left + (box.width - w) / 2;
  const top = box.top + (box.height - h) / 2;
  const radius = Math.min(parseFloat(style.borderTopLeftRadius) || 0, w / 2, h / 2);
  const dark = document.documentElement.classList.contains("dark");
  const palette = dark ? DARK : LIGHT;
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;

  // Where the tile is cut, the light stops with it. It is cut nowhere else.
  const seen = y > top && y < top + h ? y : top + h / 2;
  const [over, under] = [top, top + h].map((edge) => hiddenTowards(tile, left + w / 2, seen, edge));
  const cutout = over || under ? `clip-path:inset(${over || -99}px -99px ${under || -99}px -99px);` : "";

  const { length, at, stops } = outline(w, h, radius);
  let start = 0;
  let nearest = Infinity;
  for (let s = 0; s < length; s += 4) {
    const [px, py] = at(s);
    const distance = Math.hypot(px + left - x, py + top - y);
    if (distance < nearest) {
      nearest = distance;
      start = s;
    }
  }

  const LAP = Math.round(660 + length * 0.4);
  // At full speed the trail covers about half of a small tile, less of a long one.
  const reach = Math.min(length * 0.47, 310);
  const TRAIL = Math.round((LAP * 0.64 * reach) / length);
  const name = `tile-halo-${++count}`;
  const covered = [...stops.map((s) => (((s - start) % length) + length) % length / length).filter((c) => c > 0.004 && c < 0.996), 0, 1].sort((a, b) => a - b);
  const lap = covered
    .map((c) => {
      const [px, py] = at(start + c * length);
      return `${(timeOf(c) * 100).toFixed(2)}%{transform:translate3d(${px.toFixed(1)}px,${py.toFixed(1)}px,0)}`;
    })
    .join("");

  const layer = document.createElement("div");
  layer.setAttribute("aria-hidden", "true");
  layer.setAttribute("inert", "");
  layer.dataset.tileHalo = "";
  // Over the backdrop of the dialog a press may open, under its box: both are z-50 (components/ui/Dialog.tsx).
  layer.style.cssText = `position:fixed;left:${left}px;top:${top}px;width:${w}px;height:${h}px;z-index:51;pointer-events:none;${cutout}`;
  const sheet = document.createElement("style");
  sheet.textContent = `.dialog-content.z-50{z-index:52!important}@keyframes ${name}{${lap}}@keyframes ${name}-line{0%,to{opacity:0}9%,84%{opacity:1}}@keyframes ${name}-glow{0%,to{opacity:0}9%,68%{opacity:1}}@keyframes ${name}-close{0%,to{opacity:0}36%{opacity:.72}}@keyframes ${name}-melt{to{opacity:0}}`;
  layer.append(sheet);

  const part = (parent: HTMLElement, css: string) => {
    const node = document.createElement("i");
    node.style.cssText = `position:absolute;${css}`;
    parent.append(node);
    return node;
  };
  const light = (parent: HTMLElement, size: number, background: string, delay: number, life: "line" | "glow", shift = 0) =>
    part(parent, `left:${shift - size / 2}px;top:${shift - size / 2}px;width:${size}px;height:${size}px;background:${background};animation:${name} ${LAP}ms linear ${delay}ms both,${name}-${life} ${LAP}ms linear ${delay}ms both`);

  // Seen through this, only a thin outline of what is drawn remains.
  const outer = `inset:-0.5px;padding:1.75px;border-radius:${radius + 0.5}px;overflow:hidden;`;
  const cut = "linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0)";
  const line = `${outer}-webkit-mask:${cut};-webkit-mask-composite:xor;mask:${cut};mask-composite:exclude;`;

  // Less motion asked for: no lap, the outline only lights up and fades.
  if (!calm) {
    // The surface of the tile, lit from its edge as the light goes by.
    const surface = part(layer, `inset:0;border-radius:${radius}px;overflow:hidden;clip-path:inset(0 round ${radius}px)`);
    light(surface, h * 2.6, spot(palette[2], dark ? 0.28 : 0.14), Math.round(TRAIL * 0.18), "glow");

    // The glow around the line, wider and fainter along the trail.
    const VEILS = Math.max(12, Math.round(reach / 17));
    for (let i = VEILS - 1; i >= 0; i--) {
      const u = i / (VEILS - 1);
      light(layer, 42 + 22 * u, spot(colourAt(palette, u), (dark ? 0.34 : 0.26) * (1 - 0.72 * u)), Math.round(u * TRAIL), "glow");
    }

    // The line itself, and at its head a point of nearly white light.
    const ring = part(layer, line);
    const BEADS = 13;
    const size = Math.min(60, h * 1.35);
    for (let i = BEADS - 1; i >= 0; i--) {
      const u = i / (BEADS - 1);
      light(ring, size, spot(colourAt(palette, u), 1 - 0.7 * u ** 1.6), Math.round(u * TRAIL), "line", 0.5);
    }
    light(ring, 22, spot(dark ? [255, 255, 255] : palette[0], 1), 0, "line", 0.5);
  }

  // The loop closes: the whole outline breathes once, in the colours the trail had on its way here.
  const hues = palette.map(([r, g, b]) => `rgb(${r},${g},${b})`);
  const [sx, sy] = at(start);
  const CLOSING = calm ? 0 : Math.round(LAP * 0.8);
  const close = `animation:${name}-close ${calm ? 700 : 520}ms ease-in-out ${CLOSING}ms both;`;
  const loop = [
    part(layer, `${close}inset:0;border-radius:${radius}px;box-shadow:0 0 18px rgba(${palette[3]},${dark ? 0.42 : 0.28}),0 0 5px rgba(${palette[2]},${dark ? 0.34 : 0.2})`),
    part(layer, `${close}${line}background:conic-gradient(from ${Math.round((Math.atan2(sy - h / 2, sx - w / 2) * 180) / Math.PI + 90)}deg,${[...hues, ...hues.slice(0, -1).reverse()].join(",")})`),
  ];

  // A burst of presses: the two latest lights are enough.
  const lit = document.querySelectorAll("[data-tile-halo]");
  if (lit.length > 1) lit[0].remove();
  document.body.append(layer);
  const life = Math.max(LAP + TRAIL, CLOSING + 520) + 40;
  const born = performance.now();
  setTimeout(() => layer.remove(), life);

  let moved = "";
  const follow = () => {
    const age = performance.now() - born;
    if (age > life) return;
    if (!tile.isConnected) {
      // Its place is taken: a picture of it melts into what has come, and the light goes out as it closes the lap.
      if (age < CLOSING) for (const node of loop) node.remove();
      const picture = tile.cloneNode(true) as HTMLElement;
      picture.style.cssText = `position:absolute;inset:0;width:100%;height:100%;margin:0;transform:none;transition:none;animation:${name}-melt 340ms cubic-bezier(.4,0,.5,1) both`;
      layer.prepend(picture);
      const rest = Math.max(0, LAP - age);
      layer.style.animation = `${name}-melt ${Math.round(Math.max(200, rest * 0.4))}ms ease-in ${Math.round(rest * 0.66)}ms both`;
      return;
    }
    // A card that settles after the press takes its light along.
    const now = tile.getBoundingClientRect();
    const [dx, dy] = [now.left + now.width / 2 - left - w / 2, now.top + now.height / 2 - top - h / 2];
    const move = Math.abs(dx) + Math.abs(dy) > 0.1 ? `translate(${dx}px,${dy}px)` : "";
    if (move !== moved) layer.style.transform = moved = move;
    requestAnimationFrame(follow);
  };
  requestAnimationFrame(follow);
}

/** For the box that holds the tiles (`onClickCapture`): any tile marked `data-halo` lights up. What a tile holds — its own menu — does not. */
export function tileHalo(event: { target: EventTarget | null; clientX: number; clientY: number }): void {
  const pressed = event.target instanceof Element ? event.target.closest("a,button,[role=button],[role=menuitem]") : null;
  if (pressed instanceof HTMLElement && pressed.dataset.halo !== undefined) lightTile(pressed, event.clientX, event.clientY);
}
