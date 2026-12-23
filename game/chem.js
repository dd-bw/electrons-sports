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

  /** 生成粒子符号，如 Na+ / Cl- / H */
  function speciesSymbol(P, charge) {
    let sym = ELEMENTS[P - 1] || '??';
    if (charge > 0) sym += '+' + (charge > 1 ? charge : '');
    else if (charge < 0) sym += '-' + (-charge > 1 ? -charge : '');
    return sym;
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
  };
});
