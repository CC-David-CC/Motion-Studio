// The complete portable project. Keep credentials, host paths and file receipts outside it.
export const sizes = ['970x250', '728x90', '336x280', '300x250', '320x100', '300x600', '160x600'];
export const dimensions = size => size.split('x').map(Number);
export const fps = 30;
export const maxBytes = 2 * 1024 * 1024;
export const clamp = (x, min = 0, max = 1) => Math.min(max, Math.max(min, x));
export const workflows = {
  cardboard: {
    label: 'Interactive ad', name: 'Cardboard Studio', brand: 'Cardboard Studio',
    headline: 'From flat to', highlight: 'form.', caption: 'Design in 3D. Build with cardboard.',
    action: 'Open Studio', url: 'https://cardboard.ksu.codes/',
    ink: '#102d34', accent: '#0a5949', paper: '#e1f2fc',
    controls: ['Split layers', 'Reassemble'], track: 'Building', description: 'Separate the floors of a miniature cardboard home.',
  },
  speaker: {
    label: 'Product demo', name: 'Orbit Mini', brand: 'Orbit Audio',
    headline: 'Small size.', highlight: 'Big sound.', caption: 'Meet Orbit Mini, a pocket-sized speaker.',
    action: 'See inside', url: '', ink: '#38241f', accent: '#ad4022', paper: '#ffddc8',
    controls: ['See inside', 'Put together'], track: 'Speaker', description: 'Lift the grille to see how a portable speaker fits together.',
  },
  solar: {
    label: 'Explainer', name: 'Solar power', brand: 'Daylight Lab',
    headline: 'How sunlight', highlight: 'powers us.', caption: 'Light hits the panels. A battery stores energy.',
    action: 'Trace energy', url: '', ink: '#123455', accent: '#2853b8', paper: '#d6ecff',
    controls: ['Trace energy', 'Reset flow'], track: 'Electricity', description: 'Follow energy from the sun through a panel to a battery.',
  },
};

export function newProject(template = 'cardboard', size = sizes[0]) {
  if (!Object.hasOwn(workflows, template)) throw Error('Unknown template.');
  const { name, brand, headline, highlight, caption, action, url, ink, accent, paper } = workflows[template];
  return { version: 1, name, template, size, brand, headline, highlight, caption, action, url, ink, accent, paper,
    duration: 5, easing: 'smooth', scale: 100, x: 0, y: 0, asset: null,
    keys: template === 'solar' ? [[0, 0], [.1, 0], [.75, 1], [1, 1]] :
      [[0, 1], [.292, 0], [.388, 0], [.568, 1], [.67, 1], [.87, 0], [1, 0]] };
}

export const limits = {
  name: 64, brand: 34, headline: 38, highlight: 26, caption: 80, action: 22, url: 2048,
};
export const easings = {
  smooth: t => t < .5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2,
  gentle: t => (1 - Math.cos(Math.PI * t)) / 2,
  linear: t => t,
  swift: t => 1 - (1 - t) ** 3,
};

export function poseAt(project, seconds) {
  const { keys, duration, easing } = project;
  const t = clamp(seconds / duration);
  for (let i = 1; i < keys.length; i++) {
    const [end, b] = keys[i];
    if (t > end) continue;
    const [start, a] = keys[i - 1];
    return a + (b - a) * easings[easing](clamp((t - start) / (end - start)));
  }
  return keys.at(-1)[1];
}

export function safeLink(text) {
  if (typeof text !== 'string' || !/^https:\/\/[^/\\]/i.test(text) || /[\s\\\u0000-\u001f]/u.test(text)) return '';
  try {
    const url = new URL(text);
    return url.hostname && !url.username && !url.password ? url.href : '';
  } catch { return ''; }
}

const record = value => value && typeof value === 'object' && !Array.isArray(value);
const bounded = (n, min, max) => Number.isFinite(n) && n >= min && n <= max;
const plainText = (s, max) => typeof s === 'string' && s.length <= max && !/[\u0000-\u001f\u007f]/u.test(s);
const shape = (obj, fields) => record(obj) && Object.keys(obj).length === fields.length && fields.every(k => Object.hasOwn(obj, k));

export function validate(p) {
  if (!record(p) || p.version !== 1) throw Error('Choose a Motion Studio version 1 project.');
  if (!shape(p, Object.keys(newProject()))) throw Error('Check for missing or unknown fields.');
  if (!sizes.includes(p.size) || !Object.hasOwn(workflows, p.template) || typeof p.template !== 'string')
    throw Error('Choose a supported template and size.');
  for (const [key, n] of Object.entries(limits)) {
    if (!plainText(p[key], n) || (key === 'name' && !p[key].trim())) throw Error(`Check ${key} (up to ${n} characters).`);
  }
  if (p.url && !safeLink(p.url)) throw Error('Use an https:// destination or leave it blank.');
  if (![p.paper, p.ink, p.accent].every(c => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c)))
    throw Error('Choose six-digit hex colors.');
  if (!bounded(p.duration, 2, 10) || !Number.isInteger(p.duration * 10) ||
      !bounded(p.scale, 50, 150) || !bounded(p.x, -40, 40) || !bounded(p.y, -40, 40) ||
      typeof p.easing !== 'string' || !Object.hasOwn(easings, p.easing)) throw Error('Check timing, easing and placement.');
  if (!Array.isArray(p.keys) || p.keys.length < 2 || p.keys.length > 32 ||
      !p.keys.every((key, i) => Array.isArray(key) && key.length === 2 && key.every(x => bounded(x, 0, 1)) &&
        (i === 0 || key[0] - p.keys[i-1][0] >= .009999)) ||
      p.keys[0][0] !== 0 || p.keys.at(-1)[0] !== 1) throw Error('Use 2–32 keyframes from 0 to 1, at least 1% apart.');
  if (p.asset !== null && (!shape(p.asset, ['name', 'src']) || !plainText(p.asset.name, 96) ||
      typeof p.asset.src !== 'string' || p.asset.src.length > 1_900_000 ||
      !/^data:image\/webp;base64,UklGR[A-Za-z0-9+/]{16,}={0,2}$/.test(p.asset.src))) throw Error('Use an image imported by Motion Studio.');
  return p;
}

export function serialize(project) {
  const text = JSON.stringify(validate(project), null, 2) + '\n';
  if (new TextEncoder().encode(text).length > maxBytes) throw Error('Project exceeds 2 MiB.');
  return text;
}
export function parseProject(input) {
  if (typeof input !== 'string' && input.byteLength > maxBytes) throw Error('Project exceeds 2 MiB.');
  const text = typeof input === 'string' ? input : new TextDecoder('utf-8', { fatal: true }).decode(input);
  if (text.length > maxBytes || new TextEncoder().encode(text).length > maxBytes) throw Error('Project exceeds 2 MiB.');
  let result;
  try { result = JSON.parse(text); } catch { throw Error('Check the project JSON syntax.'); }
  return validate(result);
}
export const slug = p => p.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'motion';
export const filename = (p, type) => type === 'json' ? slug(p) + '.motion.json' : `${slug(p)}-${p.size}.${type}`;
