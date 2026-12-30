// 游戏主逻辑：台面、玩家炮台、电子式输入、粒子物理与反应
const { ORBIT_ORDER, orbitCapacity, validOrbitCount, totalElectrons, validateSpecies, speciesSymbol, speciesColor, formatConfig, massOf, allowedCharges, activityOf, toSuperscript } = Chem;

// ---------- 基本状态 ----------
const canvas = document.getElementById('table');
const ctx = canvas.getContext('2d');
const W = canvas.width, H = canvas.height;
const CX = 300, CY = 300; // 主圆屏幕尺寸与位置同放大前（左/上边距 10px + 半径 290）
// 圆形盘面半径
const TABLE_R = 290;

// 玩家右侧的准备区（外框 + 内框），纵向压缩上抬，下沿不与创造区重叠
const DOCK = { x: 660, y: 60, w: 570, h: 340 };
const LAUNCH = { x: 675, y: 75, w: 300, h: 60 };
// 删除区：发射区旁边的回收框，进入的粒子淡出删除（与发射区同时重叠按发射处理）
const DELETE = { x: 990, y: 75, w: 225, h: 60 };
let dragging = null;

// 全部发射：准备区粒子逐个入队，从炮台前侧固定点按有空位先后射出
function launchAllDock() {
  const dockList = state.particles.filter((p) => p.zone === 'dock' && !p.dead);
  if (dockList.length === 0) return;
  dockList.forEach(enqueueLaunch);
  log(`已加入发射队列：${dockList.length} 个`);
}

// 发射区加热：6 挡温度按钮，影响晃动幅度并触发条件反应
let dockTemp = 25;
const HEAT_LEVELS = [25, 800, 1500, 3000, 6000, 10000];
document.querySelectorAll('#heatGrid button').forEach((b) => {
  b.addEventListener('click', () => {
    dockTemp = parseInt(b.dataset.temp, 10);
    document.querySelectorAll('#heatGrid button').forEach((x) =>
      x.classList.toggle('active', x === b));
    log(`发射区温度：${dockTemp} ℃`);
  });
});
document.getElementById('launchAllBtn').addEventListener('click', launchAllDock);

// 拖拽：按住发射区内的粒子拖动，松开时若在内框中则发射到主圆
canvas.addEventListener('mousedown', (e) => {
  const x = e.offsetX, y = e.offsetY;
  dragging = [...state.particles].reverse()
    .find((p) => p.zone === 'dock' && Math.hypot(p.x - x, p.y - y) <= p.r + 6) || null;
});
canvas.addEventListener('mousemove', (e) => {
  if (!dragging) return;
  dragging.x = Math.min(Math.max(e.offsetX, DOCK.x + dragging.r), DOCK.x + DOCK.w - dragging.r);
  dragging.y = Math.min(Math.max(e.offsetY, DOCK.y + dragging.r), DOCK.y + DOCK.h - dragging.r);
  dragging.vx = 0; dragging.vy = 0;
});
canvas.addEventListener('mouseup', () => {
  if (!dragging) return;
  const p = dragging; dragging = null;
  const overlap = (z) => p.x + p.r > z.x && p.x - p.r < z.x + z.w &&
                         p.y + p.r > z.y && p.y - p.r < z.y + z.h;
  // 只要粒子与内框有一点点重叠并松手，就算发射（含同时进入删除区：发射优先）
  if (overlap(LAUNCH)) {
    enqueueLaunch(p);
    log(`${p.sym} 已进入发射队列`);
  } else if (overlap(DELETE)) {
    // 仅进入删除区：淡出删除
    p.vanish = true;
    log(`${p.sym} 已移入删除区`);
  }
});

// 发射队列：从选中炮台前侧的固定点射出，被堆满则等待有空位
const launchQueue = [];
function enqueueLaunch(p) {
  p.zone = 'queue';
  p.fading = false; p.alpha = 1; p.gas = false; p.vanish = false;
  p.x = -1000; p.y = -1000; p.vx = 0; p.vy = 0;
  launchQueue.push(p);
}

function launchFromQueue() {
  while (launchQueue.length) {
    const p = launchQueue[0];
    // 发射口改为炮台本身的位置（圆边上）
    const tp = turretPos(state.myIndex, state.roomCount, state.selected);
    const occupied = state.particles.some((q) =>
      q.zone === 'table' && !q.fixed && q !== p && Math.hypot(q.x - tp.x, q.y - tp.y) < q.r + p.r + 2);
    if (occupied) return; // 堆满则等待有空位（固定粒子不算占用：重叠期由发射保护处理）
    p.zone = 'table';
    p.x = tp.x; p.y = tp.y;
    const vx = CX - tp.x, vy = CY - tp.y;
    const l = Math.hypot(vx, vy) || 1;
    p.vx = vx / l * 5; p.vy = vy / l * 5;
    // 刚发射：与固定粒子重叠期间不碰撞/不反应/不减速/不边界消失
    p.fresh = true;
    launchQueue.shift();
    log(`已发射 ${p.sym} 到主圆`);
  }
}

// 粒子球半径：按相对原子质量变化；地图 1.5 倍后球整体等比缩小（×2/3）
function ballRadius(m) {
  return Math.max(8, Math.min(40, Math.cbrt(m) * 13 * 2 / 3));
}

// ---------- 物种表：每种物质一个 id（=显示符号），记录分子/离子性质 ----------
// 球对象记录 sp（物种 id）+ 球体物理属性（x/y/v/m/r/zone），反应按物种 id 匹配
const SPECIES = {};
function defSp(id, P, m, q, color, kind, img, pts) {
  SPECIES[id] = { id, P, m, q, color, kind, img: !!img, pts: pts || null };
  return SPECIES[id];
}
// 元素中性原子（1..118）
for (let P = 1; P <= 118; P++) {
  defSp(speciesSymbol(P, 0), P, massOf(P), 0, speciesColor(P), 'atom');
}
// 单原子离子（现实中可稳定存在的价态）
for (let P = 1; P <= 118; P++) {
  for (const q of allowedCharges(P)) {
    if (q === 0) continue;
    defSp(speciesSymbol(P, q), P, massOf(P), q, speciesColor(P), 'ion');
  }
}
// 离子、分子、沉淀、气体
defSp('H⁺', 1, 1, 1, speciesColor(1), 'ion');
defSp('OH⁻', 8, 17, -1, '#4fc3f7', 'ion');
defSp('O²⁻', 8, 16, -2, speciesColor(8), 'ion');
defSp('H₂O', 1, 18, 0, '#4fc3f7', 'weak', false, { mp: 0, bp: 100 });
defSp('H₂CO₃', 6, 62, 0, '#b3e5fc', 'weak');
defSp('H₂', 1, 2, 0, '#dbe4ec', 'gas');
defSp('O₂', 8, 32, 0, '#dbe4ec', 'gas');
defSp('N₂', 7, 28, 0, '#dbe4ec', 'gas');
defSp('F₂', 9, 38, 0, '#dbe4ec', 'gas');
defSp('Cl₂', 17, 70, 0, '#dbe4ec', 'gas');
defSp('CO₂', 6, 44, 0, '#cfd8dc', 'gas');
defSp('CO₃²⁻', 6, 60, -2, '#c8d8e8', 'ion');
defSp('NO₃⁻', 7, 62, -1, '#c8e6c9', 'ion');
defSp('SO₄²⁻', 16, 96, -2, '#e8f0f8', 'ion');
defSp('AgCl', 47, 143, 0, '#eceff1', 'ppt');
defSp('PbCl₂', 82, 278, 0, '#e0e0e0', 'ppt');
defSp('BaSO₄', 56, 233, 0, '#f5f5f5', 'ppt');
defSp('CaSO₄', 20, 136, 0, '#eeeeee', 'ppt');
defSp('CaCO₃', 20, 100, 0, '#e8e8e8', 'ppt');
defSp('BaCO₃', 56, 197, 0, '#e8e8e8', 'ppt');
defSp('Na₂O', 11, 62, 0, '#cfd8dc', 'solid');
defSp('Na₂CO₃', 11, 106, 0, '#d9d9d9', 'solid');
// 常见可溶盐固体（"无"环境中离子对碰撞生成；含水环境中电离拆成离子）
defSp('NaCl', 11, 58, 0, '#eceff1', 'solid');
defSp('KCl', 19, 74, 0, '#eceff1', 'solid');
defSp('BaCl₂', 56, 208, 0, '#eceff1', 'solid');
defSp('CaCl₂', 20, 111, 0, '#eceff1', 'solid');
defSp('NaNO₃', 11, 85, 0, '#eceff1', 'solid');
defSp('KNO₃', 19, 101, 0, '#eceff1', 'solid');
defSp('Ba(NO₃)₂', 56, 261, 0, '#eceff1', 'solid');
defSp('Ca(NO₃)₂', 20, 164, 0, '#eceff1', 'solid');
defSp('NaOH', 11, 40, 0, '#eceff1', 'solid');
defSp('Na₂SO₄', 11, 142, 0, '#eceff1', 'solid');
// NiCo 系：HNiCo 恒为气体，NiCo/NiCo⁻ 恒为固体
defSp('NiCo', 28, 118, 0, '#7ea6b8', 'atom', true, { mp: Infinity, bp: Infinity });
defSp('NiCo⁻', 28, 118, -1, '#7ea6b8', 'ion', true, { mp: Infinity, bp: Infinity });
defSp('HNiCo', 28, 119, 0, '#7ea6b8', 'gas', true);

// 相态判定：气类恒为气；带相变点的按温度；沉淀/固体恒固；其余按液体
function phaseOf(sp, temp) {
  const d = SPECIES[sp];
  if (!d) return 'l';
  if (d.kind === 'gas') return 'g';
  const pts = d.pts;
  if (!pts) return (d.kind === 'solid' || d.kind === 'ppt') ? 's' : 'l';
  if (temp < pts.mp) return 's';
  if (temp < pts.bp) return 'l';
  return 'g';
}

