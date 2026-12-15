import { validate, newProject } from './project.mjs';

const base64 = text => Uint8Array.from(atob(text), c => c.charCodeAt(0));

async function decode(src) {
  const image = new Image();
  image.src = src;
  await image.decode();
  return image;
}

// FontFace from bytes also works inside the desktop's same-origin font policy.
let registered;
async function fonts(data) {
  if (!registered) {
    registered = Promise.all([
      new FontFace('Motion Sans', base64(data.sans), { weight: '100 1000' }).load(),
      new FontFace('Motion Display', base64(data.display), { style: 'italic' }).load(),
    ]).then(faces => faces.forEach(f => document.fonts.add(f)));
  }
  return registered;
}

export async function loadMedia(media) {
  const plates = {};
  await Promise.all([fonts(media), ...Object.entries(media.plates).map(async ([name, src]) => {
    plates[name] = await decode('data:image/webp;base64,' + src);
  })]);
  return plates;
}

// Limit the decoded pixel allocation before passing user images to the browser.
// Accept only static PNG, JPEG and WebP. Rasterizing drops metadata and links.
export function imageSize(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (i, le = false) => view.getUint16(i, le);
  const u32 = (i, le = false) => view.getUint32(i, le);
  const tag = i => String.fromCharCode(...bytes.subarray(i, i + 4));
  if (bytes.length < 26) return null;
  if (u32(0) === 0x89504e47 && u32(4) === 0x0d0a1a0a && tag(12) === 'IHDR') {
    for (let i = 8; i + 8 <= bytes.length; i += 12 + u32(i)) {
      if (tag(i + 4) === 'acTL') return null;
      if (tag(i + 4) === 'IDAT') break;
    }
    return [u32(16), u32(20), 'png'];
  }
  if (u16(0) === 0xffd8) {
    for (let i = 2; i + 9 < bytes.length && bytes[i] === 255;) {
      const mark = bytes[i + 1];
      if (mark === 255) { i++; continue; }
      if ([0xc0, 0xc1, 0xc2].includes(mark)) return [u16(i + 7), u16(i + 5), 'jpeg'];
      if (mark === 0xda || mark === 0xd9 || u16(i+2) < 2) break;
      i += 2 + u16(i + 2);
    }
  }
  if (tag(0) === 'RIFF' && tag(8) === 'WEBP') {
    if (tag(12) === 'VP8 ' && bytes.length >= 30) return [u16(26, true) & 16383, u16(28, true) & 16383, 'webp'];
    if (tag(12) === 'VP8L' && bytes[20] === 47) {
      const n = u32(21, true);
      return [1 + (n & 16383), 1 + ((n >>> 14) & 16383), 'webp'];
    }
    if (tag(12) === 'VP8X' && !(bytes[20] & 2) && bytes.length >= 30)
      return [1 + u16(24, true) + bytes[26]*65536, 1 + u16(27, true) + bytes[29]*65536, 'webp'];
  }
  return null;
}

function checkImage(bytes, portable = false) {
  const [w, h, type] = imageSize(bytes) || [];
  if (!w || !h || w * h > 16_000_000 || Math.max(w, h) > 8192 ||
      (portable && (type !== 'webp' || Math.max(w, h) > 1280))) throw Error('Use a still PNG, JPEG or WebP up to 16 megapixels.');
  return type;
}

export async function decodeAsset(asset) {
  if (!asset) return null;
  validate({ ...newProject(), asset });
  try {
    checkImage(base64(asset.src.split(',')[1]), true);
    const image = await decode(asset.src);
    if (Math.max(image.width, image.height) > 1280) throw Error();
    return image;
  } catch { throw Error('The embedded image cannot be read.'); }
}

export async function importImage(file) {
  if (!file || file.size > 10 * 1024 * 1024) throw Error('Choose an image up to 10 MiB.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = checkImage(bytes);
  // The WebOS image policy permits data: images. No object URL or fetch is required.
  const src = await new Promise((resolve,reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(Error('Could not read this image.'));
    reader.readAsDataURL(new Blob([bytes], {type:'image/' + type}));
  });
  const image = await decode(src);
  const canvas = document.createElement('canvas');
  const factor = Math.min(1, 1280 / Math.max(image.width, image.height));
  canvas.width = Math.max(1, Math.round(image.width * factor));
  canvas.height = Math.max(1, Math.round(image.height * factor));
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  const asset = { name: file.name.slice(0, 96), src: canvas.toDataURL('image/webp', .88) };
  return { asset, image: await decodeAsset(asset) };
}
