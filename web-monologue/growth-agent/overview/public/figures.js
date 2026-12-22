// 세 학과의 데포르메(약 2.3등신) 예상 모습. 게임에는 외형 정보가 없어 모두 상상한 모습이며,
// 외부 모델이나 그림 없이 기본 도형으로 만든다. 근거는 README의 "예상 모습" 표에 있다.
import * as THREE from "./vendor/three.module.js";

const skin = 0xffdcc2;
const ink = 0x1b2230;

const gradient = new THREE.DataTexture(new Uint8Array([120, 195, 255]), 3, 1, THREE.RedFormat);
gradient.needsUpdate = true;
const toon = (color, extra) => new THREE.MeshToonMaterial({ color, gradientMap: gradient, ...extra });
const outline = new THREE.MeshBasicMaterial({ color: ink, side: THREE.BackSide });

function part(parent, geometry, color, [x, y, z] = [0, 0, 0], { scale, rot, line = 0.022, glow } = {}) {
  const mesh = new THREE.Mesh(geometry, glow ? new THREE.MeshBasicMaterial({ color }) : toon(color));
  mesh.position.set(x, y, z);
  if (scale) mesh.scale.set(...scale);
  if (rot) mesh.rotation.set(...rot);
  if (line) {
    // 뒤집은 면을 조금 키워 외곽선으로 쓴다.
    geometry.computeBoundingSphere();
    const edge = new THREE.Mesh(geometry, outline);
    edge.scale.setScalar(1 + line / Math.max(0.12, geometry.boundingSphere.radius));
    mesh.add(edge);
  }
  parent.add(mesh);
  return mesh;
}
const ball = (r) => new THREE.SphereGeometry(r, 28, 20);
const cap = (r, angle) => new THREE.SphereGeometry(r, 28, 14, 0, Math.PI * 2, 0, angle);
const tube = (top, bottom, h) => new THREE.CylinderGeometry(top, bottom, h, 24);
const rod = (r, h) => new THREE.CylinderGeometry(r, r, h, 10);
const cone = (r, h) => new THREE.ConeGeometry(r, h, 24);
const box = (x, y, z) => new THREE.BoxGeometry(x, y, z);
const ring = (r, t) => new THREE.TorusGeometry(r, t, 10, 40);
const group = (parent, x = 0, y = 0, z = 0) => {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  parent.add(g);
  return g;
};

// 셋 모두 주술사다. 엑토스탭(영기가 도는 짧은 지팡이)과 등에 멘 십이지번(열두 점을 두른 깃발)을 갖는다.
function base({ robe, trim, width = 1 }) {
  const root = new THREE.Group();
  const body = group(root);
  for (const s of [-1, 1]) part(body, ball(0.14), ink, [s * 0.18 * width, 0.09, 0.07], { scale: [1, 0.65, 1.35] });
  part(body, tube(0.22 * width, 0.42 * width, 0.66), robe, [0, 0.48, 0]);
  part(body, ring(0.4 * width, 0.035), trim, [0, 0.19, 0], { rot: [Math.PI / 2, 0, 0], line: 0 });
  part(body, ring(0.3 * width, 0.04), trim, [0, 0.5, 0], { rot: [Math.PI / 2, 0, 0], line: 0 });

  const banner = group(body, 0.12, 0.55, -0.36);
  banner.rotation.z = -0.28;
  part(banner, rod(0.022, 1.75), 0x8a5a34, [0, 0.55, 0]);
  part(banner, box(0.46, 0.66, 0.03), trim, [0.25, 1.05, 0]);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    part(banner, ball(0.022), ink, [0.25 + Math.sin(a) * 0.15, 1.05 + Math.cos(a) * 0.15, 0.025], { line: 0 });
  }

  const arm = (s) => {
    const a = group(body, s * 0.26 * width, 0.7, 0);
    part(a, tube(0.075, 0.11, 0.34), robe, [s * 0.09, -0.13, 0.03], { rot: [0, 0, s * 0.6] });
    part(a, ball(0.085), skin, [s * 0.2, -0.28, 0.07]);
    return a;
  };
  const left = arm(-1);
  const right = arm(1);
  const staff = group(right, 0.27, -0.28, 0.14);
  part(staff, rod(0.028, 0.86), 0x5d3f2a, [0, 0.12, 0]);
  part(staff, ring(0.085, 0.018), 0xd9b65a, [0, 0.57, 0], { line: 0 });
  part(staff, ball(0.065), 0x9dffd0, [0, 0.57, 0], { glow: true, line: 0.012 });
  const wisps = [0, 1].map(() => part(staff, ball(0.028), 0x9dffd0, [0, 0.57, 0], { glow: true, line: 0 }));

  const head = group(body, 0, 1.36, 0);
  part(head, ball(0.56), skin);
  for (const s of [-1, 1]) {
    part(head, ball(0.072), ink, [s * 0.2, -0.04, 0.515], { scale: [0.85, 1.25, 0.5], line: 0 });
    part(head, ball(0.022), 0xffffff, [s * 0.2 - 0.02, 0.01, 0.562], { glow: true, line: 0 });
    part(head, ball(0.07), 0xff9d9d, [s * 0.32, -0.19, 0.44], { scale: [1.2, 0.6, 0.35], line: 0 });
  }
  const mouth = part(head, ring(0.05, 0.012), ink, [0, -0.2, 0.53], { line: 0 });
  mouth.geometry = new THREE.TorusGeometry(0.055, 0.012, 8, 16, Math.PI);
  mouth.rotation.z = Math.PI;
  return { root, body, head, left, right, staff, wisps, mouth };
}