// 按物种 id 造一个球（物理属性由调用方赋值）
function newBall(spId, x, y, zone) {
  const d = SPECIES[spId] || SPECIES.H;
  return {
    x, y, vx: 0, vy: 0,
    P: d.P, q: d.q, m: d.m, r: ballRadius(d.m),
    sp: d.id, sym: d.id, color: d.color, kind: d.kind,
    img: !!d.img, gas: d.kind === 'gas',
    phase: phaseOf(d.id, 25),
    alpha: 1, dead: false, zone,
  };
}

// 虚构元素球面图片（Node 测试环境无 Image）
const IMG_FILES = { 'NiCo': 'NiCo.jpg', 'NiCo⁻': 'NiCo-.jpg', 'HNiCo': 'HNiCo.jpg' };
const IMGS = {};
if (typeof Image !== 'undefined') {
  Object.keys(IMG_FILES).forEach((sym) => {
    const img = new Image();
    img.src = IMG_FILES[sym];
    IMGS[sym] = img;
  });
}

const state = {
  protons: 0,
  orbitIndex: 0,                 // 当前轨道索引（ORBIT_ORDER）
  maxOrbit: 0,                   // 曾到达过的最远轨道（用于显示范围）
  config: {},                    // { '1s': 2, ... }
  selected: 'left',              // 'left' | 'right'
  particles: [],                 // 台面上的粒子
  players: [],                   // 玩家角度由房间内序号决定
  myIndex: 0,
  roomCount: 1,
};

const TEMPERATURE = 25; // 默认 25 ℃

// ---------- 玩家与炮台 ----------
function playerAngle(i, n) {
  return Math.PI / 2 + (i / n) * Math.PI * 2; // 玩家 0 在正下方，围成一圈
}

function turretPos(i, n, side) {
  const a = playerAngle(i, n);
  // 炮台在自身位置左右各偏移一点，固定在圆盘边缘（左右以玩家视角为准）
  const off = side === 'left' ? 0.12 : -0.12;
  return {
    x: CX + Math.cos(a + off) * TABLE_R,
    y: CY + Math.sin(a + off) * TABLE_R,
  };
}

// 选中炮台前侧的固定发射点（沿炮口-中心连线、按球大小内收，更靠近炮台）
function turretFrontPoint(r) {
  const pos = turretPos(state.myIndex, state.roomCount, state.selected);
  const dx = CX - pos.x, dy = CY - pos.y;
  const l = Math.hypot(dx, dy) || 1;
  const d = TABLE_R - Math.max((r || 20) * 0.65, 8) - 2;
  return { x: pos.x + dx / l * d, y: pos.y + dy / l * d };
}

// 玩家边缘固定的小圈离子：亚铁离子×2、亚铜离子×2、+1 Cl 离子×2
// 大小按相对质量比例（约为实际球的一半）；可反应，反应后产物解除固定
const EDGE_DECO = [
  { sym: 'Fe²⁺', color: '#97a0aa', m: 56 },
  { sym: 'Fe²⁺', color: '#97a0aa', m: 56 },
  { sym: 'Cu⁺', color: '#c67a44', m: 64 },
  { sym: 'Cu⁺', color: '#c67a44', m: 64 },
  { sym: 'Cl⁺', color: '#cadda0', m: 35 },
  { sym: 'Cl⁺', color: '#cadda0', m: 35 },
];
// 按玩家人数在圆边生成固定离子（名单变化时重建）
function syncFixedDeco(n) {
  for (const p of state.particles) if (p.fixed) p.dead = true;
  for (let i = 0; i < n; i++) {
    const a = playerAngle(i, n);
    for (let d = 0; d < EDGE_DECO.length; d++) {
      const deco = EDGE_DECO[d];
      const r = ballRadius(deco.m) * 0.45;
      // 固定在玩家所在位置附近的圆边上
      const spread = (d / (EDGE_DECO.length - 1) - 0.5) * 0.9;
      const ang = a + spread;
      const sd = SPECIES[deco.sym] || { P: 26, q: 2 };
      state.particles.push({
        x: CX + Math.cos(ang) * (TABLE_R - r - 3),
        y: CY + Math.sin(ang) * (TABLE_R - r - 3),
        vx: 0, vy: 0,
        P: sd.P, q: sd.q, m: deco.m, r,
        sp: deco.sym, sym: deco.sym, color: deco.color, kind: 'ion',
        gas: false, phase: 's', fixed: true,
        alpha: 1, dead: false, zone: 'table',
      });
    }
  }
}

function updateRoster(count, myIndex) {
  state.roomCount = count;
  state.myIndex = myIndex;
  syncFixedDeco(count); // 名单变化：重建圆边固定离子
}
syncFixedDeco(1); // 初始默认 1 名玩家（单机）

// ---------- 输入：质子与电子式 ----------
const protonCountEl = document.getElementById('protonCount');
const protonBallsEl = document.getElementById('protonBalls');
const electronDisplay = document.getElementById('electronDisplay');
const orbitLabel = document.getElementById('orbitLabel');
const electronTotal = document.getElementById('electronTotal');
const logEl = document.getElementById('log');

function log(msg) {
  // 诊断：每条日志（含每个反应的方程式/离子式）同步输出到控制台
  console.log(msg);
  const div = document.createElement('div');
  div.textContent = msg;
  logEl.prepend(div);
  while (logEl.children.length > 5) logEl.removeChild(logEl.lastChild);
}

function renderProtons() {
  protonCountEl.textContent = state.protons;
  protonBallsEl.innerHTML = '';
  // 圈内最多画 30 个小球，超出用数字表示
  const n = Math.min(state.protons, 30);
  const R = 30;
  for (let i = 0; i < n; i++) {
    const b = document.createElement('div');
    b.className = 'pball';
    const a = (i / n) * Math.PI * 2;
    const rr = 8 + (i % 3) * 7;
    b.style.left = (42 + Math.cos(a) * rr - 4) + 'px';
    b.style.top = (42 + Math.sin(a) * rr - 4) + 'px';
    protonBallsEl.appendChild(b);
  }
}

function currentOrbit() {
  return ORBIT_ORDER[state.orbitIndex];
}

function renderConfig() {
  // 壳层树布局：每层一行（1..7），只显示存在的亚层；常驻全显示
  // 行内有电子正常显示，0 电子灰色，选中轨道高亮
  electronDisplay.innerHTML = '';
  const val = (orb) => state.config[orb] === undefined ? 0 : state.config[orb];
  for (let n = 1; n <= 7; n++) {
    const rowDiv = document.createElement('div');
    rowDiv.className = 'orb-row';
    ORBIT_ORDER.filter((orb) => orb[0] === String(n)).forEach((orb) => {
      const s = document.createElement('span');
      const cnt = val(orb);
      s.textContent = orb + toSuperscript(cnt);
      const cls = ['orb', 'sh' + n];
      if (orb === currentOrbit()) cls.push('sel');
      else if (cnt === 0) cls.push('zero');
      s.className = cls.join(' ');
      rowDiv.appendChild(s);
    });
    electronDisplay.appendChild(rowDiv);
  }
  orbitLabel.textContent = '当前轨道: ' + currentOrbit();
  // 圈右上角显示当前输入的电子总数，格式 e⁻:n（仅 - 为角标）
  let total = 0;
  for (const orb of ORBIT_ORDER) total += state.config[orb] || 0;
  electronTotal.innerHTML = 'e<sup>-</sup>:' + total;
}

function setOrbitValue(orb, value) {
  state.config[orb] = value;
  renderConfig();
}

// 数字输入规则：先往后叠加（如 1→10→106）；
// 叠加不合法则取末位数字重新开始（如 106→6）；末位也不合法才归 0
function inputDigit(d) {
  const orb = currentOrbit();
  const cur = state.config[orb] === undefined ? 0 : state.config[orb];
  const appended = cur * 10 + d;
  if (validOrbitCount(orb, appended) !== null) {
    setOrbitValue(orb, appended);
  } else if (validOrbitCount(orb, d) !== null) {
    setOrbitValue(orb, d);
    log(`${orb} 叠加 ${appended} 超容量，取末位 ${d}`);
  } else {
    setOrbitValue(orb, 0);
    log(`${orb} ${appended} 与末位 ${d} 均超容量（容量 ${orbitCapacity(orb)}），归 0`);
  }
}

// ---------- 键盘监听 ----------
document.addEventListener('keydown', (e) => {
  const k = e.key;
  // 选炮台：左 qazwsxedcrfvtg，右 yhbujnikmo,p
  if ('qazwsxedcrfvtg'.includes(k)) {
    state.selected = 'left'; log('选中左炮台'); return;
  }
  if ('yhbujnikmo,p'.includes(k)) {
    state.selected = 'right'; log('选中右炮台'); return;
  }
  // 质子增减：物理键盘 "=" 或 "+" 加；"-"、"_"、"—" 减
  // shift 或 ctrl 按住一次 ±5，ctrl+shift 一次 ±10
  if (k === '=' || k === '+') {
    e.preventDefault();
    const stepUp = (e.shiftKey && e.ctrlKey) ? 10 : (e.shiftKey || e.ctrlKey) ? 5 : 1;
    state.protons = Math.min(state.protons + stepUp, 118);
    renderProtons(); return;
  }
  if (k === '-' || k === '_' || k === '—') {
    e.preventDefault();
    const stepDown = (e.shiftKey && e.ctrlKey) ? 10 : (e.shiftKey || e.ctrlKey) ? 5 : 1;
    state.protons = Math.max(state.protons - stepDown, 0);
    renderProtons(); return;
  }
  // Tab：切到下一轨道（循环），离开时按轨道容量把电子补满
  if (k === 'Tab') {
    e.preventDefault();
    const leaving = currentOrbit();
    state.config[leaving] = orbitCapacity(leaving);
    state.orbitIndex = (state.orbitIndex + 1) % ORBIT_ORDER.length;
    state.maxOrbit = Math.max(state.maxOrbit, state.orbitIndex);
    renderConfig(); return;
  }
  // 右方向键：只切轨道，不补满
  if (k === 'ArrowRight') {
    e.preventDefault();
    state.orbitIndex = (state.orbitIndex + 1) % ORBIT_ORDER.length;
    state.maxOrbit = Math.max(state.maxOrbit, state.orbitIndex);
    renderConfig(); return;
  }
  // 左方向键：切到上一轨道（循环）
  if (k === 'ArrowLeft') {
    e.preventDefault();
    state.orbitIndex = (state.orbitIndex - 1 + ORBIT_ORDER.length) % ORBIT_ORDER.length;
    renderConfig(); return;
  }
  // 数字：设置当前轨道电子数（叠加→取末位→归0）
  if (/^[0-9]$/.test(k)) {
    inputDigit(parseInt(k, 10));
    return;
  }
  // Esc：清空全部电子与质子，选中轨道回到 1s
  if (k === 'Escape') {
    state.config = {};
    state.protons = 0;
    state.orbitIndex = 0;
    state.maxOrbit = 0;
    renderProtons();
    renderConfig(); return;
  }
  // Backspace：当前轨道归 0，光标往前挪一个轨道
  if (k === 'Backspace') {
    setOrbitValue(currentOrbit(), 0);
    state.orbitIndex = (state.orbitIndex - 1 + ORBIT_ORDER.length) % ORBIT_ORDER.length;
    renderConfig(); return;
  }
  // Enter：合成粒子
  if (k === 'Enter') {
    createParticle();
    return;
  }
  // L：全部发射
  if (k === 'l' || k === 'L') {
    launchAllDock();
    return;
  }
});

