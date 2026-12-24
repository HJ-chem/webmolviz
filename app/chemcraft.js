// Chemcraft 二进制样式文件。第 z 条记录从 10+158z 字节开始：+8 环境色、+32 漫反射色、+56 高光（各 3 个双精度），+80 高光指数，+120 半径 Å；z=0 是虚原子 X。
// 元素表之后是各类键：第一条的颜色在 16774，半径在 16766。其余字段含义未知，不读。
function chemcraftStyle(buf) {
  const b = new Uint8Array(buf), v = new DataView(buf); if (b.length < 17600 || b.length > 60000 || b[0] !== 0x95 || b[1] !== 1) return null;
  const num = o => v.getFloat64(o, true), hex = o => { let s = '#'; for (let k = 0; k < 3; k++) { const c = num(o + 8 * k); if (!(c >= 0 && c <= 1)) throw Error('这个 Chemcraft 样式文件的版本不认识'); s += Math.round(c * 255).toString(16).padStart(2, '0'); } return s; };
  const rad = o => { const r = num(o); if (!(r > .001 && r < 5)) throw Error('这个 Chemcraft 样式文件的版本不认识'); return +r.toFixed(4); }, elColor = {}, elRad = {};
  for (let z = 0; z <= 105; z++) { const e = ELEMENTS[z]?.[0]; if (!e) break; elColor[e] = hex(10 + 158 * z + 32); elRad[e] = rad(10 + 158 * z + 120); }
  return ccStyle(elColor, elRad, rad(16766), hex(16774));
}
const ccStyle = (elColor, elRad, bond, bondHex) => ({ mode: 'ball', atom: .28, bond, bondHex, bondColor: 'atom', mat: 'real', gloss: .6, shadow: false, outline: 0, palette: 'jmol', elColor, elRad });
// 七个内置的 Chemcraft 风格样式；以 thin 为底，只记差别
const CC_STYLES = (() => {
  const all = v => Object.fromEntries(ELEMENTS.slice(0, 106).map(e => [e[0], v])), C = { ...all('#c0c0c0'), ...{"X":"#00ff40","H":"#00f700","C":"#585858","N":"#0000ff","O":"#ff0000","F":"#aaaa00","Na":"#ff00ff","P":"#ffff00","S":"#ffff00","K":"#ff00ff","Fe":"#ff8000","Co":"#0000ff","Br":"#ffff00","Mo":"#00ffff","I":"#ff0000","Au":"#ffff00"} }, R = { ...all(.1), ...{"X":0.3,"Tm":0.58,"Yb":0.58,"Lu":0.58,"Hf":0.58,"Ta":0.59,"W":0.59,"Re":0.59,"Os":0.59,"Ir":0.59,"Pt":0.6,"Au":0.6,"Hg":0.6,"Tl":0.602,"Pb":0.604,"Bi":0.605,"Po":0.607,"At":0.609,"Rn":0.611,"Fr":0.613,"Ra":0.614,"Ac":0.616,"Th":0.618,"Pa":0.619,"U":0.621,"Np":0.623,"Pu":0.624,"Am":0.626,"Cm":0.628,"Bk":0.629,"Cf":0.631,"Es":0.632,"Fm":0.634,"Md":0.636,"No":0.637,"Lr":0.639,"Rf":0.64,"Db":0.642} };
  const f = (c, r, bond) => ccStyle({ ...C, ...c }, { ...R, ...r }, bond, '#a1c1b4');
  return {
    'thin': f({}, {}, 0.1),
    'hairline': f({"X":"#ffffff","H":"#00ff00","C":"#808080"}, {"X":0.06,"H":0.06,"C":0.06,"N":0.06,"O":0.06,"S":0.06,"Fe":0.06,"Mo":0.06}, 0.06),
    'bright-ball': f({"X":"#ff0000","Mg":"#ff8000"}, {"X":0.28,"H":0.19,"C":0.28,"N":0.26,"O":0.23,"Mg":0.3,"S":0.34,"Fe":0.35,"Mo":0.36}, 0.1),
    'thin-green-x': f({"X":"#00ff00"}, {}, 0.1),
    'large-h': f({"X":"#ff00ff"}, {"H":0.3}, 0.1),
    'large-h-he': f({"X":"#ff00ff"}, {"H":0.3,"He":0.3}, 0.1),
    'medium-h': f({"X":"#ff00ff"}, {"X":0.2,"H":0.2}, 0.1),
  };
})();
// 界面上显示的名字；键是存储用的标识，不要改
const CC_NAMES = { 'thin': '细棍', 'hairline': '极细棍', 'bright-ball': '亮色球棍', 'thin-green-x': '细棍，绿 X', 'large-h': '突出氢，大', 'large-h-he': '突出氢和氦', 'medium-h': '突出氢，中' };
