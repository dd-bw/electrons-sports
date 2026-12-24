// 游戏主逻辑：台面、玩家炮台、电子式输入、粒子物理与反应
const { ORBIT_ORDER, orbitCapacity, validOrbitCount, totalElectrons, validateSpecies, speciesSymbol, speciesColor, formatConfig, massOf, toSuperscript } = Chem;

// ---------- 基本状态 ----------
const canvas = document.getElementById('table');
const ctx = canvas.getContext('2d');
const W = canvas.width, H = canvas.height;
const CX = W / 2, CY = H / 2;
// 圆形盘面半径
const TABLE_R = Math.min(W, H) / 2 - 10;

// 粒子球半径：按相对原子质量（体积近似随质量增大）变化，中等元素直径约 80px
function ballRadius(m) {
  return Math.max(12, Math.min(60, Math.cbrt(m) * 13));
}

const state = {
  protons: 0,
  orbitIndex: 0,                 // 当前轨道索引（ORBIT_ORDER）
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
  return -Math.PI / 2 + (i / n) * Math.PI * 2; // 从底部开始围成一圈
}

function turretPos(i, n, side) {
  const a = playerAngle(i, n);
  // 炮台在自身位置左右各偏移一点，固定在圆盘边缘
  const off = side === 'left' ? -0.12 : 0.12;
  return {
    x: CX + Math.cos(a + off) * TABLE_R,
    y: CY + Math.sin(a + off) * TABLE_R,
  };
}

function updateRoster(count, myIndex) {
  state.roomCount = count;
  state.myIndex = myIndex;
}

// ---------- 输入：质子与电子式 ----------
const protonCountEl = document.getElementById('protonCount');
const protonBallsEl = document.getElementById('protonBalls');
const electronDisplay = document.getElementById('electronDisplay');
const orbitLabel = document.getElementById('orbitLabel');
const electronTotal = document.getElementById('electronTotal');
const logEl = document.getElementById('log');