const builders = {
  // 전산학과: 파란 도포, 뻗친 짧은 머리, 둥근 안경, 옆에 떠 있는 작은 단말기, 초승달(계급 월명사).
  computing() {
    const f = base({ robe: 0x257de0, trim: 0xbfe0ff, width: 0.9 });
    const hair = 0x1e2a4a;
    part(f.head, cap(0.595, 1.2), hair, [0, 0.02, -0.02], { rot: [-0.3, 0, 0] });
    for (const [x, z, tilt] of [[-0.24, 0.05, 0.5], [0, -0.05, 0.05], [0.23, 0.02, -0.45], [0.08, 0.25, -0.2]])
      part(f.head, cone(0.13, 0.34), hair, [x, 0.6, z], { rot: [0, 0, tilt] });
    for (const s of [-1, 1]) part(f.head, ring(0.14, 0.02), ink, [s * 0.2, -0.04, 0.575], { line: 0 });
    part(f.head, rod(0.015, 0.13), ink, [0, -0.02, 0.585], { rot: [0, 0, Math.PI / 2], line: 0 });
    const moon = group(f.head, -0.47, 0.42, 0.24);
    const crescent = part(moon, new THREE.TorusGeometry(0.13, 0.045, 10, 24, Math.PI * 1.25), 0xffd45a, [0, 0, 0], { line: 0.012 });
    crescent.rotation.z = Math.PI * 0.45;
    const pad = group(f.body, -0.66, 0.66, 0.2);
    pad.rotation.set(0, 0.4, 0.1);
    part(pad, box(0.38, 0.26, 0.035), ink, [0, 0.14, 0]);
    part(pad, box(0.32, 0.2, 0.01), 0x8fe9ff, [0, 0.14, 0.025], { glow: true, line: 0 });
    for (const [w, y] of [[0.2, 0.19], [0.12, 0.14], [0.24, 0.09]])
      part(pad, box(w, 0.018, 0.005), ink, [-0.13 + w / 2, y, 0.034], { line: 0 });
    part(pad, box(0.38, 0.03, 0.22), 0x6b7a90, [0, 0, 0.09]);
    f.prop = pad;
    return f;
  },
  // 영문학과: 주황 도포, 넓은 몸(힘 200), 단발, 베레모와 풀꽃(계급 초화전자), 펼친 책.
  english() {
    const f = base({ robe: 0xf47230, trim: 0xffe2b8, width: 1.18 });
    const hair = 0x7a4326;
    part(f.head, cap(0.595, 1.25), hair, [0, 0.02, -0.02], { rot: [-0.32, 0, 0] });
    part(f.head, ball(0.5), hair, [0, -0.08, -0.16], { scale: [1.16, 0.95, 0.9] });
    for (const s of [-1, 1]) part(f.head, ball(0.17), hair, [s * 0.5, -0.17, 0.03], { scale: [0.75, 1.45, 1] });
    const beret = group(f.head, 0.07, 0.53, -0.02);
    beret.rotation.z = -0.22;
    part(beret, ball(0.45), 0x8f3b2a, [0, 0.06, 0], { scale: [1.05, 0.36, 1] });
    part(beret, rod(0.02, 0.13), 0x8f3b2a, [0, 0.25, 0]);
    const flower = group(beret, -0.36, 0.1, 0.28);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      part(flower, ball(0.065), 0xffffff, [Math.cos(a) * 0.08, Math.sin(a) * 0.08, 0], { line: 0.01 });
    }
    part(flower, ball(0.05), 0xffc526, [0, 0, 0.045], { line: 0 });
    const book = group(f.left, -0.22, -0.25, 0.22);
    book.rotation.set(-0.35, 0.25, 0);
    for (const s of [-1, 1]) {
      const page = group(book);
      page.rotation.y = -s * 0.28;
      part(page, box(0.27, 0.36, 0.045), 0x5b2a1c, [s * 0.14, 0, -0.02]);
      part(page, box(0.24, 0.32, 0.02), 0xfff8e8, [s * 0.135, 0, 0.022], { line: 0 });
      for (const y of [0.08, 0.02, -0.04, -0.1])
        part(page, box(0.17, 0.014, 0.004), 0x8a8170, [s * 0.135, y, 0.035], { line: 0 });
    }
    return f;
  },
  // 심리학과: 청록 고깔 두건, 긴 옆머리, 뒤의 수평 고리(계급 초지평자), 흔들리는 추.
  psychology() {
    const f = base({ robe: 0x00a888, trim: 0xd6fff2, width: 1 });
    const hair = 0x3b2f5c;
    part(f.head, cap(0.585, 1.05), hair, [0, 0.01, 0], { rot: [-0.12, 0, 0] });
    for (const s of [-1, 1]) part(f.head, ball(0.12), hair, [s * 0.5, -0.2, 0.13], { scale: [0.6, 2, 0.8] });
    const hood = part(f.head, cap(0.65, 1.75), 0x00896f, [0, 0.02, -0.04], { rot: [-0.95, 0, 0] });
    hood.material.side = THREE.DoubleSide;
    const tip = group(f.head, 0, 0.55, -0.28);
    tip.rotation.x = -0.75;
    part(tip, cone(0.26, 0.6), 0x00896f, [0, 0.2, 0]);
    part(tip, ball(0.075), 0xffd45a, [0, 0.52, 0]);
    part(f.head, ring(0.8, 0.03), 0x3fd9bb, [0, 0.04, -0.42], { rot: [0, 0, 0], glow: true, line: 0.01 });
    const swing = group(f.left, -0.22, -0.3, 0.14);
    part(swing, rod(0.008, 0.36), ink, [0, -0.18, 0], { line: 0 });
    part(swing, ball(0.085), 0xffd45a, [0, -0.4, 0]);
    part(swing, ring(0.045, 0.01), ink, [0, -0.4, 0.085], { line: 0 });
    part(f.body, ring(0.075, 0.014), 0xffffff, [0, 0.66, 0.33], { rot: [-0.28, 0, 0], line: 0 });
    part(f.body, ring(0.032, 0.012), 0xffffff, [0, 0.66, 0.335], { rot: [-0.28, 0, 0], line: 0 });
    f.swing = swing;
    return f;
  },
};

