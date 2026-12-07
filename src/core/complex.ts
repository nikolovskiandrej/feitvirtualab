export interface Cx {
  re: number;
  im: number;
}
export const cx = (re: number, im = 0): Cx => ({ re, im });
export const cadd = (a: Cx, b: Cx): Cx => ({ re: a.re + b.re, im: a.im + b.im });
export const csub = (a: Cx, b: Cx): Cx => ({ re: a.re - b.re, im: a.im - b.im });
export const cmul = (a: Cx, b: Cx): Cx => ({ re: a.re * b.re - a.im * b.im, im: a.re * b.im + a.im * b.re });
export const cdiv = (a: Cx, b: Cx): Cx => {
  const d = b.re * b.re + b.im * b.im;
  return { re: (a.re * b.re + a.im * b.im) / d, im: (a.im * b.re - a.re * b.im) / d };
};
export const cconj = (a: Cx): Cx => ({ re: a.re, im: -a.im });
export const cabs = (a: Cx): number => Math.hypot(a.re, a.im);
/** Argument in degrees, (−180, 180]. */
export const cargDeg = (a: Cx): number => (Math.atan2(a.im, a.re) * 180) / Math.PI;
export const polar = (mag: number, deg: number): Cx => ({
  re: mag * Math.cos((deg * Math.PI) / 180),
  im: mag * Math.sin((deg * Math.PI) / 180),
});
export const cscale = (a: Cx, k: number): Cx => ({ re: a.re * k, im: a.im * k });
