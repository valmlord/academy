// Turns a computed colour of the form lab(L a b) into oklch(L C H) by the CSS Color 4 conversion (CIE Lab D50,
// Bradford to D65, OKLab), L and C to four decimals, H to three, and H 0 when C prints as 0. A value of the form
// oklch(L C H) is returned unchanged; any other form, an alpha part included, throws ComputedColourFormatError.

type Vector = readonly [number, number, number];
type Matrix = readonly [Vector, Vector, Vector];

const NUMBER = String.raw`[+-]?(?:\d+\.?\d*|\.\d+)`;
const LAB_FORM = new RegExp(String.raw`^lab\(\s*(${NUMBER})\s+(${NUMBER})\s+(${NUMBER})\s*\)$`);
const OKLCH_FORM = new RegExp(String.raw`^oklch\(\s*${NUMBER}\s+${NUMBER}\s+${NUMBER}\s*\)$`);

// The CIE Lab kappa and epsilon of CSS Color 4.
const LAB_KAPPA = 24389 / 27;
const LAB_EPSILON = 216 / 24389;
// The D50 white point of CSS Color 4, as XYZ with Y = 1.
const D50_WHITE: Vector = [0.3457 / 0.3585, 1, (1 - 0.3457 - 0.3585) / 0.3585];
// CSS Color 4's Bradford chromatic adaptation from D50 to D65.
const D50_TO_D65: Matrix = [
  [0.955473421488075, -0.02309845494876471, 0.06325924320057072],
  [-0.0283697093338637, 1.0099953980813041, 0.021041441191917323],
  [0.012314014864481998, -0.020507649298898964, 1.330365926242124],
];
// CSS Color 4's XYZ D65 to OKLab LMS matrix.
const XYZ_TO_LMS: Matrix = [
  [0.819022437996703, 0.3619062600528904, -0.1288737815209879],
  [0.0329836539323885, 0.9292868615863434, 0.0361446663506424],
  [0.0481771893596242, 0.2642395317527308, 0.6335478284694309],
];
// CSS Color 4's cube-rooted LMS to OKLab matrix.
const LMS_TO_OKLAB: Matrix = [
  [0.210454268309314, 0.7936177747023054, -0.0040720430116193],
  [1.9779985324311684, -2.42859224204858, 0.450593709617411],
  [0.0259040424655478, 0.7827717124575296, -0.8086757549230774],
];
// Below this chroma C prints as 0.0000, and the hue of such a grey is float noise, so it prints as 0.
const ACHROMATIC_CHROMA = 0.00005;
const LIGHTNESS_DECIMALS = 4;
const CHROMA_DECIMALS = 4;
const HUE_DECIMALS = 3;
const FULL_TURN_DEGREES = 360;

export class ComputedColourFormatError extends Error {
  constructor(value: string) {
    super(`computed colour "${value}" is neither lab(L a b) nor oklch(L C H)`);
    this.name = "ComputedColourFormatError";
  }
}

function multiply(matrix: Matrix, vector: Vector): Vector {
  const dot = (row: Vector): number => row[0] * vector[0] + row[1] * vector[1] + row[2] * vector[2];
  return [dot(matrix[0]), dot(matrix[1]), dot(matrix[2])];
}

// 16, 116, 500 and 200 are the CIE Lab inverse's constants, as in CSS Color 4's sample code Lab_to_XYZ.
function labToXyzD50(lightness: number, a: number, b: number): Vector {
  const fy = (lightness + 16) / 116;
  const fx = fy + a / 500;
  const fz = fy - b / 200;
  const x = fx ** 3 > LAB_EPSILON ? fx ** 3 : (116 * fx - 16) / LAB_KAPPA;
  const y = lightness > LAB_KAPPA * LAB_EPSILON ? fy ** 3 : lightness / LAB_KAPPA;
  const z = fz ** 3 > LAB_EPSILON ? fz ** 3 : (116 * fz - 16) / LAB_KAPPA;
  return [x * D50_WHITE[0], y * D50_WHITE[1], z * D50_WHITE[2]];
}

function xyzD65ToOklab(xyz: Vector): Vector {
  const [l, m, s] = multiply(XYZ_TO_LMS, xyz);
  return multiply(LMS_TO_OKLAB, [Math.cbrt(l), Math.cbrt(m), Math.cbrt(s)]);
}

export function toOklch(computed: string): string {
  const text = computed.trim();
  if (OKLCH_FORM.test(text)) return text;
  const lab = LAB_FORM.exec(text);
  if (lab === null) throw new ComputedColourFormatError(computed);

  const xyzD50 = labToXyzD50(Number(lab[1]), Number(lab[2]), Number(lab[3]));
  const [lightness, a, b] = xyzD65ToOklab(multiply(D50_TO_D65, xyzD50));
  const chroma = Math.hypot(a, b);
  const isAchromatic = chroma < ACHROMATIC_CHROMA;
  const hue = isAchromatic
    ? 0
    : ((Math.atan2(b, a) * 180) / Math.PI + FULL_TURN_DEGREES) % FULL_TURN_DEGREES;
  const printedChroma = isAchromatic ? 0 : chroma;
  return `oklch(${lightness.toFixed(LIGHTNESS_DECIMALS)} ${printedChroma.toFixed(CHROMA_DECIMALS)} ${hue.toFixed(HUE_DECIMALS)})`;
}