function marker(root) {
  const m = group(root, 0.62, 2.05, 0.3);
  part(m, rod(0.055, 0.24), 0xe0342f, [0, 0.12, 0]);
  part(m, ball(0.065), 0xe0342f, [0, -0.09, 0]);
  return m;
}

// mode: hunt(사냥) · train(수련) · idle(대기·이동) · alert(확인 필요)
function pose(f, mode, t) {
  const { root, body, head, right, left, wisps, mouth, flag } = f;
  const beat = mode === "hunt" ? 5 : mode === "train" ? 6 : 1.8;
  const wave = Math.sin(t * beat);
  const alert = mode === "alert";
  root.rotation.y = -0.22 + Math.sin(t * 0.6) * 0.14;
  body.position.y =
    mode === "hunt" ? Math.abs(wave) * 0.07 : mode === "train" ? Math.abs(wave) * 0.13 : wave * 0.012;
  head.rotation.set(alert ? 0.3 : 0, 0, alert ? 0.16 : Math.sin(t * 0.9) * 0.04);
  right.rotation.set(0, 0, mode === "hunt" ? 0.25 + wave * 0.3 : alert ? -0.35 : wave * 0.03);
  left.rotation.set(0, 0, mode === "train" ? -0.5 - wave * 0.35 : alert ? 0.25 : -wave * 0.03);
  mouth.rotation.z = alert ? 0 : Math.PI;
  mouth.position.y = alert ? -0.25 : -0.2;
  flag.visible = alert;
  flag.position.y = 2.02 + Math.abs(Math.sin(t * 3)) * 0.07;
  wisps.forEach((w, i) => {
    const a = t * 2.4 + i * Math.PI;
    w.position.set(Math.cos(a) * 0.13, 0.57 + Math.sin(a * 1.3) * 0.06, Math.sin(a) * 0.13);
  });
  if (f.prop) f.prop.position.y = 0.66 + Math.sin(t * 1.7) * 0.05;
  if (f.swing) f.swing.rotation.z = Math.sin(t * 2.2) * 0.45;
}