function log(msg) {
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
  // 显示按层排序（3d 在 4s 前面），逐个轨道一个 span，当前轨道高亮。
  // 未选中且末尾连续 0 电子的轨道不显示；未选中的 0 电子轨道灰色半透明。
  const upto = state.orbitIndex;
  const orbs = [];
  for (let i = 0; i <= upto; i++) orbs.push(ORBIT_ORDER[i]);
  orbs.sort((a, b) => {
    const ka = [parseInt(a[0], 10), 'spdf'.indexOf(a[1])];
    const kb = [parseInt(b[0], 10), 'spdf'.indexOf(b[1])];
    return ka[0] - kb[0] || ka[1] - kb[1];
  });
  const val = (orb) => state.config[orb] === undefined ? 0 : state.config[orb];
  // 从后往前隐藏：未选中且电子数为 0 的末尾轨道
  const shown = orbs.filter((orb, i) => {
    if (orb === currentOrbit()) return true;
    if (val(orb) !== 0) return true;
    return orbs.slice(i + 1).some((o) => val(o) !== 0 || o === currentOrbit());
  });
  electronDisplay.innerHTML = '';
  if (shown.length === 0) {
    const s = document.createElement('span');
    s.className = 'empty';
    s.textContent = '尚未选择轨道';
    electronDisplay.appendChild(s);
  }
  let prevShell = null;
  for (const orb of shown) {
    const s = document.createElement('span');
    const n = val(orb);
    s.textContent = orb + toSuperscript(n);
    const cls = ['orb'];
    if (orb === currentOrbit()) cls.push('sel');
    if (orb !== currentOrbit() && n === 0) cls.push('zero');
    // 跨层间距大于同层间距
    const shell = orb[0];
    if (prevShell !== null && shell !== prevShell) cls.push('shellgap');
    prevShell = shell;
    s.className = cls.join(' ');
    electronDisplay.appendChild(s);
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
  // 选炮台：Z/X/A 左，M/N/K 右
  if (['z', 'Z', 'x', 'X', 'a', 'A'].includes(k)) {
    state.selected = 'left'; log('选中左炮台'); return;
  }
  if (['m', 'M', 'n', 'N', 'k', 'K'].includes(k)) {
    state.selected = 'right'; log('选中右炮台'); return;
  }
  // 质子增减：物理键盘 "=" 或 "+" 加；"-"、"_"、"—" 减
  if (k === '=' || k === '+') {
    state.protons = Math.min(state.protons + 1, 118);
    renderProtons(); return;
  }
  if (k === '-' || k === '_' || k === '—') {
    state.protons = Math.max(state.protons - 1, 0);
    renderProtons(); return;
  }
  // Tab：切到下一轨道（循环），离开时按轨道容量把电子补满
  if (k === 'Tab') {
    e.preventDefault();
    const leaving = currentOrbit();
    state.config[leaving] = orbitCapacity(leaving);
    state.orbitIndex = (state.orbitIndex + 1) % ORBIT_ORDER.length;
    renderConfig(); return;
  }
  // 右方向键：只切轨道，不补满
  if (k === 'ArrowRight') {
    e.preventDefault();
    state.orbitIndex = (state.orbitIndex + 1) % ORBIT_ORDER.length;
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
  const pos = turretPos(state.myIndex, state.roomCount, state.selected);
  // 出生点向盘内收，避免一出生就出界消失
  const cdx = pos.x - CX, cdy = pos.y - CY;
  const cl = Math.hypot(cdx, cdy) || 1;
  const maxD = TABLE_R - ballRadius(massOf(P)) - 6;
  const sx = CX + cdx / cl * Math.min(cl, maxD);
  const sy = CY + cdy / cl * Math.min(cl, maxD);
  const cx = CX + (Math.random() - 0.5) * 40;
  const cy = CY + (Math.random() - 0.5) * 40;
  // 从炮台向台面中心方向发射
  const dx = cx - sx, dy = cy - sy;
  const len = Math.hypot(dx, dy) || 1;
  const speed = 3;
  const p = {
    x: sx, y: sy,
    vx: (dx / len) * speed, vy: (dy / len) * speed,
    P, q: charge, m: massOf(P),
    sym: speciesSymbol(P, charge),
    color: speciesColor(P),
    gas: false, alpha: 1, dead: false,
  };
  p.r = ballRadius(p.m);
  state.particles.push(p);
  Net.send({ type: 'spawn', particle: { x: p.x, y: p.y, vx: p.vx, vy: p.vy, P: p.P, q: p.q, sym: p.sym, color: p.color } });
  log(`合成了 ${p.sym}`);
  clearInputs();
}

function clearInputs() {
  state.protons = 0;
  state.config = {};
  state.orbitIndex = 0; // 选中轨道回到 1s
  renderProtons();
  renderConfig();
}

// ---------- 物理与反应 ----------
const COULOMB = 900;    // 库仑力系数（调参用）
const DIATOMIC = { 1: 'H₂', 7: 'N₂', 8: 'O₂', 9: 'F₂', 17: 'Cl₂' };

function applyPhysics() {
  const ps = state.particles;
  for (let i = 0; i < ps.length; i++) {
    const a = ps[i];
    for (let j = i + 1; j < ps.length; j++) {
      const b = ps[j];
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
        elasticCollide(a, b, r);
        react(a, b);
      }
    }
  }
  for (const p of ps) {
    // 随机运动：很小的随机加速度，只在附近轻微晃动（质量小的稍活跃）
    const jitter = 0.04 * Math.min(2, 30 / p.m + 0.6);
    p.vx += (Math.random() - 0.5) * jitter;
    p.vy += (Math.random() - 0.5) * jitter;
    // 所有粒子有轻微向中心的趋势（幅度与随机偏移相当）
    if (!p.fading) {
      const rd = Math.hypot(p.x - CX, p.y - CY) || 1;
      p.vx -= (p.x - CX) / rd * 0.04;
      p.vy -= (p.y - CY) / rd * 0.04;
    }
    p.vx *= 0.985; p.vy *= 0.985;
    p.x += p.vx; p.y += p.vy;
    if (p.gas) {
      p.vy -= 0.15; // 气体上浮
      p.alpha -= 0.004;
      if (p.y < -20 || p.alpha <= 0) p.dead = true;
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
  state.particles = ps.filter((p) => !p.dead);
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

function react(a, b) {
  // 同种中性原子 → 双原子气体
  if (a.q === 0 && b.q === 0 && a.P === b.P && DIATOMIC[a.P]) {
    makeGas(a, DIATOMIC[a.P]);
    b.dead = true;
    log(`发生了反应：生成气体 ${DIATOMIC[a.P]}`);
    return;
  }
  // H⁺ + O²⁻ → OH⁻（不直接生成 H₂O）
  if ((isIon(a, 1, 1) && isIon(b, 8, -2)) || (isIon(a, 8, -2) && isIon(b, 1, 1))) {
    fuse(a, b, 'OH⁻', '#4fc3f7', -1);
    log('反应：H⁺ + O²⁻ → OH⁻');
    return;
  }
  // H⁺ + OH⁻ → H₂O
  if ((isIon(a, 1, 1) && b.sym === 'OH⁻') || (isIon(b, 1, 1) && a.sym === 'OH⁻')) {
    fuse(a, b, 'H₂O', '#4fc3f7');
    log('反应：H⁺ + OH⁻ → H₂O');
    return;
  }
  // Na⁺ + Cl⁻ → NaCl
  if ((isIon(a, 11, 1) && isIon(b, 17, -1)) || (isIon(a, 17, -1) && isIon(b, 11, 1))) {
    fuse(a, b, 'NaCl', '#b0bec5');
    log('反应：Na⁺ + Cl⁻ → NaCl');
    return;
  }
  // C⁴⁺ + 3O²⁻ → CO₃²⁻（碰撞一对 O²⁻，再找附近一个 O²⁻）
  if ((isIon(a, 6, 4) && isIon(b, 8, -2)) || (isIon(a, 8, -2) && isIon(b, 6, 4))) {
    const extra = findNearby((p) => p !== a && p !== b && !p.dead && isIon(p, 8, -2),
      (a.x + b.x) / 2, (a.y + b.y) / 2);
    if (extra) {
      fuse(a, b, 'CO₃²⁻', '#c8d8e8', -2);
      extra.dead = true;
      log('反应：C⁴⁺ + 3O²⁻ → CO₃²⁻');
    }
    return;
  }
  // 2Na⁺ + CO₃²⁻ → Na₂CO₃
  if ((isIon(a, 11, 1) && b.sym === 'CO₃²⁻') || (isIon(b, 11, 1) && a.sym === 'CO₃²⁻')) {
    const extra = findNearby((p) => p !== a && p !== b && !p.dead && isIon(p, 11, 1),
      (a.x + b.x) / 2, (a.y + b.y) / 2);
    if (extra) {
      fuse(a, b, 'Na₂CO₃', '#d9d9d9', 0);
      extra.dead = true;
      log('反应：2Na⁺ + CO₃²⁻ → Na₂CO₃');
    }
    return;
  }
}

function makeGas(p, sym) {
  p.gas = true; p.sym = sym; p.vx *= 0.3; p.vy = -1;
}

function fuse(a, b, sym, color, q = 0) {
  a.sym = sym; a.color = color; a.q = q;
  a.vx = (a.vx + b.vx) / 2; a.vy = (a.vy + b.vy) / 2;
  b.dead = true;
}

// ---------- 渲染 ----------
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
      ctx.arc(x, y, selected ? 12 : 9, 0, Math.PI * 2);
      ctx.fillStyle = mine ? (selected ? '#ffd54f' : '#ef9a9a') : '#5c6f8f';
      ctx.fill();
      if (selected) {
        ctx.strokeStyle = '#fff';
        ctx.stroke();
      }
    }
    // 玩家名/序号（画在圆边内侧）
    const a = playerAngle(i, n);
    ctx.fillStyle = mine ? '#ffd54f' : '#8aa0c0';
    ctx.font = '12px sans-serif';
    ctx.fillText(mine ? '你' : '玩家' + (i + 1),
      CX + Math.cos(a) * (TABLE_R - 40) - 10, CY + Math.sin(a) * (TABLE_R - 40));
  }

  // 玩家边缘固定的小圈粒子：亚铁离子×2、亚铜离子×2、+1 Cl 离子×2
  // 固定分布在玩家所在位置两侧的圆边附近
  const EDGE_DECO = [
    { sym: 'Fe²⁺', color: '#e0a96d' },
    { sym: 'Fe²⁺', color: '#e0a96d' },
    { sym: 'Cu⁺', color: '#d98a4e' },
    { sym: 'Cu⁺', color: '#d98a4e' },
    { sym: 'Cl⁺', color: '#b9f6ca' },
    { sym: 'Cl⁺', color: '#b9f6ca' },
  ];
  for (let i = 0; i < n; i++) {
    const a = playerAngle(i, n);
    for (let d = 0; d < EDGE_DECO.length; d++) {
      // 在玩家角度附近 ±0.3 弧度内排成一小圈
      const spread = (d / (EDGE_DECO.length - 1) - 0.5) * 0.6;
      const ang = a + spread;
      const x = CX + Math.cos(ang) * (TABLE_R - 12);
      const y = CY + Math.sin(ang) * (TABLE_R - 12);
      ctx.beginPath();
      ctx.arc(x, y, 7, 0, Math.PI * 2);
      ctx.fillStyle = EDGE_DECO[d].color;
      ctx.fill();
      ctx.strokeStyle = '#666';
      ctx.stroke();
      ctx.fillStyle = '#111';
      ctx.font = 'bold 7px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(EDGE_DECO[d].sym, x, y - 10);
      ctx.textAlign = 'start';
    }
  }

  // 粒子
  for (const p of state.particles) {
    ctx.globalAlpha = p.alpha;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
    ctx.fillStyle = p.color;
    ctx.fill();
    // 符号写在球的中间，字号随球大小调整，颜色按背景亮度自适应
    const fs = Math.max(10, Math.round(p.r * 0.85));
    ctx.font = 'bold ' + fs + 'px sans-serif';
    ctx.fillStyle = textColorOn(p.color);
    ctx.textAlign = 'center';
    ctx.fillText(p.sym, p.x, p.y + fs * 0.35);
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
      x: d.x, y: d.y, vx: d.vx, vy: d.vy,
      P: d.P, q: d.q, m, r: ballRadius(m), sym: d.sym, color: d.color,
      gas: false, alpha: 1, dead: false,
    });
  }
});

// ---------- 启动 ----------
renderProtons();
renderConfig();
log('Z/X/A 选左炮台，M/N/K 选右炮台；- / = 调质子；Tab 或 ←→ 切轨道；Enter 合成粒子');
loop();
