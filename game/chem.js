/* 化学数据与电子式校验（浏览器与 Node 测试通用） */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Chem = api;
})(typeof self !== 'undefined' ? self : this, function () {
  // 轨道顺序：从 1s 开始，最大到 7p（构造原理顺序）
  const ORBIT_ORDER = [
    '1s', '2s', '2p', '3s', '3p', '4s', '3d',
    '4p', '5s', '4d', '5p', '6s', '4f',
    '5d', '6p', '7s', '5f', '6d', '7p',
  ];

  // 金属活动性（还原性强弱）：数值越大还原性越强，H 作分界线
  const ACTIVITY = {
    19: 15, 20: 14, 11: 13, 12: 12, 13: 11, 30: 10, 26: 9,
    50: 8, 82: 7, 1: 6, 29: 5, 80: 4, 47: 3, 78: 2, 79: 1,
  };
  function activityOf(P) { return ACTIVITY[P] === undefined ? -1 : ACTIVITY[P]; }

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
  // 各元素现实中可较稳定存在的价态（电荷 = P - E）
  function allowedCharges(P) {
    if (P === 1) return [1, 0, -1];                                  // H：⁺/0/⁻
    if ([2, 10, 18, 36, 54, 86, 118].includes(P)) return [0];        // 稀有气体
    if ([3, 11, 19, 37, 55, 87].includes(P)) return [1];             // ⅠA：⁺
    if ([4, 12, 20, 38, 56, 88].includes(P)) return [2];             // ⅡA：²⁺
    if ([5, 13, 31, 49, 81, 113].includes(P)) return [3];            // ⅢA：³⁺
    if ([6, 14, 32, 50, 82, 114].includes(P)) return [4, 2, -4];     // ⅣA：C/Si 及其离子
    if ([7, 15, 33, 51, 83].includes(P)) return [5, 3, -3];          // ⅤA：N/P 等
    if (P === 8) return [-2];                                        // O：²⁻
    if ([16, 34, 52, 84].includes(P)) return [-2, 4, 6];             // ⅥA：S/Se/Te（S⁶⁺ 可造 SO₄²⁻）
    if (P === 9 || [85, 117].includes(P)) return [-1];               // F/At：⁻
    if ([17, 35, 53].includes(P)) return [-1, 1, 5, 7];              // Cl/Br/I：⁻、⁺、⁵⁺、⁷⁺
    // 过渡金属及镧系锕系：常见稳定价态
    const special = {
      21: [3], 22: [3, 4], 23: [4, 5], 24: [3, 6, 2], 25: [2, 4, 7],
      26: [2, 3], 27: [2, 3], 28: [2, 3], 29: [2, 1], 30: [2],
      39: [3], 40: [4], 41: [5], 42: [6], 43: [7], 44: [3, 4], 45: [3],
      46: [2, 4], 47: [1], 48: [2],
      57: [3], 58: [3], 59: [3], 60: [3], 61: [3], 62: [3], 63: [3], 64: [3],
      65: [3], 66: [3], 67: [3], 68: [3], 69: [3], 70: [3], 71: [3],
      72: [4], 73: [5], 74: [6], 75: [7], 76: [4], 77: [3, 4], 78: [2, 4],
      79: [3, 1], 80: [2, 1], 81: [1, 3], 82: [2, 4], 83: [3],
      89: [3], 90: [4], 91: [5], 92: [6], 93: [5], 94: [6],
    };
    if (special[P]) return special[P];
    return [3]; // 其余：+3
  }

  function validateSpecies(P, E) {
    if (!Number.isInteger(P) || P < 1 || P > ELEMENTS.length) return null;
    if (!Number.isInteger(E) || E < 0 || E > 130) return null;
    // 0 电子只有 H⁺（质子）可行，其他元素至少保留 1 个电子
    if (E === 0 && P !== 1) return null;
    // 中性原子（电荷 0）任意元素均可构造
    if (P - E === 0) return 0;
    // 离子价态必须是该元素现实中可较稳定存在的（如不可能有 -7 的 Na）
    if (!allowedCharges(P).includes(P - E)) return null;
    return P - E;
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

  // 粒子颜色：模拟现实中物质的颜色（接近即可）
  function speciesColor(P) {
    // 常见元素的真实观感
    const specific = {
      1: '#dbe4ec',  // H：无色气体，淡白
      2: '#cbb9e6',  // He：放电淡紫
      6: '#30343a',  // C：石墨黑
      7: '#d3e2ec',  // N：无色，淡蓝白
      8: '#dde9f2',  // O：无色，淡蓝白
      9: '#dfe8c8',  // F：淡黄绿
      15: '#ecd9a0', // P：黄白
      16: '#e0b83c', // S：硫黄
      17: '#cadda0', // Cl：黄绿
      35: '#a85f3f', // Br：红棕
      53: '#8d7fa6', // I：紫灰
      26: '#97a0aa', // Fe：铁灰
      27: '#a2a8b0', // Co：银灰
      28: '#b3a48e', // Ni：略带暖的银灰
      29: '#c67a44', // Cu：铜橙
      30: '#bfc6cd', // Zn：蓝白
      47: '#c8ccd4', // Ag：银白
      78: '#a8b0b8', // Pt：银灰
      79: '#e3b23c', // Au：金
      80: '#cfd6dc', // Hg：银白
      82: '#5f6a72', // Pb：暗灰蓝
      92: '#4a5560', // U：深灰
    };
    if (specific[P]) return specific[P];
    if ([3, 11, 19, 37, 55, 87].includes(P)) return '#c4ccd4';   // 碱金属：银白略软
    if ([4, 12, 20, 38, 56, 88].includes(P)) return '#c8ced6';   // 碱土金属
    if ([10, 18, 36, 54, 86, 118].includes(P)) return '#d6d2e8'; // 稀有气体：近无色
    if ([9, 17, 35, 53, 85, 117].includes(P)) return '#c6d9a0';  // 卤素：黄绿系
    if ([14, 32, 33, 51, 83].includes(P)) return '#8b939c';      // 类金属：灰
    if (P <= 20) return '#c4ccd4';                               // 轻金属：银灰
    return '#9aa3ad';                                            // 过渡/重金属：金属灰
  }

  return {
    ORBIT_ORDER, SUB_CAPACITY, ELEMENTS,
    orbitCapacity, validOrbitCount, totalElectrons,
    validateSpecies, speciesSymbol, speciesColor,
    massOf, allowedCharges,
    toSuperscript, formatConfig,
    MASS, massOf, ACTIVITY, activityOf,
  };
});