const figures = new Map();
const still = matchMedia("(prefers-reduced-motion: reduce)");
let frame = 0;
let last = 0;

function draw(f, t) {
  pose(f, f.mode, t);
  f.renderer.render(f.scene, f.camera);
}
// 보이는 그림만 초당 30번까지 그린다. 그릴 것이 없으면 다음 프레임을 예약하지 않는다.
function loop(now) {
  frame = 0;
  if (now - last >= 33) {
    last = now;
    for (const f of figures.values()) if (f.visible) draw(f, now / 1000);
  }
  wake();
}
function wake() {
  if (frame || still.matches || document.hidden) return;
  if ([...figures.values()].some((f) => f.visible)) frame = requestAnimationFrame(loop);
}
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    cancelAnimationFrame(frame);
    frame = 0;
  } else wake();
});
still.addEventListener("change", () => {
  if (still.matches) for (const f of figures.values()) draw(f, 0);
  wake();
});
const seen = new IntersectionObserver((entries) => {
  for (const e of entries) {
    const f = [...figures.values()].find((x) => x.stage === e.target);
    if (!f) continue;
    f.visible = e.isIntersecting;
    if (f.visible) draw(f, 0);
  }
  wake();
});

// stage 안의 대체 그림을 3D 캔버스로 바꾼다. 실패하면 던지고 대체 그림이 남는다.
export function show(key, stage, mode) {
  let f = figures.get(key);
  if (!f) {
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(devicePixelRatio, 4));
    renderer.setSize(132, 160, false);
    f = builders[key]();
    f.flag = marker(f.root);
    f.renderer = renderer;
    f.stage = stage;
    f.scene = new THREE.Scene();
    const sun = new THREE.DirectionalLight(0xffffff, 1.9);
    sun.position.set(-2, 3, 4);
    f.scene.add(f.root, sun, new THREE.AmbientLight(0xffffff, 1.25));
    f.camera = new THREE.PerspectiveCamera(27, 132 / 160, 0.1, 30);
    f.camera.position.set(0, 1.55, 5.7);
    f.camera.lookAt(0, 1.14, 0);
    const fallback = [...stage.children];
    renderer.domElement.setAttribute("aria-hidden", "true");
    renderer.domElement.addEventListener("webglcontextlost", () => {
      f.visible = false;
      seen.unobserve(stage);
      figures.delete(key);
      stage.replaceChildren(...fallback);
    });
    stage.replaceChildren(renderer.domElement);
    figures.set(key, f);
    f.mode = mode;
    draw(f, 0);
    seen.observe(stage);
  } else if (f.mode !== mode) {
    f.mode = mode;
    draw(f, 0);
  }
  wake();
}
