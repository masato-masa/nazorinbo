// アプリアイコン: 地の上に 4×4 の盤・線・花 3 輪。  node scripts/build-icons.mjs
import { createRequire } from 'node:module';
const sharp = createRequire(import.meta.url)('sharp');
const flower = (x, y, s = 1) => {
  let p = '';
  for (let i = 0; i < 5; i++) {
    const a = ((i * 72 - 90) * Math.PI) / 180;
    p += `<circle cx="${(x + Math.cos(a) * 5.2 * s).toFixed(1)}" cy="${(y + Math.sin(a) * 5.2 * s).toFixed(1)}" r="${(4.1 * s).toFixed(1)}" fill="#ee6f95" stroke="#fff" stroke-width="1"/>`;
  }
  return p + `<circle cx="${x}" cy="${y}" r="${(3.4 * s).toFixed(1)}" fill="#ffcf3f"/>`;
};
const svg = (size) => {
  const o = 16; // 盤の左上
  const u = 17; // 1 マス
  const c = (r, k) => [o + k * u + u / 2, o + r * u + u / 2];
  const pts = [[3, 0], [2, 0], [2, 1], [3, 1], [3, 2], [2, 2], [1, 2], [1, 1], [1, 0], [0, 0], [0, 1], [0, 2]].map(([r, k]) => c(r, k));
  const d = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x} ${y}`).join('');
  let cells = '';
  for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) cells += `<rect x="${o + k * u + 1}" y="${o + r * u + 1}" width="${u - 2}" height="${u - 2}" rx="3.5" fill="#fbf1eb"/>`;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 100 100">` +
    `<rect width="100" height="100" fill="#f6f5ef"/><rect x="8" y="8" width="84" height="84" rx="18" fill="#fff"/>` +
    cells +
    `<path d="${d}" fill="none" stroke="#5fb48c" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>` +
    flower(...c(2, 1), 1) + flower(...c(1, 2), 1) + flower(...c(0, 0), 1) +
    `</svg>`
  );
};
for (const [size, name] of [[192, 'icon-192.png'], [512, 'icon-512.png'], [180, 'apple-touch-icon.png'], [64, 'favicon.png']]) {
  await sharp(Buffer.from(svg(size))).png({ compressionLevel: 9 }).toFile(`public/${name}`);
}
console.log('icons done');
