// Optional asset preparation. Store each plate's registration in SVG units
// and encode only pixels that contribute to the image, plus a 2 px bleed.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
const dir = process.argv[2] || 'artifacts/renders';
const out = process.argv[3] || 'src/art';
const encode = (...args) => execFileSync(process.env.FFMPEG || 'ffmpeg',
  ['-loglevel', 'error', '-y', ...args], { maxBuffer: 20_000_000 });
const bounds = {};
mkdirSync(out, { recursive: true });
for (const name of ['site', 'lower', 'upper', 'roof']) {
  for (const suffix of name === 'roof' ? [''] : ['', '-shaded']) {
    const file = name + suffix;
    const input = dir + '/' + file + '.png';
    const alpha = encode('-i', input, '-vf', 'alphaextract', '-f', 'rawvideo', '-pix_fmt', 'gray', '-');
    const width = Math.sqrt(alpha.length * 7 / 4);
    if (!Number.isInteger(width)) throw new Error('Render with a width divisible by 7.');
    let x = width, y = width, right = 0, bottom = 0;
    for (let i = 0; i < alpha.length; i++) {
      if (!alpha[i]) continue;
      const u = i % width, v = Math.floor(i / width);
      x = Math.min(x, u - 2);
      y = Math.min(y, v - 2);
      right = Math.max(right, u + 3);
      bottom = Math.max(bottom, v + 3);
    }
    const w = right-x, h = bottom-y;
    const factor = 630/width;
    bounds[file] = [x*factor-315, y*factor-180, w*factor, h*factor];
    encode('-i', input, '-vf', `crop=${w}:${h}:${x}:${y}:exact=1`, '-frames:v', '1',
      '-c:v', 'libwebp', '-quality', '87', '-compression_level', '5', out + '/' + file + '.webp');
  }
}
writeFileSync(out + '/bounds.json', JSON.stringify(bounds, null, 2)+'\n');
