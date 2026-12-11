// Evaluador de expresiones matemáticas en x, y (sin eval): + − * / ^, paréntesis,
// funciones y constantes. Acepta multiplicación implícita: 2x, x(y+1), 3sin(x).
type Fn = (x: number, y: number) => number;

const FUNCS: Record<string, (a: number) => number> = {
  sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin, acos: Math.acos, atan: Math.atan,
  sen: Math.sin, tg: Math.tan, exp: Math.exp, ln: Math.log, log: Math.log10, sqrt: Math.sqrt, raiz: Math.sqrt,
  abs: Math.abs, sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh, floor: Math.floor, sign: Math.sign,
};
const CONSTS: Record<string, number> = { pi: Math.PI, e: Math.E };

export function compile(src: string): Fn {
  const s = src.toLowerCase().replace(/\s+/g, '').replace(/×|·/g, '*').replace(/÷/g, '/').replace(/−/g, '-').replace(/π/g, 'pi').replace(/\*\*/g, '^').replace(/²/g, '^2').replace(/³/g, '^3').replace(/,/g, '.');
  let i = 0;
  const peek = () => s[i];
  const fail = (m: string): never => { throw new Error(m); };

  const startsValue = () => i < s.length && /[a-z0-9.(]/.test(s[i]);

  function expr(): Fn {
    let l = term();
    while (peek() === '+' || peek() === '-') {
      const op = s[i++]; const a = l, b = term();
      l = op === '+' ? (x, y) => a(x, y) + b(x, y) : (x, y) => a(x, y) - b(x, y);
    }
    return l;
  }
  function term(): Fn {
    let l = unary();
    for (;;) {
      if (peek() === '*' || peek() === '/') {
        const op = s[i++]; const a = l, b = unary();
        l = op === '*' ? (x, y) => a(x, y) * b(x, y) : (x, y) => a(x, y) / b(x, y);
      } else if (startsValue()) { const a = l, b = power(); l = (x, y) => a(x, y) * b(x, y); }
      else return l;
    }
  }
  function unary(): Fn {
    if (peek() === '-') { i++; const a = unary(); return (x, y) => -a(x, y); }
    if (peek() === '+') { i++; return unary(); }
    return power();
  }
  function power(): Fn {
    const base = atom();
    if (peek() === '^') { i++; const ex = unary(); return (x, y) => Math.pow(base(x, y), ex(x, y)); }
    return base;
  }
  function atom(): Fn {
    const c = peek();
    if (c === undefined) return fail('La expresión está incompleta');
    if (c === '(') { i++; const e = expr(); if (peek() !== ')') fail('Falta cerrar un paréntesis'); i++; return e; }
    if (/[0-9.]/.test(c)) {
      const m = /^[0-9]*\.?[0-9]+/.exec(s.slice(i));
      if (!m) return fail(`Número mal escrito cerca de «${s.slice(i, i + 4)}»`);
      i += m[0].length; const v = parseFloat(m[0]); return () => v;
    }
    if (/[a-z]/.test(c)) {
      const m = /^[a-z]+/.exec(s.slice(i))!;
      let name = m[0];
      // la función o constante más larga que encaje; si no, una sola variable
      let found = '';
      for (const k of [...Object.keys(FUNCS), ...Object.keys(CONSTS)]) if (name.startsWith(k) && k.length > found.length) found = k;
      if (found && found in FUNCS && s[i + found.length] === '(') {
        i += found.length + 1; const arg = expr(); if (peek() !== ')') fail('Falta cerrar un paréntesis'); i++;
        const f = FUNCS[found]; return (x, y) => f(arg(x, y));
      }
      if (found && found in CONSTS && found.length >= 2) { i += found.length; const v = CONSTS[found]; return () => v; }
      name = name[0]; i += 1;
      if (name === 'x') return (x) => x;
      if (name === 'y') return (_x, y) => y;
      if (name === 'e') return () => Math.E;
      return fail(`No conozco «${m[0]}». Usa x, y, pi, e y funciones como sin, cos, exp, sqrt`);
    }
    return fail(`Símbolo inesperado «${c}»`);
  }

  const f = expr();
  if (i < s.length) fail(`Símbolo inesperado «${s[i]}»`);
  return f;
}
