/* 化学数据与电子式校验（浏览器与 Node 测试通用） */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Chem = api;
})(typeof self !== 'undefined' ? self : this, function () {
  // 轨道顺序：从 1s 开始，最大到 4f（构造原理顺序）
  const ORBIT_ORDER = [
    '1s', '2s', '2p', '3s', '3p', '4s', '3d',
    '4p', '5s', '4d', '5p', '6s', '4f',
  ];

  // 各类轨道容量
  const SUB_CAPACITY = { s: 2, p: 6, d: 10, f: 14 };

  // 118 种元素符号（原子序数 1..118）
  const ELEMENTS = [
    'H', 'He', 'Li', 'Be', 'B', 'C', 'N', 'O', 'F', 'Ne',
    'Na', 'Mg', 'Al', 'Si', 'P', 'S', 'Cl', 'Ar', 'K', 'Ca',
    'Sc', 'Ti', 'V', 'Cr', 'Mn', 'Fe', 'Co', 'Ni', 'Cu', 'Zn',
    'Ga', 'Ge', 'As', 'Se', 'Br', 'Kr', 'Rb', 'Sr', 'Y', 'Zr',
    'Nb', 'Mo', 'Tc', 'Ru', 'Rh', 'Pd', 'Ag', 'Cd', 'In', 'Sn',
    'Sb', 'Te', 'I', 'Xe', 'Cs', 'Ba', 'La', 'Ce', 'Pr', 'Nd',
    'Pm', 'Sm', 'Eu', 'Gd', 'Tb', 'Dy', 'Ho', 'Er', 'Tm', 'Yb',
    'Lu', 'Hf', 'Ta', 'W', 'Re', 'Os', 'Ir', 'Pt', 'Au', 'Hg',
    'Tl', 'Pb', 'Bi', 'Po', 'At', 'Rn', 'Fr', 'Ra', 'Ac', 'Th',
    'Pa', 'U', 'Np', 'Pu', 'Am', 'Cm', 'Bk', 'Cf', 'Es', 'Fm',
    'Md', 'No', 'Lr', 'Rf', 'Db', 'Sg', 'Bh', 'Hs', 'Mt', 'Ds',
    'Rg', 'Cn', 'Nh', 'Fl', 'Mc', 'Lv', 'Ts', 'Og',
  ];

  function orbitCapacity(orb) {
    return SUB_CAPACITY[orb.slice(1)] || 0;
  }

  /**
   * 校验单个轨道的电子数：1..容量 之间才合法，否则返回 null（变为空）。
   */
  function validOrbitCount(orb, n) {
    const cap = orbitCapacity(orb);
    if (!Number.isInteger(n) || n < 0 || n > cap) return null;
    return n;
  }

  /**
   * config 形如 { '1s': 2, '2s': 1 }，返回总电子数；有不合法项返回 null。
   */
  function totalElectrons(config) {
    let total = 0;
    for (const orb of Object.keys(config)) {
      if (!ORBIT_ORDER.includes(orb)) return null;
      const n = validOrbitCount(orb, config[orb]);
      if (n === null) return null;
      total += n;
    }
    return total;
  }

  /**
   * 由质子数 P 与电子数 E 判断是否为合法原子/离子。
   * 原子：E == P；离子：E 与 P 相差不超过 4。返回电荷数（P-E），不合法返回 null。
   */
  function validateSpecies(P, E) {
    if (!Number.isInteger(P) || P < 1 || P > ELEMENTS.length) return null;
    if (!Number.isInteger(E) || E < 0) return null;
    const charge = P - E;
    if (charge !== 0 && Math.abs(charge) > 4) return null;
    // 常见价态范围内即可，离子电荷不超过 ±4
    if (E > 130) return null;
    return charge;
  }

  /** 生成粒子符号，电荷部分为角标，如 Na⁺ / O²⁻ / F⁻ / H */
  function speciesSymbol(P, charge) {
    let sym = ELEMENTS[P - 1] || '??';
    if (charge > 0) sym += (charge > 1 ? toSuperscript(charge) : '') + '⁺';
    else if (charge < 0) sym += (-charge > 1 ? toSuperscript(-charge) : '') + '⁻';
    return sym;
  }

  // 相对原子质量（取整近似，按原子序数 1..118）
  const MASS = [
    1, 4, 7, 9, 11, 12, 14, 16, 19, 20,
    23, 24, 27, 28, 31, 32, 35, 40, 39, 40,
    45, 48, 51, 52, 55, 56, 59, 59, 64, 65,
    70, 73, 75, 79, 80, 84, 86, 88, 89, 91,
    93, 96, 98, 101, 103, 106, 108, 112, 115, 119,
    122, 128, 127, 131, 133, 137, 139, 140, 141, 144,
    145, 152, 153, 157, 159, 163, 165, 167, 169, 173,
    175, 178, 181, 184, 186, 190, 192, 195, 197, 201,
    204, 207, 209, 209, 210, 222, 223, 226, 227, 232,
    231, 238, 237, 244, 243, 247, 247, 251, 252, 257,
    258, 259, 262, 265, 268, 271, 270, 277, 276, 281,
    280, 285, 284, 289,
  ];

  function massOf(P) {
    return MASS[P - 1] || 1;
  }

  // 上标数字（0-9 及常见两位数）
  function toSuperscript(n) {
    const sup = { '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴',
                  '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹' };
    return String(n).split('').map((c) => sup[c] || c).join('');
  }

  /**
   * 格式化电子式显示：从第 0 个轨道到 upto（含）逐个列出，
   * 没填电子的轨道补 0。显示按层排序（如 3d 在 4s 前面），
   * 同层之间一个空格，跨层两个空格。
   * 例：1s²  2s² 2p⁶  3s⁰
   */
  function formatConfig(config, upto) {
    const orbs = [];
    for (let i = 0; i <= upto && i < ORBIT_ORDER.length; i++) orbs.push(ORBIT_ORDER[i]);
    orbs.sort((a, b) => {
      const ka = [parseInt(a[0], 10), 'spdf'.indexOf(a[1])];
      const kb = [parseInt(b[0], 10), 'spdf'.indexOf(b[1])];
      return ka[0] - kb[0] || ka[1] - kb[1];
    });
    return orbs.reduce((out, orb, i) => {
      const n = config[orb] === undefined ? 0 : config[orb];
      const part = orb + toSuperscript(n);
      if (i === 0) return part;
      const prev = orbs[i - 1];
      return out + (prev[0] === orb[0] ? ' ' : '  ') + part;
    }, '');
  }

  // 粒子颜色（按元素粗略分类）
  function speciesColor(P) {
    if (P === 1) return '#e8e8e8';       // H
    if ([6, 14, 32].includes(P)) return '#4a4a4a'; // 碳族深色
    if ([8, 16, 34, 52, 84].includes(P)) return '#ffd54f'; // 氧族黄
    if ([7, 15, 33, 51, 83].includes(P)) return '#7cc4ff'; // 氮族蓝
    if ([9, 17, 35, 53].includes(P)) return '#b9f6ca';   // 卤素绿
    if ([2, 10, 18, 36, 54, 86].includes(P)) return '#ce93d8'; // 稀有气体紫
    if (P <= 20) return '#ef9a9a';       // 活泼金属红
    if ([29, 47, 79, 26, 28, 78].includes(P)) return '#ffb74d'; // 过渡金属橙
    return '#90caf9';                    // 其他
  }

  return {
    ORBIT_ORDER, SUB_CAPACITY, ELEMENTS,
    orbitCapacity, validOrbitCount, totalElectrons,
    validateSpecies, speciesSymbol, speciesColor,
    toSuperscript, formatConfig,
    MASS, massOf,
  };
});
