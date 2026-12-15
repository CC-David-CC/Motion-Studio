import { createStage } from './stage.mjs';
import { loadMedia, decodeAsset } from './media.mjs';
import { validate } from './project.mjs';

async function start() {
  const { project, media } = JSON.parse(document.getElementById('motion-data').textContent);
  validate(project);
  const [plates, asset] = await Promise.all([loadMedia(media), decodeAsset(project.asset)]);
  const root = document.querySelector('main');
  const player = createStage(root,plates);
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  player.set(project,asset,reduced ? project.duration : 0);
  if (!reduced) player.play();
  root.dataset.ready='true';
}
start().catch(() => { document.querySelector('main').textContent='Unable to load the animation.'; });