// ---------- 粒子合成 ----------
function createParticle() {
  const P = state.protons;
  if (P === 0) { log('质子数为 0，无法合成'); return; }
  // 未填电子即 E=0：按价态校验决定合法性（H⁺ 可行，其他元素 0 电子离子不合法）
  const E = totalElectrons(state.config);
  if (E === null) { log('电子式不合法，跳过'); clearInputs(); return; }
  const charge = validateSpecies(P, E);
  if (charge === null) {
    log(`P=${P}, E=${E} 不构成合法原子/粒子，跳过`);
    clearInputs();
    return;
  }
  // 生成的粒子落在发射框以外的准备区（大球不卡在内框）
  const r = ballRadius(massOf(P));
  const yMin = LAUNCH.y + LAUNCH.h + r + 6;
  const yMax = DOCK.y + DOCK.h - r - 4;
  const py = yMax > yMin ? yMin + Math.random() * (yMax - yMin) : Math.min(yMax, DOCK.y + DOCK.h - r - 4);
  const px = DOCK.x + r + 4 + Math.random() * Math.max(1, DOCK.w - r * 2 - 8);
  const p = {
    x: px, y: py,
    vx: (Math.random() - 0.5) * 1.5, vy: (Math.random() - 0.5) * 1.5,
    P, q: charge, m: massOf(P),
    sp: speciesSymbol(P, charge),
    sym: speciesSymbol(P, charge),
    color: speciesColor(P),
    kind: charge === 0 ? 'atom' : 'ion',
    gas: false, alpha: 1, dead: false, zone: 'dock',
  };
  p.r = r;
  state.particles.push(p);
  Net.send({ type: 'spawn', particle: { x: p.x, y: p.y, vx: p.vx, vy: p.vy, P: p.P, q: p.q, sym: p.sym, color: p.color } });
  log(`合成了 ${p.sym}`);
  clearInputs();
  ambientReact(p);
}

function clearInputs() {
  state.protons = 0;
  state.config = {};
  state.orbitIndex = 0; // 选中轨道回到 1s
  state.maxOrbit = 0;
  renderProtons();
  renderConfig();
}

// ---------- 环境（无 / 水 / 易溶盐溶液 / 酸碱溶液） ----------
let envMode = 'none';
let ambient = { mode: 'none', name: '', ions: [] };

// 各溶液的组成离子（P、q），多原子离子带自定义符号；m 用于背景大球相对尺寸
const AMBIENT_IONS = {
  'NaCl': [{ P: 11, q: 1, m: 23 }, { P: 17, q: -1, m: 35 }],
  'KNO₃': [{ P: 19, q: 1, m: 39 }, { P: 7, q: -2, sym: 'NO₃⁻', m: 62 }],
  'BaCl₂': [{ P: 56, q: 2, m: 56 }, { P: 17, q: -1, m: 35 }],
  'Na₂SO₄': [{ P: 11, q: 1, m: 23 }, { P: 16, q: -2, sym: 'SO₄²⁻', m: 96 }],
  'HCl': [{ P: 1, q: 1, m: 1 }, { P: 17, q: -1, m: 35 }],
  'NaOH': [{ P: 11, q: 1, m: 23 }, { P: 8, q: -2, sym: 'OH⁻', m: 17 }],
};

function ambientIonSym(ion) {
  return ion.sym || speciesSymbol(ion.P, ion.q);
}

// 巨型环境粒子错行铺满圆盘：尺寸按相对质量等比（约 150px），组成按溶质占比
function tileAmbient(ionDefs) {
  const ions = [];
  // 展开组成占比序列（如 BaCl₂：1 Ba²⁺ + 2 Cl⁻）
  const seq = [];
  ionDefs.forEach((def, i) => {
    const count = ionDefs.length === 1 ? 1 : Math.max(1, Math.abs(ionDefs[1 - i].q));
    for (let k = 0; k < count; k++) seq.push(def);
  });
  if (seq.length === 0) seq.push(ionDefs[0]);
  // 错行平铺：偶数行不偏移，奇数行偏移半格
  const S = 150;
  let row = 0;
  for (let y = CY - TABLE_R + 80; y <= CY + TABLE_R - 80; y += S, row++) {
    const offset = row % 2 === 0 ? 0 : S / 2;
    for (let x = CX - TABLE_R + 80 + offset; x <= CX + TABLE_R - 80; x += S) {
      const d = Math.hypot(x - CX, y - CY);
      if (d > TABLE_R - 60) continue;
      const def = seq[ions.length % seq.length];
      const m = def.m || 18;
      ions.push({
        sym: ambientIonSym(def),
        sp: ambientIonSym(def),
        color: speciesColor(def.P),
        x, y,
        r: Math.max(40, Math.min(75, Math.cbrt(m) * 20)),
        P: def.P, q: def.q,
      });
    }
  }
  return ions;
}

function setEnvironment(mode) {
  envMode = mode;
  ambient = { mode, name: '', ions: [] };
  if (mode === 'water') {
    ambient.name = 'H₂O';
    ambient.ions = tileAmbient([{ P: 1, q: 0, sym: 'H₂O', m: 18 }]);
  } else if (mode === 'salt' || mode === 'acidbase') {
    const pool = mode === 'salt' ? ['NaCl', 'KNO₃', 'BaCl₂', 'Na₂SO₄'] : ['HCl', 'NaOH'];
    ambient.name = pool[Math.floor(Math.random() * pool.length)];
    ambient.ions = tileAmbient(AMBIENT_IONS[ambient.name]);
  }
  // 进场清理：溶液中已存在的 H₂O / H⁺ / OH⁻ / 对应盐电离离子直接消失（准备区保留）
  const gone = new Set();
  if (envMode !== 'none') gone.add('H₂O'); // 溶剂水：环境非无时属于环境粒子
  ambient.ions.forEach((ion) => gone.add(ion.sym));
  state.particles = state.particles.filter((p) => p.zone === 'dock' || !gone.has(p.sym));
  // 环境改变：刷新所有表区粒子的环境判定（与环境粒子试探反应、去除环境组分）
  state.particles.filter((p) => p.zone === 'table' && !p.fading).forEach((p) => checkAmbientReactions(p));
  document.querySelectorAll('#envBar button').forEach((b) => {
    b.classList.toggle('active', b.dataset.env === mode);
  });
  log('环境切换：' + (mode === 'none' ? '无' : (mode === 'water' ? '水' : ambient.name + ' 溶液')));
}

// 出生检测：当前环境下属于环境组分（溶剂水 + 该溶液自身离子）的物质不应以实体粒子存在
function isAmbientSpecies(sym) {
  if (envMode === 'none') return false;
  if (sym === 'H₂O') return true; // 溶剂：只要环境不是无，水就是环境粒子
  return ambient.ions.some((ion) => ion.sym === sym);
}

// 在粒子附近按物种 id 生成一个新粒子并返回
function spawnParticleNear(p, spId) {
  const d = SPECIES[spId] || { P: 1, q: 0, m: 17, color: '#dbe4ec', kind: 'molecule' };
  const ang = Math.random() * Math.PI * 2;
  const np = {
    x: p.x + Math.cos(ang) * (p.r + 14),
    y: p.y + Math.sin(ang) * (p.r + 14),
    vx: (Math.random() - 0.5) * 2, vy: (Math.random() - 0.5) * 2,
    P: d.P, q: d.q, m: d.m,
    r: ballRadius(d.m),
    sp: d.id, sym: d.id, color: d.color, kind: d.kind || 'molecule',
    img: !!d.img, gas: d.kind === 'gas',
    alpha: 1, dead: false, zone: 'table',
  };
  if (np.gas) { np.vx *= 0.3; np.vy = -1; }
  state.particles.push(np);
  if (p.zone === 'table') checkAmbientReactions(np);
  return np;
}

// 把球 p 转变为物种 spId（物质性质取自物种表；位置/速度保持）
function makeSp(p, spId) {
  const d = SPECIES[spId];
  p.sp = spId; p.sym = spId;
  if (d) {
    p.P = d.P; p.q = d.q; p.m = d.m; p.r = ballRadius(d.m);
    p.color = d.color; p.kind = d.kind; p.img = !!d.img; p.gas = d.kind === 'gas';
    if (p.gas) { p.vx *= 0.3; p.vy = -1; }
  }
  return p;
}

