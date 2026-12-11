// LaTeX → SVG con MathJax (se carga solo cuando hace falta) → imagen dibujable en el lienzo.
// El SVG es autónomo (trazos, sin fuentes externas), así que también sirve para exportar.

interface Entry { svg: string; wEm: number; hEm: number; error: boolean; imgs: Map<string, HTMLImageElement> }

const X_HEIGHT = 0.442; // ex de la fuente TeX de MathJax, en em
const entries = new Map<string, Entry>();
const pending = new Map<string, Promise<Entry>>();
let convert: ((tex: string) => string) | null = null;
let loading: Promise<void> | null = null;
let onReady: () => void = () => {};

export function onLatexReady(fn: () => void) { onReady = fn; }

async function load(): Promise<void> {
  if (convert) return;
  if (!loading) {
    loading = (async () => {
      const [{ mathjax }, { TeX }, { SVG }, { liteAdaptor }, { RegisterHTMLHandler }] = await Promise.all([
        import('mathjax-full/js/mathjax.js'),
        import('mathjax-full/js/input/tex.js'),
        import('mathjax-full/js/output/svg.js'),
        import('mathjax-full/js/adaptors/liteAdaptor.js'),
        import('mathjax-full/js/handlers/html.js'),
        import('mathjax-full/js/input/tex/base/BaseConfiguration.js'),
        import('mathjax-full/js/input/tex/ams/AmsConfiguration.js'),
        import('mathjax-full/js/input/tex/newcommand/NewcommandConfiguration.js'),
        import('mathjax-full/js/input/tex/noundefined/NoUndefinedConfiguration.js'),
        import('mathjax-full/js/input/tex/boldsymbol/BoldsymbolConfiguration.js'),
        import('mathjax-full/js/input/tex/cancel/CancelConfiguration.js'),
      ]);
      const adaptor = liteAdaptor();
      RegisterHTMLHandler(adaptor);
      const tex = new TeX({ packages: ['base', 'ams', 'newcommand', 'noundefined', 'boldsymbol', 'cancel'] });
      const svg = new SVG({ fontCache: 'none' });
      const doc = mathjax.document('', { InputJax: tex, OutputJax: svg });
      convert = (src: string) => adaptor.innerHTML(doc.convert(src, { display: true, em: 16, ex: 16 * X_HEIGHT, containerWidth: 1280 }));
    })();
  }
  await loading;
}

function parse(svg: string): Entry {
  const w = /width="([\d.]+)ex"/.exec(svg), h = /height="([\d.]+)ex"/.exec(svg);
  return {
    svg,
    wEm: (w ? parseFloat(w[1]) : 4) * X_HEIGHT,
    hEm: (h ? parseFloat(h[1]) : 2) * X_HEIGHT,
    error: svg.includes('data-mml-node="merror"'),
    imgs: new Map(),
  };
}

export function renderLatex(tex: string): Promise<Entry> {
  const have = entries.get(tex);
  if (have) return Promise.resolve(have);
  let p = pending.get(tex);
  if (!p) {
    p = load().then(() => {
      let e: Entry;
      try { e = parse(convert!(tex)); } catch { e = parse(convert!('\\text{?}')); e.error = true; }
      entries.set(tex, e); pending.delete(tex);
      return e;
    });
    pending.set(tex, p);
  }
  return p;
}

export function latexSize(tex: string, fontSize: number): { w: number; h: number } | null {
  const e = entries.get(tex);
  return e ? { w: e.wEm * fontSize, h: e.hEm * fontSize } : null;
}
export const latexHasError = (tex: string) => entries.get(tex)?.error ?? false;

/** SVG autónomo con tamaño en px y color fijado. */
export function latexSvg(tex: string, color: string, fontSize: number): string | null {
  const e = entries.get(tex);
  if (!e) return null;
  const w = e.wEm * fontSize, h = e.hEm * fontSize;
  return e.svg
    .replace(/width="[\d.]+ex"/, `width="${w.toFixed(2)}"`)
    .replace(/height="[\d.]+ex"/, `height="${h.toFixed(2)}"`)
    .replace(/style="[^"]*"/, '')
    .replace(/currentColor/g, color)
    .replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" ')
    .replace(/xmlns="http:\/\/www.w3.org\/2000\/svg" (.*?)xmlns="http:\/\/www.w3.org\/2000\/svg"/, 'xmlns="http://www.w3.org/2000/svg" $1');
}

/** Imagen lista para drawImage, o null si aún se está preparando (avisa con onLatexReady). */
export function latexImage(tex: string, color: string): HTMLImageElement | null {
  const e = entries.get(tex);
  if (!e) { void renderLatex(tex).then(() => onReady()); return null; }
  let img = e.imgs.get(color);
  if (!img) {
    img = new Image();
    const svg = latexSvg(tex, color, 96)!; // resolución base alta; el lienzo reescala
    img.onload = () => onReady();
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    e.imgs.set(color, img);
  }
  return img.complete && img.naturalWidth > 0 ? img : null;
}

export async function latexImageAsync(tex: string, color: string): Promise<HTMLImageElement | null> {
  await renderLatex(tex);
  const img = latexImage(tex, color);
  if (img) return img;
  const e = entries.get(tex)!.imgs.get(color)!;
  await e.decode().catch(() => {});
  return e.complete && e.naturalWidth > 0 ? e : null;
}
