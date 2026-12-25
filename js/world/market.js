/**
 * The market as a place, made like a fine watch from live data (mapping.js).
 *
 * - At the centre, the market wheel: the largest coins as the pockets of a
 *   roulette-style wheel under a sapphire crystal, each pocket lit emerald for
 *   a rise in the last 24 hours and ruby for a fall (brighter for a bigger
 *   move), its ticker on the plate above it. The wheel turns slowly; a ball
 *   runs its track the other way and settles in the pocket of the day's
 *   biggest riser (on a coin's page, in that coin's pocket). Point at a pocket
 *   on the Markets page to name its coin; click to open its chart.
 * - Beside the wheel, a tourbillon set into the dial: a turning cage, a balance
 *   wheel swinging on a blued hairspring, jewels and gears in mesh.
 * - Behind everything, a 3D candlestick chart: a coin's last hours of real
 *   candles stood on an arc, emerald for a candle that closed up and ruby for
 *   one that closed down, with its average line, its last price and the
 *   chart's grid. It turns with the camera, so it always stands behind the
 *   scene, oldest candle on the left and newest on the right. Bitcoin's on
 *   most pages; on a coin's page, that coin's. The newest candle moves with
 *   the exchange's live price.
 * - The floor is the dial: a midnight sunburst with a minute track.
 *
 * The scene builds itself the first time it is shown, unless motion is reduced.
 */
import * as THREE from 'three';
import { GLOW_POINTS_FRAG } from './glsl.js';
import { tokenSize, gemFor, ripple, breadth, viewOf, candleBars, ema, arcAngle } from './mapping.js';

const CHART_R = 10.4;      // the candle chart's arc, just beyond the dial's minute track
const CHART_SPAN = 1.75;   // radians of arc the chart covers (about 100°), so it fits behind the wheel
const MAX_CANDLES = 72;
const CHART_TOP = 4.4;     // the chart's highest price stands this high (all of it in view above the wheel)
const INTRO_S = 2.2;
// the wheel, in world units
const DISC_Y = 0.42;       // the pockets' floor
const POCKET_IN = 2.45, POCKET_OUT = 3.4, PLATE_OUT = 4.15;
const TRACK_OUT = 5.3;     // the ball runs on a sloped track out to here
const BEZEL_R = 5.5;
const BALL_R = 0.15;
const BALL_TRACK = 4.8, BALL_POCKET = 2.92;
const SPIN_S = 8, DROP_S = 2.4, REST_S = 7;