// 试探判断：两球按当前规则是否会发生反应（与 reactCore 规则一一对应，只判不执行）
function wouldReact(a, b) {
  // 同种中性裸原子 → 双原子气体
  if (a.q === 0 && b.q === 0 && a.P === b.P && !a.gas && !b.gas &&
      a.sym === speciesSymbol(a.P, 0) && DIATOMIC[a.P]) return true;
  // Ni + Co → NiCo
  if (a.q === 0 && b.q === 0 && ((a.P === 28 && b.P === 27) || (a.P === 27 && b.P === 28))) return true;
  // 氧化还原（还原剂须为裸原子；含 H⁺ 特例）
  if (a.q === 0 && b.q > 0 && a.sym === speciesSymbol(a.P, 0) &&
      activityOf(a.P) > activityOf(b.P) && activityOf(b.P) >= 0) return true;
  if (b.q === 0 && a.q > 0 && b.sym === speciesSymbol(b.P, 0) &&
      activityOf(b.P) > activityOf(a.P) && activityOf(a.P) >= 0) return true;
  // 燃烧
  if ((a.P === 6 && a.q === 0 && b.gas && b.sym === 'O₂') ||
      (b.P === 6 && b.q === 0 && a.gas && a.sym === 'O₂')) return true;
  // 活泼金属 + 水
  if ((a.sym === 'H₂O' && b.q === 0 && b.sym === speciesSymbol(b.P, 0) && activityOf(b.P) > 6) ||
      (b.sym === 'H₂O' && a.q === 0 && a.sym === speciesSymbol(a.P, 0) && activityOf(a.P) > 6)) return true;
  // NiCo 系
  if (a.sym === 'NiCo' || b.sym === 'NiCo') {
    const other = a.sym === 'NiCo' ? b : a;
    if ((other.q === 0 && other.P !== 28 && other.P !== 27 && activityOf(other.P) >= 0) || other.q < 0) return true;
  }
  if ((a.sym === 'H⁺' && b.sym === 'NiCo⁻') || (b.sym === 'H⁺' && a.sym === 'NiCo⁻')) return true;
  // OH⁻ 生成
  if (!splitting('OH⁻', a.zone) &&
      ((isIon(a, 1, 1) && isIon(b, 8, -2)) || (isIon(a, 8, -2) && isIon(b, 1, 1)))) return true;
  // H₂O 生成
  if ((isIon(a, 1, 1) && b.sym === 'OH⁻') || (isIon(b, 1, 1) && a.sym === 'OH⁻')) return true;
  // 多原子离子合成
  const POLY = [
    { P: 6, q: 4, os: 3, sp: 'CO₃²⁻' },
    { P: 16, q: 6, os: 4, sp: 'SO₄²⁻' },
    { P: 7, q: 5, os: 3, sp: 'NO₃⁻' },
  ];
  for (const r of POLY) {
    if (splitting(r.sp, a.zone)) continue;
    const isCore = isIon(a, r.P, r.q) || isIon(b, r.P, r.q);
    const isO = isIon(a, 8, -2) || isIon(b, 8, -2);
    if (isCore && isO) {
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      const extras = state.particles.filter((p) =>
        p !== a && p !== b && !p.dead && isIon(p, 8, -2) &&
        Math.hypot(p.x - mx, p.y - my) < 130);
      if (extras.length >= r.os - 1) return true;
    }
  }
  // 沉淀
  const PRECIPITATES = [
    { x: { P: 47, q: 1, sym: 'Ag⁺' }, y: { P: 17, q: -1, sym: 'Cl⁻' } },
    { x: { P: 82, q: 2, sym: 'Pb²⁺' }, y: { P: 17, q: -1, sym: 'Cl⁻' } },
    { x: { P: 56, q: 2, sym: 'Ba²⁺' }, y: { P: 16, q: -2, sym: 'SO₄²⁻' } },
    { x: { P: 20, q: 2, sym: 'Ca²⁺' }, y: { P: 16, q: -2, sym: 'SO₄²⁻' } },
    { x: { P: 20, q: 2, sym: 'Ca²⁺' }, y: { P: 8, q: -2, sym: 'CO₃²⁻' } },
    { x: { P: 56, q: 2, sym: 'Ba²⁺' }, y: { P: 8, q: -2, sym: 'CO₃²⁻' } },
  ];
  for (const r of PRECIPITATES) {
    const hit = (p, ion) => ion.sym ? p.sym === ion.sym : isIon(p, ion.P, ion.q);
    if ((hit(a, r.x) && hit(b, r.y)) || (hit(a, r.y) && hit(b, r.x))) return true;
  }
  // 弱酸
  if ((isIon(a, 1, 1) && b.sym === 'CO₃²⁻') || (isIon(b, 1, 1) && a.sym === 'CO₃²⁻')) {
    if (findNearby((p) => p !== a && p !== b && !p.dead && isIon(p, 1, 1),
      (a.x + b.x) / 2, (a.y + b.y) / 2)) return true;
  }
  // 碳酸盐沉淀酸溶（沉淀反应的逆反应）
  const CARBONATES = ['CaCO₃', 'BaCO₃'];
  if ((CARBONATES.includes(a.sp) && b.sp === 'H⁺') || (CARBONATES.includes(b.sp) && a.sp === 'H⁺')) {
    if (findNearby((p) => p !== a && p !== b && !p.dead && p.sp === 'H⁺',
      (a.x + b.x) / 2, (a.y + b.y) / 2)) return true;
  }
  return false;
}

// 环境粒子探针：淡入→与新生粒子反应→（无反应则）淡出
const ambientProbes = [];

// 可溶盐在含水环境中电离拆成离子（强电解质；不能拆的沉淀不管）
const DISSOLVE = {
  'NaCl': ['Na⁺', 'Cl⁻'],
  'KCl': ['K⁺', 'Cl⁻'],
  'BaCl₂': ['Ba²⁺', 'Cl⁻', 'Cl⁻'],
  'CaCl₂': ['Ca²⁺', 'Cl⁻', 'Cl⁻'],
  'NaNO₃': ['Na⁺', 'NO₃⁻'],
  'KNO₃': ['K⁺', 'NO₃⁻'],
  'Ba(NO₃)₂': ['Ba²⁺', 'NO₃⁻', 'NO₃⁻'],
  'Ca(NO₃)₂': ['Ca²⁺', 'NO₃⁻', 'NO₃⁻'],
  'NaOH': ['Na⁺', 'OH⁻'],
  'Na₂CO₃': ['Na⁺', 'Na⁺', 'CO₃²⁻'],
  'Na₂SO₄': ['Na⁺', 'Na⁺', 'SO₄²⁻'],
};

function checkAmbientReactions(np) {
  if (envMode === 'none' || np.zone !== 'table' || np.dead) return;
  // 含水环境：可溶盐固体优先电离拆成离子（淡入；不能拆的沉淀不管）
  if (DISSOLVE[np.sp]) {
    const ions = DISSOLVE[np.sp];
    ions.forEach((spId, i) => {
      const b = newBall(spId, np.x + (i - ions.length / 2) * 16, np.y + (Math.random() - 0.5) * 14, 'table');
      b.alpha = 0;
      b.fadeIn = true;
      state.particles.push(b);
    });
    np.dead = true;
    return;
  }
  // 环境组分本体（如水环境中的 H₂O）：淡出消失
  if (isAmbientSpecies(np.sp)) { np.vanish = true; return; }
  // 试探反应探针：每种环境离子只挂一个，且只有实际会反应的才淡入
  if (np.ambientChecked) return;
  np.ambientChecked = true;
  const seen = new Set();
  for (const ion of ambient.ions) {
    const sym = ion.sym || speciesSymbol(ion.P, ion.q);
    if (seen.has(sym) || sym === np.sp) continue;
    seen.add(sym);
    const offX = (Math.random() - 0.5) * np.r * 2;
    const offY = (Math.random() - 0.5) * np.r * 2;
    const ball = newBall(sym, np.x + offX, np.y + offY, 'table');
    if (!wouldReact(np, ball)) continue; // 不会反应的环境粒子不出现
    ambientProbes.push({ np, offX, offY, alpha: 0, state: 'in', ball });
  }
}

// 探针动画：淡入（in）→反应（test）→淡出（out）
function updateAmbientProbes() {
  for (let i = ambientProbes.length - 1; i >= 0; i--) {
    const pr = ambientProbes[i];
    const np = pr.np;
    if (np.dead || np.zone !== 'table') { ambientProbes.splice(i, 1); continue; }
    pr.ball.x = np.x + pr.offX;
    pr.ball.y = np.y + pr.offY;
    if (pr.state === 'in') {
      pr.alpha += 0.08;
      if (pr.alpha >= 1) { pr.alpha = 1; pr.state = 'test'; }
    } else if (pr.state === 'test') {
      pr.state = 'out';
      const before = np.sp + '|' + np.q;
      react(np, pr.ball);
      if (np.dead || np.sp + '|' + np.q !== before) {
        // 反应发生：环境粒子被消耗；其转化出的新物质（如 H₂↑、金属单质）保留为实体
        if (!pr.ball.dead) state.particles.push(pr.ball);
        ambientProbes.splice(i, 1);
        continue;
      }
    } else { // out
      pr.alpha -= 0.08;
      if (pr.alpha <= 0) ambientProbes.splice(i, 1);
    }
  }
}

