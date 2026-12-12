/**
 * Agua cenital de Lambayeque. Semillas fijas, dominio periódico, sin fuentes externas.
 * node scripts/textures/generar-agua.mjs [--preview-dir <carpeta>]
 * Las vistas y las juntas se comprueban sobre el WebP decodificado.
 */
import sharp from 'sharp';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const destino = path.join(raiz, 'public/field');
const args = process.argv.slice(2);
if (args.length && (args[0] !== '--preview-dir' || args.length !== 2)) throw new Error('Uso: node generar-agua.mjs [--preview-dir <carpeta>]');
const vistas = args.length ? path.resolve(args[1]) : path.resolve(raiz, '../../.local/rondas/r09');
const TAU = Math.PI * 2;
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const mix = (a, b, t) => a.map((v, c) => v + (b[c] - v) * t);
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const mod = (v, n) => ((v % n) + n) % n;
function hash(x, y, s) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const gradients = Array.from({ length: 256 }, (_, i) => [Math.cos(TAU * i / 256), Math.sin(TAU * i / 256)]);
const fade = t => t * t * t * (t * (t * 6 - 15) + 10);
function noise(x, y, period, seed) {
  const px = x * period, py = y * period;
  const ix = Math.floor(px), iy = Math.floor(py), fx = px - ix, fy = py - iy;
  function dot(a, b) {
    const g = gradients[Math.floor(hash(mod(ix + a, period), mod(iy + b, period), seed) * 256)];
    return g[0] * (fx - a) + g[1] * (fy - b);
  }
  const a = dot(0, 0), b = dot(1, 0), c = dot(0, 1), d = dot(1, 1);
  const u = fade(fx), v = fade(fy);
  return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v;
}
function fbm(x, y, period, octaves, seed, persistence = 0.58) {
  let sum = 0, weight = 1, total = 0;
  for (let k = 0; k < octaves; k++) {
    sum += noise(x, y, period * 2 ** k, seed + k * 17) * weight;
    total += weight; weight *= persistence;
  }
  return sum / total;
}
function warp(x, y, s, amount = 0.08) {
  return [x + amount * fbm(x, y, 3, 3, s), y + amount * fbm(x, y, 3, 3, s + 70)];
}
// Frecuencias enteras y fases periódicas: sin collar reflejado en las juntas.
const waves = Array.from({ length: 48 }, (_, k) => {
  const frequency = 9 * 1.064 ** k;
  const angle = 1.05 + (hash(k, 0, 83) - 0.5) * 2.4;
  return { kx: Math.round(Math.cos(angle) * frequency), ky: Math.round(Math.sin(angle) * frequency),
    phase: TAU * hash(k, 1, 87), amplitude: 0.30 / frequency ** 0.90 };
});
function height(x, y, seed, quiet) {
  const [u, v] = warp(x, y, seed, quiet ? 0.025 : 0.045);
  const bend = noise(x, y, 12, seed + 3) * 1.8;
  let h = 0;
  for (const w of waves) h += Math.sin(TAU * (w.kx * u + w.ky * v) + w.phase + bend) * w.amplitude;
  return h * (quiet ? 0.05 : 1) + fbm(u, v, 24, 3, seed + 4) * (quiet ? 0.002 : 0.075);
}
function water(n, quiet = false) {
  const seed = quiet ? 691 : 127;
  const heights = new Float32Array(n * n), data = Buffer.alloc(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) heights[y * n + x] = height(x / n, y / n, seed, quiet);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const xx = x / n, yy = y / n;
    const [u, v] = warp(xx, yy, seed + 11, quiet ? 0.055 : 0.19);
    const depth = fbm(u, v, 3, 4, seed + 12);
    const silt = fbm(u, v, 10, 4, seed + 14, 0.69);
    const fine = quiet ? fbm(u, v * 3, 43, 2, seed + 15, 0.7) : fbm(u, v, 82, 2, seed + 15, 0.7);
    const dx = (heights[y * n + mod(x + 1, n)] - heights[y * n + mod(x - 1, n)]) * n;
    const dy = (heights[mod(y + 1, n) * n + x] - heights[mod(y - 1, n) * n + x]) * n;
    const nx = dx * 0.12, ny = dy * 0.12;
    // Reflejos del cielo modulados por la normal, no una luz pintada sobre el color.
    const cloud = fbm(u + nx * 0.022, v + ny * 0.022, 3, quiet ? 2 : 4, seed + 18);
    const sky = smooth(-0.28, 0.24, cloud + nx * (quiet ? 0.6 : 0.10) - ny * (quiet ? 0.8 : 0.14));
    const glint = Math.exp(-((nx - 0.35) ** 2 / 0.30 + (ny + 0.55) ** 2 / 0.16));
    let color = quiet
      ? mix([50, 39, 26], [115, 95, 61], clamp(0.45 + depth * 2.3))
      : mix([44, 80, 86], [92, 139, 145], clamp(0.43 + depth * 1.8));
    color = mix(color, quiet ? [159, 166, 163] : [143, 180, 184], sky * (quiet ? 0.83 : 0.40));
    color = mix(color, [139, 114, 68], smooth(0.04, 0.30, silt) * (quiet ? 0.42 : 0.17));
    const ridge = Math.exp(-((noise(u + nx * 0.006, v + ny * 0.006, 29, seed + 23) / 0.038) ** 2));
    const caustic = quiet ? 0 : ridge * smooth(-0.15, 0.24, depth) * 7;
    const particles = smooth(0.12, 0.40, noise(u, v, quiet ? 114 : 191, seed + 24));
    const camera = (hash(x, y, seed + 25) - 0.5) * 4;
    // El cielo tapa el fondo: menor detalle de sedimento en las zonas reflejadas.
    const detail = fine * (quiet ? 72 - sky * 52 : 26) + silt * (quiet ? 20 : 14) + particles * (quiet ? 25 - sky * 16 : 9);
    const light = (quiet ? 3 : 26) * glint + caustic + detail + camera;
    const i = (y * n + x) * 4;
    for (let c = 0; c < 3; c++) data[i + c] = Math.round(clamp(color[c] + light, 0, 255));
    data[i + 3] = 255;
  }
  return data;
}
function shore(n) {
  const aqua = water(n), data = Buffer.alloc(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const u = x / n, v = y / n, i = (y * n + x) * 4;
    const [wx, wy] = warp(u, v, 813, 0.10);
    const soil = fbm(wx, wy, 8, 5, 819, 0.77);
    const grit = fbm(wx, wy, 61, 2, 827, 0.8);
    const coast = 0.34 + noise(u, 0.3, 4, 823) * 0.11 + noise(u, 0.1, 15, 824) * 0.036;
    const d = v - coast + soil * 0.026;
    const wet = smooth(-0.20, 0.01, d), submerged = smooth(-0.018, 0.065, d);
    let color = mix([90, 68, 48], [47, 38, 29], wet);
    const grain = (hash(x, y, 825) - 0.5) * 12;
    const pores = smooth(-0.14, -0.40, noise(wx, wy, 93, 828));
    const sheen = Math.exp(-((grit / 0.075) ** 2)) * smooth(-0.30, -0.04, d) * 21;
    color = color.map((c, channel) => c + soil * 85 + grit * 68 + grain - pores * 17 + sheen * [0.8, 0.9, 1][channel]);
    const bottom = [90 + soil * 65 + grit * 52, 79 + soil * 59 + grit * 45, 52 + soil * 45 + grit * 37];
    const shallow = mix(bottom, [aqua[i], aqua[i + 1], aqua[i + 2]], smooth(0, 0.37, d) * 0.94);
    color = mix(color, shallow, submerged);
    const foamBand = Math.exp(-(((d - 0.010 - noise(wx, wy, 41, 840) * 0.01) / 0.006) ** 2));
    const foam = foamBand * smooth(-0.03, 0.22, noise(wx, wy, 67, 844)) * 0.85;
    color = mix(color, [204, 211, 192], foam);
    for (let c = 0; c < 3; c++) data[i + c] = Math.round(clamp(color[c], 0, 255));
    data[i + 3] = Math.round(255 * (1 - smooth(0.02, 0.56, d) * 0.68) * (1 - smooth(0.48, 0.68, d)));
  }
  return data;
}
function checkSeams(data, n, both) {
  const result = {};
  for (const axis of both ? ['X', 'Y'] : ['X']) {
    let edge = 0, nearby = 0, peak = 0;
    for (let p = 0; p < n; p++) for (let c = 0; c < 3; c++) {
      const index = q => (axis === 'X' ? p * n + q : q * n + p) * 4 + c;
      const jump = Math.abs(data[index(0)] - data[index(n - 1)]);
      edge += jump; peak = Math.max(peak, jump);
      for (let q = 1; q < n; q++) nearby += Math.abs(data[index(q)] - data[index(q - 1)]);
    }
    const mean = edge / (n * 3), normal = nearby / (n * (n - 1) * 3);
    result[axis] = { saltoMedio: +mean.toFixed(2), vecinoMedio: +normal.toFixed(2), maximo: peak };
    if (mean > Math.max(4, normal * 1.65)) throw new Error(`Costura ${axis}: ${JSON.stringify(result[axis])}`);
  }
  return result;
}
function checker(w, h) {
  const data = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4, grey = (Math.floor(x / 16) + Math.floor(y / 16)) % 2 ? 133 : 151;
    data[i] = data[i + 1] = data[i + 2] = grey; data[i + 3] = 255;
  }
  return data;
}
const assets = [];
async function save(name, n, data, both) {
  let encoded, quality;
  // Se exige detalle real: no se rellena el archivo ni se codifica sin pérdida.
  for (const candidate of Array.from({ length: 11 }, (_, i) => 82 - i)) {
    quality = candidate;
    encoded = await sharp(data, { raw: { width: n, height: n, channels: 4 } })
      .webp({ quality, alphaQuality: 95, effort: 6, smartSubsample: true, preset: 'photo' }).toBuffer();
    if (encoded.length <= 40000) break;
  }
  const decoded = await sharp(encoded).ensureAlpha().raw().toBuffer();
  const seams = checkSeams(decoded, n, both);
  let minAlpha = 255, maxAlpha = 0;
  for (let i = 3; i < decoded.length; i += 4) { minAlpha = Math.min(minAlpha, decoded[i]); maxAlpha = Math.max(maxAlpha, decoded[i]); }
  if (!both && (minAlpha !== 0 || maxAlpha !== 255)) throw new Error('La orilla debe tener alfa de 0 a 255.');
  const filename = `${name}-${n}.webp`;
  await writeFile(path.join(destino, filename), encoded);
  const width = n * 2;
  await sharp(checker(width, width), { raw: { width, height: width, channels: 4 } })
    .composite([0, 1, 2, 3].map(k => ({ input: encoded, left: k % 2 * n, top: Math.floor(k / 2) * n })))
    .png().toFile(path.join(vistas, `${name}-2x2.png`));
  const report = { archivo: filename, bytes: encoded.length, calidad: quality, dimensiones: [n, n], alfa: [minAlpha, maxAlpha], juntas: seams };
  assets.push({ name, n, encoded, report });
  console.log(`${filename}: ${encoded.length} bytes; calidad ${quality}; alfa ${minAlpha}–${maxAlpha}; juntas ${JSON.stringify(seams)}`);
}
async function contactSheet() {
  const width = 1120, height = 640;
  const labels = `<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg"><style>text{font-family:Arial,sans-serif;fill:#e4e7e7}.small{font-size:13px;fill:#aab7b9}</style><text x="24" y="29" font-size="20">AGUA · Lambayeque / vista cenital</text><text x="24" y="55" class="small">WebP decodificado · escala 1:1 · orilla sobre damero para mostrar alfa</text>${assets.map((a, i) => { const x = [24, 560, 840][i]; return `<text x="${x}" y="88" font-size="16">${['Superficie', 'Orilla húmeda', 'Charco'][i]}</text><text x="${x}" y="${i === 0 ? 632 : 386}" class="small">${a.n} × ${a.n} · ${a.report.bytes} bytes · Q${a.report.calidad}</text>`; }).join('')}</svg>`;
  const plate = await sharp({ create: { width, height, channels: 4, background: '#202c30' } }).png().toBuffer();
  await sharp(plate).composite([
    { input: checker(256, 256), raw: { width: 256, height: 256, channels: 4 }, left: 560, top: 104 },
    ...assets.map((a, i) => ({ input: a.encoded, left: [24, 560, 840][i], top: 104 })),
    { input: Buffer.from(labels), left: 0, top: 0 },
  ]).png().toFile(path.join(vistas, 'agua-lamina.png'));
  await writeFile(path.join(vistas, 'agua-informe.json'), JSON.stringify(assets.map(a => a.report), null, 2) + '\n');
}
await mkdir(destino, { recursive: true });
await mkdir(vistas, { recursive: true });
// Periodicidad del relieve antes del muestreo, sin copiar píxeles del borde.
for (const quiet of [false, true]) {
  const seed = quiet ? 691 : 127;
  for (const [x, y] of [[0.13, 0.37], [0.91, 0.02], [0, 0]]) {
    const h = height(x, y, seed, quiet);
    if (Math.abs(h - height(x + 1, y, seed, quiet)) > 1e-8 || Math.abs(h - height(x, y + 1, seed, quiet)) > 1e-8) {
      throw new Error('El relieve dejó de ser periódico.');
    }
  }
}
await save('agua-superficie', 512, water(512), true);
await save('agua-orilla', 256, shore(256), false);
await save('agua-charco', 256, water(256, true), true);
await contactSheet();
for (const { report } of assets) {
  if (report.bytes < 15000 || report.bytes > 40000) throw new Error(`${report.archivo}: ${report.bytes} bytes fuera de 15000–40000; ajustar detalle del material.`);
}
console.log(`Vistas 2×2 y lámina a escala real: ${vistas}`);