export function createMarket({ envMap, quality, pixelRatio, anisotropy = 8 }, { coins, tip, money, pct }) {
  const q = quality();
  const scene = new THREE.Scene();
  const bg = new THREE.Color('#03050C');
  scene.background = bg;
  scene.fog = new THREE.Fog(bg, 22, 60);
  scene.environment = envMap;
  scene.environmentIntensity = 0.42;

  const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 200);
  const uTime = { value: 0 };
  const metal = new THREE.Color('#C9D3EA');     // platinum, for lines drawn in light
  const sapphire = new THREE.Color('#6B95FF');
  const upColor = new THREE.Color('#00F0B0');
  const downColor = new THREE.Color('#FF3D72');
  const violet = new THREE.Color('#A46BFF');
  const UP = new THREE.Vector3(0, 1, 0);
  const m4 = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const scl = new THREE.Vector3();
  const still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  let intro = 0; // 0 → 1 while the scene builds itself
  let introStart = null;
  let focus = null; // the pocket of the coin whose page is open
  let chartYaw = 0; // the chart and the tourbillon turn with the camera

  // ---------------------------------------------------------------- materials
  const platinum = new THREE.MeshPhysicalMaterial({ color: '#D9DEE8', metalness: 1, roughness: 0.24, clearcoat: 0.3, envMapIntensity: 0.95 });
  const roseGold = new THREE.MeshPhysicalMaterial({ color: '#D99A7C', metalness: 1, roughness: 0.26, clearcoat: 0.4, envMapIntensity: 0.95 });
  const lacquer = new THREE.MeshPhysicalMaterial({ color: '#060914', metalness: 0.15, roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 1.1 });
  const blued = new THREE.MeshPhysicalMaterial({ color: '#3B6CFF', metalness: 1, roughness: 0.22, envMapIntensity: 1.4, emissive: '#0E2C99', emissiveIntensity: 0.5 });
  const ruby = new THREE.MeshPhysicalMaterial({ color: '#FF2D55', metalness: 0, roughness: 0.06, clearcoat: 1, emissive: '#6A0718', emissiveIntensity: 0.8 });
  const pearl = new THREE.MeshPhysicalMaterial({ color: '#F7F8FC', metalness: 0, roughness: 0.08, clearcoat: 1, clearcoatRoughness: 0.03, iridescence: 1, iridescenceIOR: 1.8, envMapIntensity: 1.6 });

  // ---------------------------------------------------------------- the pockets: one per coin
  const caps = coins.map((c) => c.marketCap);
  let lo = Math.min(...caps), hi = Math.max(...caps);
  const items = coins.map((coin, i) => {
    const gem = gemFor(coin.change24h);
    return {
      coin, cell: i,
      size: tokenSize(coin.marketCap, lo, hi, { min: 0.32, max: 0.74 }), sizeTo: 0,
      color: new THREE.Color(gem.color), colorTo: new THREE.Color(gem.color),
      glow: gem.glow, glowTo: gem.glow,
      hover: 0, hoverTo: 0,
      x: 0, y: 0, z: 0,
    };
  });
  items.forEach((it) => { it.sizeTo = it.size; });
  const N = items.length;
  const STEP = (Math.PI * 2) / N;
  // pocket i is centred at this angle on the wheel (x = cos, z = sin; the first at the far side)
  const pocketAngle = (i) => i * STEP - Math.PI / 2;

  const wheel = new THREE.Group();
  scene.add(wheel);

  // the face of the wheel: pockets and number plates painted live, tickers set in the page's font
  const TEX = q >= 2 ? 4096 : 2048; // sharp on a 4K screen; a phone gets half
  const faceCanvas = document.createElement('canvas');
  faceCanvas.width = faceCanvas.height = TEX;
  const faceTex = new THREE.CanvasTexture(faceCanvas);
  faceTex.colorSpace = THREE.SRGBColorSpace;
  faceTex.anisotropy = anisotropy;
  const PX = TEX / 2 / PLATE_OUT;
  const css = (c, k) => `rgb(${Math.round(Math.min(1, c.r * k) * 255)}, ${Math.round(Math.min(1, c.g * k) * 255)}, ${Math.round(Math.min(1, c.b * k) * 255)})`;
  const sector = (g, c, r0, r1, a0, a1) => { g.beginPath(); g.arc(c, c, r1, a0, a1); g.arc(c, c, r0, a1, a0, true); g.closePath(); };
  const roseCss = 'rgb(233, 177, 147)';
  let restOn = null; // the pocket the ball rests in, lit a little
  function drawFace() {
    const g = faceCanvas.getContext('2d');
    const c = TEX / 2;
    g.clearRect(0, 0, TEX, TEX);
    g.fillStyle = '#060914';
    g.beginPath(); g.arc(c, c, PLATE_OUT * PX, 0, Math.PI * 2); g.fill();
    const lin = new THREE.Color();
    items.forEach((it, i) => {
      const a0 = pocketAngle(i) - STEP / 2, a1 = a0 + STEP;
      const lit = Math.max(it === focus ? 1 : 0, it === restOn ? 0.45 : 0);
      lin.copy(it.color);
      // the pocket: dark at the bottom, its colour toward the rim
      const grad = g.createRadialGradient(c, c, POCKET_IN * PX, c, c, POCKET_OUT * PX);
      grad.addColorStop(0, css(lin, 0.2 + 0.12 * it.glow + 0.2 * lit));
      grad.addColorStop(0.55, css(lin, 0.5 + 0.25 * it.glow + 0.25 * lit));
      grad.addColorStop(1, css(lin, 0.74 + 0.26 * it.glow + 0.3 * lit));
      g.fillStyle = grad; sector(g, c, POCKET_IN * PX, POCKET_OUT * PX, a0, a1); g.fill();
      // the number plate: a deeper tone, lacquered
      g.fillStyle = css(lin, 0.5 + 0.4 * it.glow + 0.4 * lit);
      sector(g, c, POCKET_OUT * PX, PLATE_OUT * PX, a0, a1); g.fill();
      // the ticker, upright toward the rim
      const mid = (a0 + a1) / 2, rText = ((POCKET_OUT + PLATE_OUT) / 2) * PX;
      const sym = String(it.coin.symbol).slice(0, 6);
      const room = STEP * rText * 0.84;
      const fs = Math.min(TEX * 0.036, room / (0.66 * Math.max(3, sym.length)));
      g.save();
      g.translate(c + Math.cos(mid) * rText, c + Math.sin(mid) * rText);
      g.rotate(mid + Math.PI / 2);
      if ('fontStretch' in g) g.fontStretch = 'expanded';
      g.font = `700 ${fs}px Archivo, system-ui, sans-serif`;
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillStyle = lit > 0.5 ? '#FFFFFF' : '#EEF1F8';
      g.fillText(sym, 0, fs * 0.04);
      g.restore();
    });
    // rose-gold hairlines: between the plates, and the rings either side of them
    g.strokeStyle = roseCss; g.lineWidth = TEX / 700;
    for (let i = 0; i < N; i++) {
      const a = pocketAngle(i) - STEP / 2;
      g.beginPath(); g.moveTo(c + Math.cos(a) * POCKET_OUT * PX, c + Math.sin(a) * POCKET_OUT * PX); g.lineTo(c + Math.cos(a) * PLATE_OUT * PX, c + Math.sin(a) * PLATE_OUT * PX); g.stroke();
    }
    for (const [r, w] of [[POCKET_OUT, TEX / 420], [PLATE_OUT - TEX / 900 / PX, TEX / 330]]) {
      g.lineWidth = w; g.beginPath(); g.arc(c, c, r * PX, 0, Math.PI * 2); g.stroke();
    }
    faceTex.needsUpdate = true;
  }
  drawFace();
  // drawn again once the page's font has loaded, so the tickers are set in it
  document.fonts?.load?.('700 48px Archivo').then(() => { drawFace(); }).catch(() => {});

  const faceGeo = new THREE.CircleGeometry(PLATE_OUT, q >= 2 ? 256 : 128);
  faceGeo.rotateX(-Math.PI / 2);
  // lit from within like enamel, so the colours read whatever the light
  const face = new THREE.Mesh(faceGeo, new THREE.MeshPhysicalMaterial({ color: '#202638', map: faceTex, emissive: '#FFFFFF', emissiveMap: faceTex, emissiveIntensity: 0.82, metalness: 0, roughness: 0.35, clearcoat: 0.6, clearcoatRoughness: 0.12, envMapIntensity: 0.35 }));
  face.position.y = DISC_Y;
  wheel.add(face);

  // the pocket you point at lights up: a glowing sector laid over it (cheaper than repainting the face)
  const hoverGeo = new THREE.RingGeometry(POCKET_IN, PLATE_OUT, 2, 1, -STEP / 2, STEP);
  hoverGeo.rotateX(-Math.PI / 2);
  const hoverMat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
  const hoverMesh = new THREE.Mesh(hoverGeo, hoverMat);
  hoverMesh.position.y = DISC_Y + 0.01;
  hoverMesh.renderOrder = 2;
  wheel.add(hoverMesh);

  // the frets between the pockets, in rose gold
  const fretLen = POCKET_OUT - POCKET_IN;
  const frets = new THREE.InstancedMesh(new THREE.BoxGeometry(fretLen, 0.18, 0.045), roseGold, N);
  for (let i = 0; i < N; i++) {
    const a = pocketAngle(i) - STEP / 2, r = (POCKET_IN + POCKET_OUT) / 2;
    quat.setFromAxisAngle(UP, -a);
    frets.setMatrixAt(i, m4.compose(pos.set(Math.cos(a) * r, DISC_Y + 0.09, Math.sin(a) * r), quat, scl.set(1, 1, 1)));
  }
  wheel.add(frets);

  // the turret: a polished cone rising to a spindle, crowned with a cross
  const turretProfile = [[POCKET_IN + 0.02, DISC_Y], [POCKET_IN - 0.05, DISC_Y + 0.08], [1.7, DISC_Y + 0.24], [1.05, DISC_Y + 0.42], [0.62, DISC_Y + 0.58], [0.4, DISC_Y + 0.7], [0.3, DISC_Y + 0.74], [0.24, DISC_Y + 1.3], [0.36, DISC_Y + 1.36], [0.24, DISC_Y + 1.44], [0.001, DISC_Y + 1.5]].map(([r, y]) => new THREE.Vector2(r, y));
  const turret = new THREE.Mesh(new THREE.LatheGeometry(turretProfile, q >= 2 ? 192 : 96), roseGold);
  wheel.add(turret);
  const crossY = DISC_Y + 1.18;
  for (let k = 0; k < 4; k++) {
    const a = (k * Math.PI) / 2;
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.06, 1.0, 16), roseGold);
    arm.rotation.z = Math.PI / 2;
    arm.position.set(Math.cos(a) * 0.62, crossY, Math.sin(a) * 0.62);
    arm.rotation.y = -a;
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.11, 24, 16), roseGold);
    knob.position.set(Math.cos(a) * 1.12, crossY, Math.sin(a) * 1.12);
    wheel.add(arm, knob);
  }

  // the bowl the wheel turns in: a lacquered ball track sloping up to the bezel
  const bowlProfile = [[PLATE_OUT + 0.02, DISC_Y - 0.02], [PLATE_OUT + 0.12, DISC_Y + 0.04], [TRACK_OUT, DISC_Y + 0.42], [TRACK_OUT + 0.05, DISC_Y + 0.62], [BEZEL_R - 0.05, DISC_Y + 0.66], [BEZEL_R + 0.55, DISC_Y + 0.5], [BEZEL_R + 0.75, 0.02]].map(([r, y]) => new THREE.Vector2(r, y));
  const bowl = new THREE.Mesh(new THREE.LatheGeometry(bowlProfile, q >= 2 ? 288 : 144), lacquer);
  scene.add(bowl);
  const trackRing = new THREE.Mesh(new THREE.TorusGeometry(TRACK_OUT + 0.04, 0.035, 10, 200), roseGold);
  trackRing.rotation.x = Math.PI / 2;
  trackRing.position.y = DISC_Y + 0.46;
  const bezel = new THREE.Mesh(new THREE.TorusGeometry(BEZEL_R + 0.18, 0.16, q >= 2 ? 40 : 24, q >= 2 ? 360 : 200), platinum);
  bezel.rotation.x = Math.PI / 2;
  bezel.position.y = DISC_Y + 0.68;
  scene.add(trackRing, bezel);
  // twelve diamonds set in the bezel, one per hour
  const gemMat = new THREE.MeshPhysicalMaterial({ color: '#FFFFFF', metalness: 0, roughness: 0, clearcoat: 1, iridescence: 0.8, envMapIntensity: 2.6, emissive: '#9FB4FF', emissiveIntensity: 0.4 });
  const gems = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.12, 0), gemMat, 12);
  for (let k = 0; k < 12; k++) {
    const a = (k * Math.PI) / 6;
    quat.setFromEuler(new THREE.Euler(0, a, 0));
    gems.setMatrixAt(k, m4.compose(pos.set(Math.cos(a) * (BEZEL_R + 0.18), DISC_Y + 0.86, Math.sin(a) * (BEZEL_R + 0.18)), quat, scl.set(1, 0.7, 1)));
  }
  scene.add(gems);

  // the sapphire crystal over it all: a shallow dome that only shows as reflections
  const DOME_R = 10.5, domeTheta = Math.asin((BEZEL_R + 0.2) / DOME_R);
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(DOME_R, 96, 24, 0, Math.PI * 2, 0, domeTheta),
    new THREE.MeshPhysicalMaterial({ color: '#D8E4FF', metalness: 0, roughness: 0.04, transparent: true, opacity: 0.035, envMapIntensity: 0.5, depthWrite: false }),
  );
  dome.position.y = DISC_Y + 0.7 - DOME_R * Math.cos(domeTheta);
  scene.add(dome);

  // the ball
  const ball = new THREE.Mesh(new THREE.SphereGeometry(BALL_R, 48, 32), pearl);
  scene.add(ball);
  const ballState = { phase: 'spin', start: 0, phi: Math.PI / 3, omega: 0, target: null, rhoStart: 0, rhoEnd: 0, rStart: BALL_TRACK };

  // ---------------------------------------------------------------- the tourbillon, behind the wheel
  const tourbillon = new THREE.Group();
  const backing = new THREE.Mesh(new THREE.CircleGeometry(1.62, 96), lacquer);
  backing.position.z = -0.08;
  const outer = new THREE.Mesh(new THREE.TorusGeometry(1.55, 0.08, 16, 120), platinum);
  tourbillon.add(backing, outer);
  const cage = new THREE.Group();
  cage.add(new THREE.Mesh(new THREE.TorusGeometry(1.08, 0.045, 12, 96), platinum));
  for (let k = 0; k < 3; k++) {
    const bridge = new THREE.Mesh(new THREE.BoxGeometry(2.16, 0.07, 0.06), platinum);
    bridge.rotation.z = (k * Math.PI) / 3;
    cage.add(bridge);
    const jewel = new THREE.Mesh(new THREE.SphereGeometry(0.07, 16, 12), ruby);
    const a = (k * 2 * Math.PI) / 3 + Math.PI / 6;
    jewel.position.set(Math.cos(a) * 1.08, Math.sin(a) * 1.08, 0.06);
    cage.add(jewel);
  }
  const hub = new THREE.Mesh(new THREE.SphereGeometry(0.09, 16, 12), ruby);
  hub.position.z = 0.08;
  cage.add(hub);
  const balance = new THREE.Group();
  balance.add(new THREE.Mesh(new THREE.TorusGeometry(0.66, 0.05, 12, 96), roseGold));
  for (let k = 0; k < 2; k++) {
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(1.32, 0.05, 0.04), roseGold);
    spoke.rotation.z = (k * Math.PI) / 2;
    balance.add(spoke);
  }
  for (let k = 0; k < 8; k++) {
    const screw = new THREE.Mesh(new THREE.SphereGeometry(0.045, 12, 8), blued);
    const a = (k * Math.PI) / 4;
    screw.position.set(Math.cos(a) * 0.7, Math.sin(a) * 0.7, 0);
    balance.add(screw);
  }
  balance.position.z = 0.1;
  // the blued hairspring
  const springPts = [];
  for (let k = 0; k <= 320; k++) { const t = k / 320, a = t * Math.PI * 2 * 7; springPts.push(new THREE.Vector3(Math.cos(a) * (0.08 + 0.4 * t), Math.sin(a) * (0.08 + 0.4 * t), 0.12)); }
  const spring = new THREE.Line(new THREE.BufferGeometry().setFromPoints(springPts), new THREE.LineBasicMaterial({ color: '#4E7BFF' }));
  cage.add(balance, spring);
  tourbillon.add(cage);
  // two gears in mesh beside the cage
  function gear(teeth, r, depth = 0.07) {
    const s = new THREE.Shape();
    const tooth = (Math.PI * 2) / teeth;
    for (let k = 0; k < teeth; k++) {
      const a = k * tooth;
      const pts = [[a, r * 0.88], [a + tooth * 0.18, r], [a + tooth * 0.5, r], [a + tooth * 0.68, r * 0.88]];
      pts.forEach(([ang, rad], j) => (k === 0 && j === 0 ? s.moveTo : s.lineTo).call(s, Math.cos(ang) * rad, Math.sin(ang) * rad));
    }
    s.closePath();
    const hole = new THREE.Path();
    hole.absarc(0, 0, r * 0.22, 0, Math.PI * 2, true);
    s.holes.push(hole);
    const geo = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 1, curveSegments: 6 });
    geo.translate(0, 0, -depth / 2);
    return new THREE.Mesh(geo, platinum);
  }
  const gearA = gear(18, 0.78), gearB = gear(12, 0.54);
  gearA.position.set(-2.3, 0.95, 0);
  gearB.position.set(-1.18, 1.64, 0);
  tourbillon.add(gearA, gearB);
  // set into the dial left of the wheel, like a watch's tourbillon opening, tilted toward the viewer
  tourbillon.position.set(-8.6, 1.5, -2.2);
  tourbillon.rotation.set(-0.7, 0.42, 0);
  tourbillon.scale.setScalar(1.0);

  // ---------------------------------------------------------------- the 3D candle chart
  const chart = new THREE.Group();
  scene.add(chart);
  chart.add(tourbillon);
  const candleMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.38, metalness: 0.15, envMapIntensity: 0.6 });
  // the candles glow with their own colour (and bloom on a desktop)
  candleMat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      #if defined( USE_INSTANCING_COLOR ) || defined( USE_COLOR )
        totalEmissiveRadiance += vColor.rgb * 0.62;
      #endif`);
  };
  const box = new THREE.BoxGeometry(1, 1, 1);
  const candleBodies = new THREE.InstancedMesh(box, candleMat, MAX_CANDLES);
  const candleWicks = new THREE.InstancedMesh(box, candleMat, MAX_CANDLES);
  for (const mesh of [candleBodies, candleWicks]) {
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.count = 0;
    mesh.frustumCulled = false;
  }
  chart.add(candleBodies, candleWicks);
  const lineMat = new THREE.LineBasicMaterial({ color: metal, transparent: true, opacity: 0.12, depthWrite: false });
  const grid = new THREE.LineSegments(new THREE.BufferGeometry(), lineMat);
  const priceMat = new THREE.LineDashedMaterial({ color: metal, transparent: true, opacity: 0.7, dashSize: 0.35, gapSize: 0.22, depthWrite: false });
  const priceLine = new THREE.Line(new THREE.BufferGeometry(), priceMat);
  const avgMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#B9A4FF'), transparent: true, opacity: 0.95 });
  let avgLine = null;
  chart.add(grid, priceLine);
  let candles = [];
  let chartSymbol = null;

  const arcPoint = (a, y, r = CHART_R) => new THREE.Vector3(Math.sin(a) * r, y, -Math.cos(a) * r);
  function layoutChart() {
    const bars = candleBars(candles.slice(-MAX_CANDLES), { floor: 0.9, top: CHART_TOP });
    const n = bars.length;
    const step = (CHART_R * CHART_SPAN) / Math.max(1, n - 1);
    const w = step * 0.6;
    bars.forEach((b, i) => {
      const a = arcAngle(i, n, CHART_SPAN);
      const grow = easeOut(Math.min(1, Math.max(0, intro * 1.6 - (i / n) * 0.9)));
      const x = Math.sin(a) * CHART_R, z = -Math.cos(a) * CHART_R;
      quat.setFromAxisAngle(UP, -a);
      const h = Math.max(0.0001, (b.bodyHi - b.bodyLo) * grow);
      const mid = 0.9 + ((b.bodyLo + b.bodyHi) / 2 - 0.9) * grow;
      pos.set(x, mid, z);
      scl.set(w, h, w * 0.5);
      candleBodies.setMatrixAt(i, m4.compose(pos, quat, scl));
      const wh = Math.max(0.0001, (b.wickHi - b.wickLo) * grow);
      const wmid = 0.9 + ((b.wickLo + b.wickHi) / 2 - 0.9) * grow;
      pos.set(x, wmid, z);
      scl.set(w * 0.12, wh, w * 0.12);
      candleWicks.setMatrixAt(i, m4.compose(pos, quat, scl));
      const col = b.up ? upColor : downColor;
      candleBodies.setColorAt(i, col);
      candleWicks.setColorAt(i, col);
    });
    candleBodies.count = candleWicks.count = n;
    candleBodies.instanceMatrix.needsUpdate = candleWicks.instanceMatrix.needsUpdate = true;
    if (candleBodies.instanceColor) candleBodies.instanceColor.needsUpdate = true;
    if (candleWicks.instanceColor) candleWicks.instanceColor.needsUpdate = true;
    if (!n) return;
    const shown = intro >= 1;
    // the grid: five levels of the price axis across the arc
    const gp = [];
    for (let k = 0; k <= 4; k++) {
      const y = 0.9 + (k / 4) * (CHART_TOP - 0.9);
      for (let s = 0; s < 48; s++) {
        const a0 = -CHART_SPAN / 2 - 0.05 + (s / 48) * (CHART_SPAN + 0.1), a1 = -CHART_SPAN / 2 - 0.05 + ((s + 1) / 48) * (CHART_SPAN + 0.1);
        gp.push(...arcPoint(a0, y, CHART_R + 0.6).toArray(), ...arcPoint(a1, y, CHART_R + 0.6).toArray());
      }
    }
    grid.geometry.dispose();
    grid.geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(gp, 3));
    // the last price, across the whole chart
    const last = bars[n - 1];
    const pp = [];
    for (let s = 0; s <= 64; s++) pp.push(arcPoint(-CHART_SPAN / 2 - 0.05 + (s / 64) * (CHART_SPAN + 0.1), last.close, CHART_R - 0.35));
    priceLine.geometry.dispose();
    priceLine.geometry = new THREE.BufferGeometry().setFromPoints(pp);
    priceLine.computeLineDistances();
    priceLine.visible = shown;
    // the 20-candle average, as a tube through the candles
    const avg = ema(bars.map((b) => b.close), 20);
    const pts = avg.map((v, i) => arcPoint(arcAngle(i, n, CHART_SPAN), v, CHART_R - 0.05)).filter((p) => Number.isFinite(p.y));
    if (avgLine) { chart.remove(avgLine); avgLine.geometry.dispose(); avgLine = null; }
    if (pts.length > 3 && shown) {
      avgLine = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), pts.length * 3, 0.035, 6, false), avgMat);
      chart.add(avgLine);
    }
  }

  // ---------------------------------------------------------------- the floor: a midnight sunburst dial
  const floorMat = new THREE.ShaderMaterial({
    uniforms: { uMetal: { value: metal }, uBg: { value: bg } },
    vertexShader: /* glsl */ `
      varying vec3 vWorld;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vWorld = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uMetal; uniform vec3 uBg;
      varying vec3 vWorld;
      float ring(float r, float at, float px) { return 1.0 - smoothstep(0.0, px * 1.5, abs(r - at)); }
      void main() {
        float r = length(vWorld.xz);
        float a = atan(vWorld.z, vWorld.x);
        float px = fwidth(r) + 0.0005;
        // brushed rays that catch the light on two sides, as a sunburst dial does
        float sheenA = pow(abs(cos(a - 0.85)), 7.0), sheenB = pow(abs(cos(a + 2.25)), 10.0);
        float rays = fract(sin(floor(a * 720.0) * 12.9898) * 43758.5453) * 0.08;
        vec3 blue = vec3(0.02, 0.04, 0.14), deep = vec3(0.004, 0.006, 0.022);
        vec3 col = mix(blue, deep, smoothstep(4.0, 28.0, r)) * (0.55 + rays);
        // the sunburst catches coloured light: sapphire-cyan on one side, violet on the other
        col += vec3(0.012, 0.05, 0.12) * sheenA * smoothstep(30.0, 8.0, r) + vec3(0.06, 0.015, 0.11) * sheenB * smoothstep(30.0, 8.0, r);
        // the minute track: two rings and sixty ticks
        float track = ring(r, 9.15, px) + ring(r, 9.85, px);
        float aw = min(fwidth(a), 0.004) * 30.0;
        float tick = smoothstep(1.0 - 0.006 - aw, 1.0 - 0.001, abs(cos(a * 30.0))) * step(9.15, r) * step(r, 9.85);
        col += uMetal * (track * 0.22 + tick * 0.26);
        col += vec3(0.16, 0.12, 0.5) * 0.1 * exp(-r * r / 30.0);
        float fade = smoothstep(40.0, 12.0, r);
        gl_FragColor = vec4(mix(uBg, col, fade), 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(180, 180), floorMat);
  floor.rotation.x = -Math.PI / 2;
  scene.add(floor);
  // ---------------------------------------------------------------- data rising: emerald where the wheel rose, ruby where it fell
  const DUST = q >= 2 ? 900 : q === 1 ? 420 : 200;
  const dustGeo = new THREE.BufferGeometry();
  const dPos = new Float32Array(DUST * 3), dSize = new Float32Array(DUST), dSeed = new Float32Array(DUST), dColor = new Float32Array(DUST * 3);
  for (let i = 0; i < DUST; i += 1) {
    const r = 6.5 + Math.sqrt(Math.random()) * 14;
    const a = Math.random() * Math.PI * 2;
    dPos.set([Math.cos(a) * r, Math.random() * 10, Math.sin(a) * r], i * 3);
    dSize[i] = 0.5 + Math.random() * Math.random() * 2.0;
    dSeed[i] = Math.random();
  }
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dPos, 3));
  dustGeo.setAttribute('aSize', new THREE.BufferAttribute(dSize, 1));
  dustGeo.setAttribute('aSeed', new THREE.BufferAttribute(dSeed, 1));
  const dustColor = new THREE.BufferAttribute(dColor, 3);
  dustGeo.setAttribute('aColor', dustColor);
  const uSpeed = { value: 1 };
  const dustMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime, uSpeed, uPR: { value: pixelRatio() }, uOpacity: { value: 1 } },
    vertexShader: /* glsl */ `
      attribute float aSize; attribute float aSeed; attribute vec3 aColor;
      uniform float uTime; uniform float uSpeed; uniform float uPR;
      varying vec3 vColor; varying float vAlpha;
      void main() {
        vec3 p = position;
        p.y = mod(p.y + uTime * (0.08 + aSeed * 0.14) * uSpeed, 10.0);
        p.x += sin(uTime * 0.21 + aSeed * 40.0) * 0.35;
        p.z += cos(uTime * 0.17 + aSeed * 31.0) * 0.35;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vColor = aColor;
        vAlpha = smoothstep(0.0, 1.2, p.y) * smoothstep(10.0, 7.5, p.y) * (0.5 + 0.5 * sin(uTime * 1.7 + aSeed * 60.0));
        gl_PointSize = aSize * uPR * (10.0 / max(-mv.z, 0.5));
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: GLOW_POINTS_FRAG,
  });
  scene.add(new THREE.Points(dustGeo, dustMat));
  function paintDust() {
    const share = breadth(items.map((it) => it.coin.change24h));
    const c = new THREE.Color();
    for (let i = 0; i < DUST; i += 1) {
      const k = dSeed[i];
      c.copy(k < share * 0.8 ? upColor : k > 1 - (1 - share) * 0.8 ? downColor : k * 7 % 1 < 0.5 ? sapphire : violet);
      c.toArray(dColor, i * 3);
    }
    dustColor.needsUpdate = true;
    uSpeed.value = 0.6 + ripple(items.map((it) => it.coin.change24h)) * 5;
  }
  paintDust();

  // ---------------------------------------------------------------- light
  const glint = new THREE.PointLight('#FFE6D6', 12, 0, 2);
  glint.position.set(2.5, 5.5, 4.5);
  const cool = new THREE.PointLight('#7FA2FF', 10, 0, 2);
  cool.position.set(-4, 3.2, -6.5);
  const key = new THREE.DirectionalLight('#EEF2FF', 0.55);
  key.position.set(4, 10, 6);
  const rimLight = new THREE.DirectionalLight('#8FB0FF', 0.35);
  rimLight.position.set(-6, 4, -8);
  scene.add(glint, cool, key, rimLight);
  // two coloured lights circle the wheel, so the metal's reflections keep moving
  const orbitLights = [new THREE.PointLight('#B05CFF', q >= 2 ? 22 : 14, 0, 2), new THREE.PointLight('#2FE6FF', q >= 2 ? 18 : 12, 0, 2)];
  scene.add(...orbitLights);

  // ---------------------------------------------------------------- the view
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const label = tipParts(tip);
  const pointer = { x: 0, y: 0, sx: 0, sy: 0, px: -1, py: -1, moved: false, inside: false };
  let width = 1, height = 1, sideWidth = 0, stage = null;
  let orbit = 0;
  let spinVel = 0;     // the view's turn left over from a drag, radians a second
  let tilt = 0;        // how far a drag has raised or lowered the view
  let dragging = false;
  let boost = 0;       // a tap on the turret spins the wheel faster for a while
  let hovered = null;
  let page = 'markets';
  const eye = new THREE.Vector3(), look = new THREE.Vector3();
  const goalEye = new THREE.Vector3(), goalLook = new THREE.Vector3();
  const fromEye = new THREE.Vector3(), fromLook = new THREE.Vector3();
  let glide = null;
  let placed = false;

  // The scene stands in the part of the screen the page leaves open: right of
  // the sidebar, and on the Markets page beside its headline (above it on a phone). Elsewhere it sits
  // low, behind the panels, so nothing bright stands behind a page's opening words.
  function frame() {
    const w = width, h = height;
    const wide = w / h > 1.15;
    camera.aspect = w / h;
    camera.fov = wide ? 34 : w / h < 0.8 ? 58 : 44;
    const home = page === 'markets';
    // the point looked at is a little above the wheel's face, hence the 5%
    const x = home && stage ? w / 2 - stage.x : -sideWidth / 2 - (wide ? w * 0.12 : 0);
    const y = home ? h / 2 - (stage ? stage.y - h * 0.05 : h * 0.32) : -h * 0.04;
    camera.setViewOffset(w, h, x, y, w, h);
    camera.updateProjectionMatrix();
  }

  function goal() {
    const portrait = width / height < 0.9;
    const v = viewOf(page);
    if (!v) {
      // the Markets page: looking down at the wheel, a slow orbit nudged by the pointer
      const dist = portrait ? 27 : 25.5;
      const a = orbit + pointer.sx * 0.12;
      goalEye.set(Math.sin(a) * dist, 10.8 + tilt + pointer.sy * 0.8, Math.cos(a) * dist);
      goalLook.set(0, 1.3, 0);
      return;
    }
    const [a, dist, y, ty] = v;
    goalEye.set(Math.sin(a) * dist * (portrait ? 1.2 : 1), y, Math.cos(a) * dist * (portrait ? 1.2 : 1));
    goalLook.set(0, ty, 0);
  }

  // the pocket under a point on the screen: where the ray meets the wheel's face
  const localHit = new THREE.Vector3();
  function pick(x, y) {
    ndc.set((x / width) * 2 - 1, -(y / height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    const hit = raycaster.intersectObject(face, false)[0];
    if (!hit) return null;
    wheel.worldToLocal(localHit.copy(hit.point));
    const r = Math.hypot(localHit.x, localHit.z);
    if (r < POCKET_IN * 0.95) return null;
    let a = Math.atan2(localHit.z, localHit.x) + Math.PI / 2;
    a = ((a % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    return items[Math.round(a / STEP) % N] || null;
  }

  function writeTip(item) {
    const c = item.coin;
    label.sym.textContent = Number.isFinite(c.rank) ? `${c.symbol} · #${c.rank}` : c.symbol;
    label.name.textContent = c.name || c.symbol;
    label.fig.textContent = `${money(c.price)} · ${pct(c.change24h)} in 24h`;
    tip.style.setProperty('--gem', `#${item.colorTo.getHexString()}`);
  }

  function setHover(item) {
    if (item === hovered) return;
    if (hovered) hovered.hoverTo = 0;
    hovered = item;
    if (item) item.hoverTo = 1;
    if (label) {
      if (item) writeTip(item);
      tip.hidden = !item;
    }
  }

  // where a pocket's plate is now, in the world
  function plateAt(it, out) {
    const a = pocketAngle(it.cell) - wheel.rotation.y;
    const r = (POCKET_OUT + PLATE_OUT) / 2;
    return out.set(Math.cos(a) * r, DISC_Y + 0.1, Math.sin(a) * r);
  }
  const tipAt = new THREE.Vector3();
  function placeTip() {
    if (!hovered || !label) return;
    plateAt(hovered, tipAt);
    tipAt.y += 0.6;
    tipAt.project(camera);
    const w = tip.offsetWidth || 200;
    const h = tip.offsetHeight || 80;
    const x = Math.min(Math.max((tipAt.x * 0.5 + 0.5) * width, w / 2 + 12), width - w / 2 - 12);
    const y = Math.max((-tipAt.y * 0.5 + 0.5) * height, h + 70);
    tip.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  }

  // ---------------------------------------------------------------- the ball
  // It runs the track against the wheel, slows, drops and settles in the
  // pocket of the day's biggest riser (or the open coin's), rests, and goes again.
  const W_SPEED = 0.2; // the wheel's turn, radians a second
  let wheelAngle = 0.4;
  function targetPocket() {
    if (focus) return focus;
    let best = null;
    for (const it of items) if (Number.isFinite(it.coin.change24h) && (!best || it.coin.change24h > best.coin.change24h)) best = it;
    return best || items[0];
  }
  const surfaceY = (r) => (r > PLATE_OUT + 0.12 ? DISC_Y + 0.04 + ((Math.min(r, TRACK_OUT) - PLATE_OUT - 0.12) / (TRACK_OUT - PLATE_OUT - 0.12)) * 0.38 : r > POCKET_OUT ? DISC_Y + 0.02 : DISC_Y);
  function placeBall(t) {
    const W = wheel.rotation.y;
    const s = ballState;
    const into = (it) => pocketAngle(it.cell) - W;
    if (still) {
      s.target = targetPocket();
      restOn = s.target;
      const a = into(s.target);
      ball.position.set(Math.cos(a) * BALL_POCKET, DISC_Y + BALL_R, Math.sin(a) * BALL_POCKET);
      return;
    }
    let tau = t - s.start;
    if (s.phase === 'spin') {
      const lift = Math.min(1, tau / 0.9);
      s.omega = 3.4 * Math.exp(-0.17 * tau) * easeOut(lift);
      s.phi += s.omega * (lastDt || 0);
      const r = s.rStart + (BALL_TRACK - s.rStart) * easeOut(lift);
      ball.position.set(Math.cos(s.phi) * r, surfaceY(r) + BALL_R, Math.sin(s.phi) * r);
      if (tau >= SPIN_S) {
        s.phase = 'drop'; s.start = t; tau = 0;
        s.target = targetPocket();
        const rel = s.phi - into(s.target);
        s.rhoStart = rel;
        let end = Math.ceil(rel / (Math.PI * 2)) * Math.PI * 2;
        if (end - rel < Math.PI * 0.7) end += Math.PI * 2;
        s.rhoEnd = end;
        restOn = null;
      }
      return;
    }
    if (s.phase === 'drop') {
      const k = Math.min(1, tau / DROP_S);
      const rho = s.rhoStart + (s.rhoEnd - s.rhoStart) * easeOut(k);
      s.phi = into(s.target) + rho;
      const r = BALL_TRACK + (BALL_POCKET - BALL_TRACK) * easeInOut(Math.min(1, k * 1.25));
      const bounce = Math.abs(Math.sin(k * Math.PI * 4)) * 0.22 * (1 - k) * (k > 0.45 ? 1 : 0);
      ball.position.set(Math.cos(s.phi) * r, surfaceY(r) + BALL_R + bounce, Math.sin(s.phi) * r);
      if (k >= 1) { s.phase = 'rest'; s.start = t; restOn = s.target; faceDirty = true; }
      return;
    }
    // resting in its pocket, turning with the wheel
    s.phi = into(s.target);
    ball.position.set(Math.cos(s.phi) * BALL_POCKET, DISC_Y + BALL_R, Math.sin(s.phi) * BALL_POCKET);
    if (tau >= REST_S) { s.phase = 'spin'; s.start = t; s.rStart = BALL_POCKET; restOn = null; faceDirty = true; }
  }

  let lastDt = 0;
  let faceDirty = false;
  let lastFace = 0;
  /**
   * One step of the world. Returns true while something is still settling
   * that needs another frame even when nothing moves on its own (a glide, a
   * hover easing, the scene building itself).
   */
  function update(t, dt, now) {
    uTime.value = t;
    lastDt = dt;
    const follow = dt > 0 ? Math.min(1, dt * 3) : 1;
    pointer.sx += (pointer.x - pointer.sx) * follow;
    pointer.sy += (pointer.y - pointer.sy) * follow;
    // the slow orbit, plus whatever turn a drag left behind (it fades out)
    if (!dragging) { orbit += dt * (0.03 + spinVel); spinVel *= Math.exp(-dt * 1.8); }
    // the build runs on the clock, not on the frame step: it finishes even
    // where nothing else moves on its own
    let building = false;
    if (intro < 1) {
      introStart ??= now;
      intro = Math.min(1, (now - introStart) / (INTRO_S * 1000));
      building = true;
      layoutChart();
    }

    goal();
    if (!placed) {
      eye.copy(goalEye);
      look.copy(goalLook);
      placed = true;
    } else if (glide) {
      const k = easeInOut(Math.min(1, (now - glide.start) / glide.ms));
      eye.lerpVectors(fromEye, goalEye, k);
      look.lerpVectors(fromLook, goalLook, k);
      if (k >= 1) glide = null;
    } else {
      eye.copy(goalEye);
      look.copy(goalLook);
    }
    camera.position.copy(eye);
    camera.lookAt(look);

    // the chart (and the tourbillon in front of it) turn with the camera, so they always stand behind
    const yaw = Math.atan2(eye.x, eye.z);
    let d = yaw - chartYaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    chartYaw += d * (glide || dt === 0 ? 1 : Math.min(1, dt * 4));
    chart.rotation.y = chartYaw;

    // the wheel rises into place, then turns; the movement keeps time
    const rise = easeOut(Math.min(1, intro * 1.4));
    wheel.position.y = -(1 - rise) * 0.9;
    wheelAngle += still ? 0 : dt * (W_SPEED + boost);
    boost *= Math.exp(-dt * 0.45);
    wheel.rotation.y = still ? 0.4 : wheelAngle;
    // the coloured lights circle the wheel, opposite each other
    orbitLights.forEach((l, k) => { const a = t * 0.35 + k * Math.PI; l.position.set(Math.cos(a) * 7.5, 3.2 + Math.sin(t * 0.5 + k) * 0.8, Math.sin(a) * 7.5); });
    gemMat.emissiveIntensity = 0.35 + 0.25 * Math.max(0, Math.sin(t * 2.3));
    cage.rotation.z = still ? 0.3 : -t * 0.35;
    balance.rotation.z = still ? 0 : Math.sin(t * Math.PI * 2 * 1.2) * 1.1;
    gearA.rotation.z = still ? 0 : t * 0.3;
    gearB.rotation.z = still ? 0 : -t * 0.3 * (18 / 12);
    placeBall(t);
    ball.visible = intro > 0.6;

    if (pointer.moved) {
      pointer.moved = false;
      setHover(pointer.inside && !glide ? pick(pointer.px, pointer.py) : null);
    }

    const ease = dt > 0 ? Math.min(1, dt * 7) : 1;
    let settling = false;
    for (const it of items) {
      if (Math.abs(it.hoverTo - it.hover) > 0.001) {
        it.hover += (it.hoverTo - it.hover) * ease;
        if (Math.abs(it.hoverTo - it.hover) <= 0.001) it.hover = it.hoverTo;
        settling = true;
      }
      if (Math.abs(it.glowTo - it.glow) > 0.001 || !it.color.equals(it.colorTo)) {
        it.glow += (it.glowTo - it.glow) * ease;
        it.color.lerp(it.colorTo, ease);
        if (Math.abs(it.color.r - it.colorTo.r) + Math.abs(it.color.g - it.colorTo.g) + Math.abs(it.color.b - it.colorTo.b) < 0.003) it.color.copy(it.colorTo);
        settling = faceDirty = true;
      }
      it.size += (it.sizeTo - it.size) * ease;
    }
    // the face is a painted texture: repainted at most every tenth of a second while something changes
    if (faceDirty && (now - lastFace > 100 || !settling)) { drawFace(); faceDirty = false; lastFace = now; }
    // the lit sector follows the pocket being pointed at
    const lit = hovered || items.find((it) => it.hover > 0.01);
    if (lit) {
      hoverMesh.rotation.y = -pocketAngle(lit.cell);
      hoverMat.color.copy(lit.colorTo).lerp(WHITE, 0.25);
      hoverMat.opacity = 0.55 * lit.hover;
    } else hoverMat.opacity = 0;
    if (hovered) { plateAt(hovered, pos); hovered.x = pos.x; hovered.y = pos.y; hovered.z = pos.z; }
    placeTip();
    return Boolean(glide) || building || settling;
  }

  return {
    scene,
    camera,
    update,
    get gliding() { return Boolean(glide); },
    get chartSymbol() { return chartSymbol; },
    resize(w, h, side = 0, at = null) {
      stage = at;
      width = w;
      height = h;
      sideWidth = side;
      frame();
    },
    /** Turns to a page's view: a glide when `ms` > 0, else a cut. */
    show(name, params, ms) {
      const sym = name === 'coin' ? String(params?.[0] || '').toUpperCase() : '';
      page = name;
      focus = sym ? items.find((it) => it.coin.symbol.toUpperCase() === sym) || null : null;
      faceDirty = true;
      setHover(null);
      frame();
      if (!placed || !(ms > 0)) {
        glide = null;
        placed = false;
        return;
      }
      fromEye.copy(eye);
      fromLook.copy(look);
      glide = { start: performance.now(), ms };
    },
    /** With motion reduced the scene is shown built, not building. */
    skipIntro() {
      intro = 1;
      layoutChart();
    },
    /** A coin's candles for the chart (oldest first). */
    setCandles(symbol, list) {
      chartSymbol = symbol;
      candles = (list || []).filter((c) => Number.isFinite(c?.c)).slice(-MAX_CANDLES);
      layoutChart();
    },
    /** The exchange's live price for the chart's coin: the newest candle follows it. */
    setTick(symbol, price) {
      if (symbol !== chartSymbol || !(price > 0) || !candles.length) return false;
      const lastC = candles[candles.length - 1];
      if (lastC.c === price) return false;
      candles[candles.length - 1] = { ...lastC, c: price, h: Math.max(lastC.h, price), l: Math.min(lastC.l, price) };
      layoutChart();
      return true;
    },
    /** New readings: a coin's 24-hour move lights its pocket. */
    setCoins(list) {
      const by = new Map(list.map((c) => [String(c.symbol).toUpperCase(), c]));
      const fresh = items.map((it) => by.get(it.coin.symbol.toUpperCase())).filter(Boolean);
      const capsNow = fresh.map((c) => c.marketCap).filter((x) => x > 0);
      if (capsNow.length) { lo = Math.min(...capsNow); hi = Math.max(...capsNow); }
      for (const it of items) {
        const c = by.get(it.coin.symbol.toUpperCase());
        if (!c) continue;
        it.coin = { ...it.coin, ...c };
        if (c.marketCap > 0) it.sizeTo = tokenSize(c.marketCap, lo, hi);
        const gem = gemFor(it.coin.change24h);
        it.colorTo.set(gem.color);
        it.glowTo = gem.glow;
      }
      faceDirty = true;
      paintDust();
    },
    /** A live 24-hour move for one coin (from the exchange's stream). */
    setChange(symbol, change, price) {
      const it = items.find((x) => x.coin.symbol.toUpperCase() === symbol);
      if (!it || !Number.isFinite(change)) return false;
      it.coin = { ...it.coin, change24h: change, ...(Number.isFinite(price) ? { price } : {}) };
      const gem = gemFor(change);
      const changed = !it.colorTo.equals(new THREE.Color(gem.color)) || Math.abs(it.glowTo - gem.glow) > 0.02;
      it.colorTo.set(gem.color);
      it.glowTo = gem.glow;
      if (it === hovered && label) writeTip(it);
      return changed;
    },
    pointerMove(x, y, inside) {
      pointer.x = (x / width) * 2 - 1;
      pointer.y = (y / height) * 2 - 1;
      pointer.px = x;
      pointer.py = y;
      pointer.inside = inside;
      pointer.moved = true;
    },
    pointerLeave() {
      pointer.inside = false;
      pointer.moved = true;
    },
    /** The coin under a point on the screen, if any. */
    pick(x, y) {
      return pick(x, y)?.coin || null;
    },
    clearHover() {
      setHover(null);
    },
    /** A drag across the Markets headline turns the view around the wheel and tips it up or down. */
    drag(dx, dy, dt) {
      dragging = true;
      const turn = -dx * 0.0055;
      orbit += turn;
      if (dt > 0) spinVel = Math.max(-2.5, Math.min(2.5, turn / dt)) * 0.6;
      tilt = Math.max(-4.5, Math.min(5, tilt + dy * 0.02));
    },
    dragEnd() {
      dragging = false;
    },
    /** True where the point is on the wheel's centre (the turret): a tap there spins the wheel. */
    onTurret(x, y) {
      ndc.set((x / width) * 2 - 1, -(y / height) * 2 + 1);
      raycaster.setFromCamera(ndc, camera);
      return raycaster.intersectObject(turret, false).length > 0;
    },
    /** Spins the wheel hard and sends the ball round again. */
    spin() {
      boost = 3.2;
      const s = ballState;
      const from = s.phase === 'spin' ? null : s.phase === 'rest' ? BALL_POCKET : Math.hypot(ball.position.x, ball.position.z);
      s.start = uTime.value;
      if (from !== null) { s.phase = 'spin'; s.rStart = from; restOn = null; faceDirty = true; }
    },
  };
}

const WHITE = new THREE.Color('#ffffff');
const easeOut = (x) => 1 - Math.pow(1 - Math.max(0, Math.min(1, x)), 3);
const easeInOut = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);

/** The hover label's parts, made once; text goes in through textContent only. */
function tipParts(tip) {
  if (!tip) return null;
  tip.textContent = '';
  const sym = document.createElement('span');
  sym.className = 't-sym';
  const name = document.createElement('strong');
  name.className = 't-name';
  const fig = document.createElement('span');
  fig.className = 't-fig';
  const cta = document.createElement('span');
  cta.className = 't-cta';
  cta.textContent = 'Open its chart →';
  tip.append(sym, name, fig, cta);
  return { sym, name, fig };
}