// 环境即时反应：能与环境粒子反应的，在周围出现对应粒子并立刻反应
function ambientReact(p) {
  if (p.zone !== 'table' || p.fading) return;
  const symOf = (d) => d.sym || speciesSymbol(d.P, d.q);
  const ambientHas = (sym) => ambient.ions.some((i) => i.sym === sym);

  if (envMode === 'water') {
    // 活泼金属遇水：金属 → 阳离子，出现 OH⁻ 和 H₂
    if (p.q === 0 && [3, 11, 19, 20].includes(p.P)) {
      const old = p.sym;
      p.q = 1; p.sym = speciesSymbol(p.P, 1); p.color = speciesColor(p.P);
      spawnParticleNear(p, 'OH⁻');
      spawnParticleNear(p, 'H₂');
      log(`水环境：${old} + H₂O → ${p.sym} + OH⁻ + H₂↑`);
    }
  } else if (envMode === 'salt') {
    // 与溶液中的离子生成沉淀
    const rules = [
      { pP: 47, pq: 1, ion: 'Cl⁻', ppt: 'AgCl', color: '#eceff1' },
      { pP: 82, pq: 2, ion: 'Cl⁻', ppt: 'PbCl₂', color: '#e0e0e0' },
      { pP: 56, pq: 2, ion: 'SO₄²⁻', ppt: 'BaSO₄', color: '#f5f5f5' },
      { pP: 20, pq: 2, ion: 'SO₄²⁻', ppt: 'CaSO₄', color: '#eeeeee' },
    ];
    for (const r of rules) {
      if (isIon(p, r.pP, r.pq) && ambientHas(r.ion)) {
        spawnParticleNear(p, { sym: r.ion, color: '#b0bec5', P: 17, q: -1, m: 35 });
        p.sym = r.ppt; p.color = r.color; p.q = 0;
        log(`反应：${speciesSymbol(r.pP, r.pq)} + ${r.ion} → ${r.ppt}↓`);
        return;
      }
    }
  } else if (envMode === 'acidbase') {
    const hasH = ambientHas('H⁺'), hasOH = ambientHas('OH⁻');
    // 碱：H⁺ 与溶液中的 OH⁻ 立即中和
    if (hasOH && p.P === 1 && p.q === 1) {
      spawnParticleNear(p, 'OH⁻');
      return; // 靠近后由通用规则生成 H₂O
    }
    // 酸：活泼金属 + H⁺ → 盐离子 + H₂
    if (hasH && p.q === 0 && activityOf(p.P) > 6) {
      spawnParticleNear(p, 'H⁺');
      const old = p.sym;
      p.q = 1; p.sym = speciesSymbol(p.P, 1); p.color = speciesColor(p.P);
      spawnParticleNear(p, 'H₂');
      log(`酸环境：${old} + H⁺ → ${p.sym} + H₂↑`);
      return;
    }
    // 碳酸根遇酸 → H₂O + CO₂↑
    if (hasH && p.sym === 'CO₃²⁻') {
      spawnParticleNear(p, 'H₂O');
      const np = spawnParticleNear(p, 'CO₂');
      p.sym = 'H₂O'; p.color = '#4fc3f7'; p.q = 0; p.gas = false;
      log('酸环境：CO₃²⁻ + 2H⁺ → H₂O + CO₂↑');
      void np;
      return;
    }
  }
}

// 定期让场上所有粒子尝试与环境反应
setInterval(() => {
  state.particles.forEach(ambientReact);
}, 1500);

// 环境切换按钮
document.querySelectorAll('#envBar button').forEach((b) => {
  b.addEventListener('click', () => setEnvironment(b.dataset.env));
});

// ---------- 物理与反应 ----------
const COULOMB = 225;    // 库仑力系数（调参用）
const DIATOMIC = { 1: 'H₂', 7: 'N₂', 8: 'O₂', 9: 'F₂', 17: 'Cl₂' };

// 原子团拆分温度表：准备区达到温度时原子团分解为组成离子（电荷守恒），同时抑制其再合成
const SPLIT_TEMP = { 'CO₃²⁻': 1500, 'NO₃⁻': 3000, 'SO₄²⁻': 6000, 'OH⁻': 10000 };
const SPLITS = {
  'CO₃²⁻': { P: 6, q: 4, m: 12, sym: 'C⁴⁺', os: 3 },
  'NO₃⁻': { P: 7, q: 5, m: 14, sym: 'N⁵⁺', os: 3 },
  'SO₄²⁻': { P: 16, q: 6, m: 32, sym: 'S⁶⁺', os: 4 },
  'OH⁻': { P: 1, q: 1, m: 1, sym: 'H⁺', os: 1 },
};
function splitting(sym, zone) {
  return zone === 'dock' && dockTemp >= (SPLIT_TEMP[sym] || Infinity);
}

function applyPhysics() {
  launchFromQueue(); // 发射队列逐个出
  updateAmbientProbes(); // 环境粒子探针：淡入→反应→淡出
  const table = state.particles.filter((p) => p.zone === 'table');
  const dock = state.particles.filter((p) => p.zone === 'dock');
  const ps = table;

  // 库仑力、碰撞与反应：主圆内与发射区内各自进行（跨区不互相作用）
  for (let i = 0; i < state.particles.length; i++) {
    const a = state.particles[i];
    for (let j = i + 1; j < state.particles.length; j++) {
      const b = state.particles[j];
      if (a.zone !== b.zone) continue; // 主圆与发射区互不作用
      if (a.fresh || b.fresh) continue; // 刚发射的粒子：不碰撞、不反应
      const dx = b.x - a.x, dy = b.y - a.y;
      const r2 = dx * dx + dy * dy + 100; // 软化
      const r = Math.sqrt(r2);
      let f = (COULOMB * a.q * b.q) / r2;
      f = Math.max(-2.5, Math.min(2.5, f)); // 限幅
      // 加速度 a = F / m（m 为相对原子质量）
      const fx = (dx / r) * f, fy = (dy / r) * f;
      a.vx -= fx / a.m; a.vy -= fy / a.m;
      b.vx += fx / b.m; b.vy += fy / b.m;
      // 球体碰撞：按质量弹性碰撞，并检查反应
      if (r < a.r + b.r) {
        if (!a.fixed && !b.fixed) elasticCollide(a, b, r); // 固定粒子不动：只反应不碰撞
        react(a, b);
      }
    }
  }
  for (const p of ps) {
    // 固定粒子：位置恒定，不参与运动/摩擦/边界消失（可参与反应，见碰撞环节）
    if (p.fixed) { p.vx = 0; p.vy = 0; continue; }
    // 刚发射：与固定粒子重叠期间直线飞出（不减速、不受力、不边界消失）
    if (p.fresh) {
      const touchingFixed = state.particles.some((q) =>
        q.fixed && !q.dead && Math.hypot(q.x - p.x, q.y - p.y) < q.r + p.r + 2);
      if (touchingFixed) {
        p.x += p.vx; p.y += p.vy;
        continue;
      }
      p.fresh = false; // 离开固定粒子：恢复正常反应与减速
      if (p.zone === 'table') checkAmbientReactions(p);
    }
    // 随机运动：很小的随机加速度，只在附近轻微晃动（质量小的稍活跃）
    const jitter = 0.04 * Math.min(2, 30 / p.m + 0.6);
    p.vx += (Math.random() - 0.5) * jitter;
    p.vy += (Math.random() - 0.5) * jitter;
    // 离子（非气体）轻微向中心，气体自然向四周扩散（幅度明显大于离子内聚）
    if (!p.fading) {
      const rd = Math.hypot(p.x - CX, p.y - CY) || 1;
      const dir = p.gas ? 0.12 : -0.04;
      p.vx += (p.x - CX) / rd * dir;
      p.vy += (p.y - CY) / rd * dir;
    }
    // 发射口（选中炮台前侧）附近的粒子有远离的趋势，避免堆叠
    const fp = turretFrontPoint();
    const pd = Math.hypot(p.x - fp.x, p.y - fp.y);
    if (pd > 1 && pd < 140) {
      p.vx += (p.x - fp.x) / pd * 0.05;
      p.vy += (p.y - fp.y) / pd * 0.05;
    }
    p.vx *= 0.985; p.vy *= 0.985;
    p.x += p.vx; p.y += p.vy;
    if (p.gas) {
      p.vy -= 0.15; // 气体上浮并自然外扩；只有脱离边界（进入淡出）才消失
    }
    // 电离产物淡入
    if (p.fadeIn) {
      p.alpha += 0.08;
      if (p.alpha >= 1) { p.alpha = 1; p.fadeIn = false; }
    }
    // 环境组分去除：淡出消失（不参与后续反应与物理）
    if (p.vanish) {
      p.alpha -= 0.06;
      if (p.alpha <= 0) p.dead = true;
    }
    // 出边界：开始淡出并向下落下
    const d = Math.hypot(p.x - CX, p.y - CY);
    if (d > TABLE_R - p.r * 0.6) p.fading = true;
    if (p.fading) {
      p.vy += 0.3;
      p.alpha -= 0.03;
      if (p.y - p.r > H || p.alpha <= 0) p.dead = true;
    }
  }

  // 拖拽发射区内：随温度轻微晃动并在框内弹跳
  const thermal = Math.sqrt(dockTemp / 25);
  for (const p of dock) {
    // 删除区淡出中的粒子：透明度衰减，结束后移除（释放内存）
    if (p.vanish) {
      p.alpha -= 0.06;
      if (p.alpha <= 0) p.dead = true;
      continue;
    }
    if (p === dragging) continue;
    p.vx += (Math.random() - 0.5) * 0.04 * thermal;
    p.vy += (Math.random() - 0.5) * 0.04 * thermal;
    p.vx *= 0.9; p.vy *= 0.9;
    p.x += p.vx; p.y += p.vy;
    // 准备区内无物质损失：任何物质都保留（含 H₂O），不自然消亡
    // 分解：≥1500 ℃ Na₂CO₃ 分解为 Na₂O + CO₂
    if (dockTemp >= 1500 && p.sym === 'Na₂CO₃') {
      p.sym = 'Na₂O'; p.color = '#cfd8dc';
      state.particles.push({
        x: p.x + p.r, y: p.y - p.r, vx: 0, vy: 0,
        P: 6, q: 0, m: 44, r: ballRadius(44), sym: 'CO₂',
        color: '#cfd8dc', gas: true, alpha: 0.7, dead: false, zone: 'dock',
      });
      log('高温分解：Na₂CO₃ → Na₂O + CO₂↑');
    }
    // 原子团拆分：准备区温度足够高时，原子团分解为组成离子（电荷守恒）
    const sp = SPLITS[p.sym];
    if (sp && dockTemp >= sp.at) {
      const old = p.sym;
      p.P = sp.P; p.q = sp.q; p.m = sp.m; p.r = ballRadius(sp.m);
      p.sym = sp.sym; p.color = speciesColor(sp.P);
      for (let i = 0; i < sp.os; i++) {
        state.particles.push({
          x: p.x + (Math.random() - 0.5) * p.r * 2, y: p.y + (Math.random() - 0.5) * p.r * 2,
          vx: (Math.random() - 0.5) * 2, vy: (Math.random() - 0.5) * 2,
          P: 8, q: -2, m: 16, r: ballRadius(16), sym: speciesSymbol(8, -2),
          color: speciesColor(8), gas: false, alpha: 1, dead: false, zone: 'dock',
        });
      }
      log(`高温拆分：${old} → ${p.sym} + ${sp.os}O²⁻`);
    }
    // 相态记录：随准备区温度变化（固/液/气），气态会上浮
    const sd = SPECIES[p.sp];
    if (sd && (sd.pts || sd.kind === 'gas')) {
      p.phase = phaseOf(p.sp, dockTemp);
      p.gas = p.phase === 'g';
    }
    // 准备区内无物质损失：粒子不会自然消亡
    const lo = DOCK.x + p.r, hiX = DOCK.x + DOCK.w - p.r;
    const loY = DOCK.y + p.r, hiY = DOCK.y + DOCK.h - p.r;
    if (p.x < lo) { p.x = lo; p.vx = Math.abs(p.vx); }
    if (p.x > hiX) { p.x = hiX; p.vx = -Math.abs(p.vx); }
    if (p.y < loY) { p.y = loY; p.vy = Math.abs(p.vy); }
    if (p.y > hiY) { p.y = hiY; p.vy = -Math.abs(p.vy); }
    // 不能跨越黄色内框：按圆心到框的最近点推开，任何一侧都不会瞬移
    const nx = Math.max(LAUNCH.x, Math.min(p.x, LAUNCH.x + LAUNCH.w));
    const ny = Math.max(LAUNCH.y, Math.min(p.y, LAUNCH.y + LAUNCH.h));
    let ddx = p.x - nx, ddy = p.y - ny;
    let dd = Math.hypot(ddx, ddy);
    if (dd < p.r) {
      if (dd === 0) { ddx = 0; ddy = 1; dd = 1; } // 圆心在框内：向下推出
      const push = p.r - dd;      p.x += ddx / dd * push;
      p.y += ddy / dd * push;
      const vn = p.vx * (ddx / dd) + p.vy * (ddy / dd);
      if (vn < 0) { p.vx -= 2 * vn * (ddx / dd); p.vy -= 2 * vn * (ddy / dd); }
    }
  }

  state.particles = state.particles.filter((p) => !p.dead);
}

// 一维弹性碰撞（沿碰撞法线方向，按质量分配动量）
function elasticCollide(a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const nx = dx / len, ny = dy / len;
  const rel = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny; // 相互接近速度
  if (rel <= 0) return; // 正在分离
  const ma = a.m, mb = b.m;
  const imp = (2 * rel) / (ma + mb);
  a.vx -= imp * mb * nx; a.vy -= imp * mb * ny;
  b.vx += imp * ma * nx; b.vy += imp * ma * ny;
  // 分离重叠部分
  const overlap = a.r + b.r - len;
  if (overlap > 0) {
    const total = ma + mb;
    a.x -= nx * overlap * (mb / total); a.y -= ny * overlap * (mb / total);
    b.x += nx * overlap * (ma / total); b.y += ny * overlap * (ma / total);
  }
}

function isIon(p, P, q) { return p.P === P && p.q === q; }

// 在 (x,y) 附近找一个满足条件的粒子
function findNearby(pred, x, y) {
  return state.particles.find((p) => pred(p) && Math.hypot(p.x - x, p.y - y) < 130);
}

function reactCore(a, b) {
  // 同种中性裸原子 → 双原子气体（气体分子/其他分子不参与，避免 H₂+H₂ 反复触发）
  if (a.q === 0 && b.q === 0 && a.P === b.P && !a.gas && !b.gas &&
      a.sym === speciesSymbol(a.P, 0) && DIATOMIC[a.P]) {
    const el = a.sym; // 日志要用反应前的原子符号（makeGas 会把 a 改成气体分子）
    makeGas(a, DIATOMIC[a.P], a.m * 2);
    b.dead = true;
    log(`反应：2${el} → ${DIATOMIC[a.P]}↑`);
    return;
  }
  // Ni + Co → 虚构元素 NiCo（球面显示图片）
  if (a.q === 0 && b.q === 0 && ((a.P === 28 && b.P === 27) || (a.P === 27 && b.P === 28))) {
    a.m += b.m;
    a.r = ballRadius(a.m);
    fuse(a, b, { sym: 'NiCo', m: a.m, q: 0, color: '#7ea6b8' });
    a.img = true;
    log('反应：Ni + Co → NiCo（虚构元素）');
    return;
  }
  // 氧化还原：电子得失按显示电荷推算（阳离子得到其电荷数的电子还原为原子）
  // 特例：H⁺ 被活泼金属还原直接得到 H₂↑ 气体（金属 + 酸 → 盐 + 氢气）
  // 还原剂必须是裸原子（堵住 H₂O 等中性分子被当成还原剂的漏洞）
  if (a.q === 0 && b.q > 0 && a.sym === speciesSymbol(a.P, 0) &&
      activityOf(a.P) > activityOf(b.P) && activityOf(b.P) >= 0) {
    const t = b.q;
    const red = a.sym, ox = b.sym;
    if (b.P === 1) {
      a.q += t; a.sym = speciesSymbol(a.P, a.q); a.color = speciesColor(a.P);
      makeGas(b, 'H₂');
      log(`反应：${red} + ${ox} → ${a.sym} + H₂↑`);
      return;
    }
    a.q += t; a.sp = a.sym = speciesSymbol(a.P, a.q); a.color = speciesColor(a.P);
    b.q -= t; b.sp = b.sym = speciesSymbol(b.P, b.q); b.color = speciesColor(b.P);
    log(`反应：${red} + ${ox} → ${a.sym} + ${b.sym}（转移 ${t} 个电子）`);
    return;
  }
  if (b.q === 0 && a.q > 0 && b.sym === speciesSymbol(b.P, 0) &&
      activityOf(b.P) > activityOf(a.P) && activityOf(a.P) >= 0) {
    const t = a.q;
    const red = b.sym, ox = a.sym;
    if (a.P === 1) {
      b.q += t; b.sp = b.sym = speciesSymbol(b.P, b.q); b.color = speciesColor(b.P);
      makeGas(a, 'H₂');
      log(`反应：${red} + ${ox} → ${b.sym} + H₂↑`);
      return;
    }
    a.q -= t; a.sp = a.sym = speciesSymbol(a.P, a.q); a.color = speciesColor(a.P);
    b.q += t; b.sym = speciesSymbol(b.P, b.q); b.color = speciesColor(b.P);
    log(`反应：${red} + ${ox} → ${b.sym} + ${a.sym}（转移 ${t} 个电子）`);
    return;
  }
  // 燃烧：碳 + 氧气 → 二氧化碳（气体）
  if ((a.P === 6 && a.q === 0 && b.gas && b.sym === 'O₂') ||
      (b.P === 6 && b.q === 0 && a.gas && a.sym === 'O₂')) {
    const fuel = a.P === 6 ? a : b;
    const ox = a.P === 6 ? b : a;
    makeGas(fuel, 'CO₂', 44);
    ox.dead = true;
    log('反应：C + O₂ → CO₂↑');
    return;
  }
  // 活泼金属 + 水 → 金属离子 + OH⁻ + H₂↑（金属必须是裸原子；电子得失：金属失 1 个电子）
  if ((a.sym === 'H₂O' && b.q === 0 && b.sym === speciesSymbol(b.P, 0) && activityOf(b.P) > 6) ||
      (b.sym === 'H₂O' && a.q === 0 && a.sym === speciesSymbol(a.P, 0) && activityOf(a.P) > 6)) {
    const metal = a.sym === 'H₂O' ? b : a;
    const water = metal === a ? b : a;
    const old = metal.sym;
    metal.q += 1; metal.sp = metal.sym = speciesSymbol(metal.P, metal.q); metal.color = speciesColor(metal.P);
    water.q = -1; water.sp = water.sym = 'OH⁻'; water.color = '#4fc3f7'; water.m = 17;
    water.r = ballRadius(17); water.P = 8;
    spawnParticleNear(water, 'H₂');
    log(`反应：${old} + H₂O → ${metal.sym} + OH⁻ + H₂↑`);
    return;
  }
  // NiCo（虚构元素）氧化性极强：能氧化金属与阴离子
  if (a.sym === 'NiCo' || b.sym === 'NiCo') {
    const nico = a.sym === 'NiCo' ? a : b;
    const other = nico === a ? b : a;
    const canOxidize = !other.gas && ((other.q === 0 && other.P !== 28 && other.P !== 27 && activityOf(other.P) >= 0) || other.q < 0);
    if (canOxidize) {
      other.q += 1; other.sp = other.sym = speciesSymbol(other.P, other.q); other.color = speciesColor(other.P);
      nico.q -= 1; nico.sp = nico.sym = 'NiCo⁻';
      log(`氧化还原：${other.sym} 被氧化，NiCo → NiCo⁻`);
      return;
    }
  }
  // NiCo⁻ + H⁺ → HNiCo↑（虚构气体）
  if ((isIon(a, 1, 1) && b.sym === 'NiCo⁻') || (isIon(b, 1, 1) && a.sym === 'NiCo⁻')) {
    const nico = a.sym === 'NiCo⁻' ? a : b;
    const h = nico === a ? b : a;
    fuse(nico, h, { sym: 'HNiCo', m: nico.m + 1, q: 0, color: '#7ea6b8', img: true, gas: true });
    log('反应：NiCo⁻ + H⁺ → HNiCo↑（虚构气体）');
    return;
  }
  // H⁺ + O²⁻ → OH⁻（不直接生成 H₂O；高温拆分时抑制合成）
  if (!splitting('OH⁻', a.zone) &&
      ((isIon(a, 1, 1) && isIon(b, 8, -2)) || (isIon(a, 8, -2) && isIon(b, 1, 1)))) {
    fuse(a, b, { sym: 'OH⁻', m: 17, q: -1, color: '#4fc3f7' });
    log('反应：H⁺ + O²⁻ → OH⁻');
    return;
  }
  // H⁺ + OH⁻ → H₂O
  if ((isIon(a, 1, 1) && b.sym === 'OH⁻') || (isIon(b, 1, 1) && a.sym === 'OH⁻')) {
    fuse(a, b, { sym: 'H₂O', m: 18, q: 0, color: '#4fc3f7' });
    log('反应：H⁺ + OH⁻ → H₂O');
    return;
  }
  // NaCl、Na₂CO₃ 等可溶盐：离子保持离子形式，不生成分子（见下方难溶物规则）
  // C⁴⁺ + 3O²⁻ → CO₃²⁻（碰撞一对 O²⁻，还需附近再找齐 2 个 O²⁻；高温拆分时抑制合成）
  if (!splitting('CO₃²⁻', a.zone) &&
      ((isIon(a, 6, 4) && isIon(b, 8, -2)) || (isIon(a, 8, -2) && isIon(b, 6, 4)))) {
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    const extras = state.particles.filter((p) =>
      p !== a && p !== b && !p.dead && isIon(p, 8, -2) &&
      Math.hypot(p.x - mx, p.y - my) < 130);
    if (extras.length >= 2) {
      fuse(a, b, { sym: 'CO₃²⁻', m: 60, q: -2, color: '#c8d8e8' });
      extras[0].dead = true;
      extras[1].dead = true;
      log('反应：C⁴⁺ + 3O²⁻ → CO₃²⁻');
    }
    return;
  }
  // 难溶物：对应离子对碰撞生成沉淀↓（不生成可溶盐分子）
  const PRECIPITATES = [
    { a: { P: 47, q: 1, sym: 'Ag⁺' }, b: { P: 17, q: -1, sym: 'Cl⁻' }, ppt: 'AgCl', m: 143, color: '#eceff1' },
    { a: { P: 82, q: 2, sym: 'Pb²⁺' }, b: { P: 17, q: -1, sym: 'Cl⁻' }, ppt: 'PbCl₂', m: 278, color: '#e0e0e0' },
    { a: { P: 56, q: 2, sym: 'Ba²⁺' }, b: { P: 16, q: -2, sym: 'SO₄²⁻' }, ppt: 'BaSO₄', m: 233, color: '#f5f5f5' },
    { a: { P: 20, q: 2, sym: 'Ca²⁺' }, b: { P: 16, q: -2, sym: 'SO₄²⁻' }, ppt: 'CaSO₄', m: 136, color: '#eeeeee' },
    { a: { P: 20, q: 2, sym: 'Ca²⁺' }, b: { P: 8, q: -2, sym: 'CO₃²⁻' }, ppt: 'CaCO₃', m: 100, color: '#e8e8e8' },
    { a: { P: 56, q: 2, sym: 'Ba²⁺' }, b: { P: 8, q: -2, sym: 'CO₃²⁻' }, ppt: 'BaCO₃', m: 197, color: '#e8e8e8' },
  ];
  for (const r of PRECIPITATES) {
    const hit = (p, ion) => ion.sym ? p.sym === ion.sym : isIon(p, ion.P, ion.q);
    if ((hit(a, r.a) && hit(b, r.b)) || (hit(a, r.b) && hit(b, r.a))) {
      fuse(a, b, { sym: r.ppt, m: r.m, q: 0, color: r.color });
      log(`反应：${r.a.sym} + ${r.b.sym} → ${r.ppt}↓`);
      return;
    }
  }
  // S⁶⁺ + 4O²⁻ → SO₄²⁻（碰撞一对 O²⁻，还需附近再找齐 3 个 O²⁻；高温拆分时抑制合成）
  if (!splitting('SO₄²⁻', a.zone) &&
      ((isIon(a, 16, 6) && isIon(b, 8, -2)) || (isIon(a, 8, -2) && isIon(b, 16, 6)))) {
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    const extras = state.particles.filter((p) =>
      p !== a && p !== b && !p.dead && isIon(p, 8, -2) &&
      Math.hypot(p.x - mx, p.y - my) < 130);
    if (extras.length >= 3) {
      fuse(a, b, { sym: 'SO₄²⁻', m: 96, q: -2, color: '#e8f0f8' });
      extras[0].dead = true; extras[1].dead = true; extras[2].dead = true;
      log('反应：S⁶⁺ + 4O²⁻ → SO₄²⁻');
    }
    return;
  }
  // N⁵⁺ + 3O²⁻ → NO₃⁻（碰撞一对 O²⁻，还需附近再找齐 2 个 O²⁻；高温拆分时抑制合成）
  if (!splitting('NO₃⁻', a.zone) &&
      ((isIon(a, 7, 5) && isIon(b, 8, -2)) || (isIon(a, 8, -2) && isIon(b, 7, 5)))) {
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    const extras = state.particles.filter((p) =>
      p !== a && p !== b && !p.dead && isIon(p, 8, -2) &&
      Math.hypot(p.x - mx, p.y - my) < 130);
    if (extras.length >= 2) {
      fuse(a, b, { sym: 'NO₃⁻', m: 62, q: -1, color: '#c8e6c9' });
      extras[0].dead = true; extras[1].dead = true;
      log('反应：N⁵⁺ + 3O²⁻ → NO₃⁻');
    }
    return;
  }
  // 弱酸：2H⁺ + CO₃²⁻ → H₂CO₃（弱酸，分子形式；不稳定，遇热分解为 H₂O + CO₂↑）
  if ((isIon(a, 1, 1) && b.sym === 'CO₃²⁻') || (isIon(b, 1, 1) && a.sym === 'CO₃²⁻')) {
    const extra = findNearby((p) => p !== a && p !== b && !p.dead && isIon(p, 1, 1),
      (a.x + b.x) / 2, (a.y + b.y) / 2);
    if (extra) {
      fuse(a, b, { sym: 'H₂CO₃', m: 62, q: 0, color: '#b3e5fc' });
      extra.dead = true;
      log('反应：2H⁺ + CO₃²⁻ → H₂CO₃（弱酸）');
    }
    return;
  }
  // 碳酸盐沉淀 + 2H⁺ → 金属离子 + H₂O + CO₂↑（酸溶，沉淀反应的逆反应）
  const CARBONATES = ['CaCO₃', 'BaCO₃'];
  const pptC = CARBONATES.includes(a.sp) ? a : (CARBONATES.includes(b.sp) ? b : null);
  if (pptC && (a.sp === 'H⁺' || b.sp === 'H⁺')) {
    const extra = findNearby((p) => p !== a && p !== b && !p.dead && p.sp === 'H⁺',
      (a.x + b.x) / 2, (a.y + b.y) / 2);
    if (extra) {
      const old = pptC.sp;
      makeSp(pptC, speciesSymbol(pptC.P, 2)); // → Ca²⁺/Ba²⁺
      spawnParticleNear(pptC, 'H₂O');
      spawnParticleNear(pptC, 'CO₂');
      extra.dead = true;
      log(`反应：${old} + 2H⁺ → ${pptC.sym} + H₂O + CO₂↑`);
    }
    return;
  }
  // "无"环境：合适的离子对碰撞生成盐固体（不强行配对；含水环境中保持离子形式）
  if (envMode === 'none') {
    const SALTS = [
      { a: 'Na⁺', b: 'Cl⁻', sp: 'NaCl' },
      { a: 'K⁺', b: 'Cl⁻', sp: 'KCl' },
      { a: 'Ba²⁺', b: 'Cl⁻', sp: 'BaCl₂' },
      { a: 'Ca²⁺', b: 'Cl⁻', sp: 'CaCl₂' },
      { a: 'Na⁺', b: 'NO₃⁻', sp: 'NaNO₃' },
      { a: 'K⁺', b: 'NO₃⁻', sp: 'KNO₃' },
      { a: 'Ba²⁺', b: 'NO₃⁻', sp: 'Ba(NO₃)₂' },
      { a: 'Ca²⁺', b: 'NO₃⁻', sp: 'Ca(NO₃)₂' },
      { a: 'Na⁺', b: 'OH⁻', sp: 'NaOH' },
      { a: 'Na⁺', b: 'CO₃²⁻', sp: 'Na₂CO₃' },
      { a: 'Na⁺', b: 'SO₄²⁻', sp: 'Na₂SO₄' },
    ];
    for (const r of SALTS) {
      if ((a.sp === r.a && b.sp === r.b) || (a.sp === r.b && b.sp === r.a)) {
        makeSp(a, r.sp);
        b.dead = true;
        log(`反应：${r.a} + ${r.b} → ${r.sp}↓`);
        return;
      }
    }
  }
  // 其余碰撞不反应：只有电子得失、生成水/气体/沉淀/弱酸弱碱才反应
}

// 反应发生后刷新环境粒子判定：产物重检（递归限深）
let ambientRefreshDepth = 0;
function react(a, b) {
  const mark = (p) => p.sym + '|' + p.q + (p.dead ? '!dead' : '');
  const before = mark(a) + mark(b);
  reactCore(a, b);
  if (mark(a) + mark(b) !== before) {
    a.fixed = false; b.fixed = false; // 反应后产物不再固定
    if (ambientRefreshDepth < 3) {
      ambientRefreshDepth++;
      for (const p of [a, b]) {
        if (!p.dead && p.zone === 'table') checkAmbientReactions(p);
      }
      ambientRefreshDepth--;
    }
    // 连续反应：产物与附近可反应的粒子立即继续反应
    chainReactions(a);
    chainReactions(b);
  }
}

// 连续反应：产物与附近（130px 内同区）可反应的粒子立即继续反应
// 如 O²⁻+H⁺→OH⁻ 后，OH⁻ 再与附近 H⁺ → H₂O
let chainDepth = 0;
function chainReactions(p) {
  if (chainDepth >= 5 || p.dead) return;
  if (p.zone !== 'table' && p.zone !== 'dock') return;
  chainDepth++;
  try {
    for (let i = 0; i < 10 && !p.dead; i++) {
      const partner = state.particles.find((q) =>
        q !== p && !q.dead && q.zone === p.zone && !q.fresh &&
        Math.hypot(q.x - p.x, q.y - p.y) < 130 && wouldReact(p, q));
      if (!partner) break;
      const before = p.sp + p.q + partner.sp + partner.q + (partner.dead ? '!' : '');
      reactCore(p, partner);
      // 无变化（不应发生）则终止，防死循环
      if (p.sp + p.q + partner.sp + partner.q + (partner.dead ? '!' : '') === before) break;
      p.fixed = false; partner.fixed = false; // 反应后产物不再固定
    }
  } finally {
    chainDepth--;
  }
  // 链式产物若属于环境组分或可与环境反应，交由环境检测处理
  if (!p.dead && p.zone === 'table') checkAmbientReactions(p);
}

function makeGas(p, sym, m) {
  p.gas = true; p.sp = sym; p.sym = sym; p.q = 0; p.vx *= 0.3; p.vy = -1;
  if (m !== undefined) { p.m = m; p.r = ballRadius(m); }
}

// 融合：产物质量/尺寸/电荷/元素序号按物种表统一，不随碰撞顺序变化
function fuse(a, b, product) {
  const d = SPECIES[product.sym] || product;
  a.sym = product.sym;
  a.sp = product.sym;
  a.P = d.P ?? a.P;
  a.color = d.color ?? product.color;
  a.q = d.q ?? product.q;
  a.m = d.m ?? product.m;
  a.r = ballRadius(a.m);
  a.kind = d.kind ?? product.kind ?? 'molecule';
  a.img = !!d.img;
  a.gas = !!d.gas;
  a.vx = (a.vx + b.vx) / 2; a.vy = (a.vy + b.vy) / 2;
  b.dead = true;
}

// ---------- 渲染 ----------
// 背景环境粒子（半透明，只写主要粒子）
function drawAmbient() {
  ctx.globalAlpha = 0.3;
  ambient.ions.forEach((ion) => {
    ctx.beginPath();
    ctx.arc(ion.x, ion.y, ion.r, 0, Math.PI * 2);
    ctx.fillStyle = ion.color;
    ctx.fill();
    ctx.fillStyle = textColorOn(ion.color);
    ctx.font = 'bold ' + Math.round(ion.r * 0.45) + 'px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(ion.sym, ion.x, ion.y + ion.r * 0.15);
  });
  ctx.globalAlpha = 1;
  ctx.textAlign = 'start';
}

function render() {
  ctx.clearRect(0, 0, W, H);
  // 圆形台面
  ctx.beginPath();
  ctx.arc(CX, CY, TABLE_R, 0, Math.PI * 2);
  ctx.fillStyle = '#1a2230';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#3a4a66';
  ctx.stroke();
  // 背景环境粒子
  drawAmbient();
  // 拖拽发射区（外框 + 内框，虚线）
  ctx.setLineDash([8, 6]);
  ctx.strokeStyle = '#7c90b8';
  ctx.strokeRect(DOCK.x, DOCK.y, DOCK.w, DOCK.h);
  ctx.strokeStyle = '#ffd54f';
  ctx.strokeRect(LAUNCH.x, LAUNCH.y, LAUNCH.w, LAUNCH.h);
  // 删除区：发射区旁的红色虚线框
  ctx.strokeStyle = '#ff5252';
  ctx.strokeRect(DELETE.x, DELETE.y, DELETE.w, DELETE.h);
  ctx.setLineDash([]);
  ctx.fillStyle = '#ff8a80';
  ctx.font = 'bold 13px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('🗑 删除区', DELETE.x + DELETE.w / 2, DELETE.y + DELETE.h + 18);
  ctx.textAlign = 'start';
  // 发射区右上角显示当前温度
  ctx.fillStyle = dockTemp > 25 ? '#ff8a65' : '#7cc4ff';
  ctx.font = 'bold 14px sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(dockTemp + ' ℃', DOCK.x + DOCK.w - 8, DOCK.y + 18);
  ctx.textAlign = 'start';
  // 台面中心圈
  ctx.beginPath();
  ctx.arc(CX, CY, 60, 0, Math.PI * 2);
  ctx.strokeStyle = '#2c3a52';
  ctx.stroke();

  // 玩家与炮台
  const n = state.roomCount;
  for (let i = 0; i < n; i++) {
    const mine = i === state.myIndex;
    for (const side of ['left', 'right']) {
      const { x, y } = turretPos(i, n, side);
      const selected = mine && state.selected === side;
      ctx.beginPath();
      ctx.arc(x, y, selected ? 8 : 6, 0, Math.PI * 2);
      ctx.fillStyle = mine ? (selected ? '#ffd54f' : '#ef9a9a') : '#5c6f8f';
      ctx.fill();
      if (selected) {
        ctx.strokeStyle = '#fff';
        ctx.stroke();
      }
    }
    // 玩家名/序号（画在圆边外侧）
    const a = playerAngle(i, n);
    ctx.fillStyle = mine ? '#ffd54f' : '#8aa0c0';
    ctx.font = '12px sans-serif';
    ctx.fillText(mine ? '你' : '玩家' + (i + 1),
      CX + Math.cos(a) * (TABLE_R + 24) - 10, CY + Math.sin(a) * (TABLE_R + 24));
  }

  // 玩家边缘的固定离子现为真实粒子（syncFixedDeco 生成），由下方粒子循环统一渲染

  // 粒子
  for (const p of state.particles) {
    ctx.globalAlpha = p.alpha;
    // 虚构元素：球面按圆形裁剪显示图片
    if (p.img && IMGS[p.sym] && IMGS[p.sym].complete && IMGS[p.sym].naturalWidth > 0) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(IMGS[p.sym], p.x - p.r, p.y - p.r, p.r * 2, p.r * 2);
      ctx.restore();
      ctx.globalAlpha = 1;
      continue;
    }
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
    ctx.fillStyle = p.color;
    ctx.fill();
    // 符号写在球的中间，字号随球大小调整，颜色按背景亮度自适应
    // 保证字不会超出球的范围：按文字实测宽度自适应字号
    let fs = Math.max(9, Math.round(p.r * 0.85));
    ctx.font = 'bold ' + fs + 'px sans-serif';
    const maxW = p.r * 1.7;
    const tw = ctx.measureText(p.sym).width;
    if (tw > maxW && tw > 0) {
      fs = Math.max(6, Math.floor(fs * maxW / tw));
      ctx.font = 'bold ' + fs + 'px sans-serif';
    }
    ctx.fillStyle = textColorOn(p.color);
    ctx.textAlign = 'center';
    ctx.fillText(p.sym, p.x, p.y + fs * 0.35);
    ctx.textAlign = 'start';
    ctx.globalAlpha = 1;
  }

  // 环境粒子探针：淡入/淡出显示（不参与物理）
  for (const pr of ambientProbes) {
    const b = pr.ball;
    ctx.globalAlpha = pr.alpha * 0.85;
    ctx.beginPath();
    ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
    ctx.fillStyle = b.color;
    ctx.fill();
    // 探针文字同样保证不出球范围
    let pfs = Math.max(9, Math.round(b.r * 0.85));
    ctx.font = 'bold ' + pfs + 'px sans-serif';
    const pw = ctx.measureText(b.sym).width;
    const pMaxW = b.r * 1.7;
    if (pw > pMaxW && pw > 0) {
      pfs = Math.max(6, Math.floor(pfs * pMaxW / pw));
      ctx.font = 'bold ' + pfs + 'px sans-serif';
    }
    ctx.fillStyle = textColorOn(b.color);
    ctx.textAlign = 'center';
    ctx.fillText(b.sym, b.x, b.y + Math.max(10, Math.round(b.r * 0.85)) * 0.35);
    ctx.textAlign = 'start';
    ctx.globalAlpha = 1;
  }
}

// 按背景颜色亮度选择可读的文字颜色
function textColorOn(hex) {
  const c = parseInt(hex.slice(1), 16);
  const r = (c >> 16) & 255, g = (c >> 8) & 255, b = c & 255;
  return (0.299 * r + 0.587 * g + 0.114 * b) > 140 ? '#1a1a1a' : '#f5f5f5';
}

function loop() {
  applyPhysics();
  render();
  requestAnimationFrame(loop);
}

// ---------- 联机接入 ----------
let lastPosSent = 0;
setInterval(() => {
  // 定期上报自己的位置附近状态（此处只发心跳，位置由房间序号决定）
  Net.send({ type: 'ping' });
}, 5000);

Net.connect('default', (msg) => {
  if (msg.type === 'roster') {
    // 服务器广播房间人数与自己的序号
    updateRoster(msg.count, msg.yourIndex);
    log(`房间人数: ${msg.count}`);
  } else if (msg.type === 'spawn' && msg.particle) {
    const d = msg.particle;
    const m = massOf(d.P);
    state.particles.push({
      x: DOCK.x + 30 + Math.random() * (DOCK.w - 60),
      y: LAUNCH.y + LAUNCH.h + 20 + Math.random() * (DOCK.h - LAUNCH.h - 50),
      vx: 0, vy: 0,
      P: d.P, q: d.q, m, r: ballRadius(m), sym: d.sym, sp: d.sp || d.sym, color: d.color,
      gas: false, alpha: 1, dead: false, zone: 'dock',
    });
  }
});

// ---------- 启动 ----------
renderProtons();
renderConfig();
log('Z/X/A 选左炮台，M/N/K 选右炮台；- / = 调质子；Tab 或 ←→ 切轨道；Enter 合成粒子');
loop();
