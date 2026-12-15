import { clamp, easings, poseAt, safeLink, workflows } from './project.mjs';
import { draw, toggleLabel } from './render.mjs';

// One clock for the editor and exported HTML. Seeking and export evaluate the same function.
export function createStage(root, plates, notify = () => {}, move) {
  root.classList.add('motion-stage');
  const canvas = document.createElement('canvas');
  canvas.setAttribute('role','img');
  const scene = document.createElement('button');
  scene.dataset.scene = '';
  const action = document.createElement('button');
  action.dataset.action = '';
  const link = document.createElement('a');
  link.target = '_blank'; link.rel = 'noopener noreferrer';
  root.replaceChildren(canvas, scene, action, link);
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let project, image, time = 0, pose = 0, speed = 1, loop = false, active = false;
  let frame, last, sequence = 0, target = null, currentLayout, drag, dragged = false;

  function place(element, rect, {w,h}) {
    element.hidden = !rect;
    if (!rect) return;
    const [x,y,width,height] = rect;
    Object.assign(element.style, { left: x/w*100+'%', top:y/h*100+'%', width:width/w*100+'%', height:height/h*100+'%' });
  }
  function render() {
    const label = toggleLabel(project, pose);
    const l = draw(canvas,project,plates,image,pose);
    if (currentLayout !== project) {
      root.style.aspectRatio = `${l.w} / ${l.h}`;
      const href = safeLink(project.url);
      place(scene,l.scene,l);
      place(link,href && l.primary,l);
      place(action,href ? l.secondary : l.primary,l);
      if (href) link.href=href;
      else link.removeAttribute('href');
      link.setAttribute('aria-label',project.action || 'Learn more');
      canvas.setAttribute('aria-label',[project.brand,project.headline,project.highlight,project.caption,
        project.asset?.name || workflows[project.template].description].join(' '));
      currentLayout = project;
    }
    scene.setAttribute('aria-label',label);
    action.setAttribute('aria-label',!project.url && pose < .5 && !project.asset ? project.action || label : label);
    for (const button of [scene, action]) button.setAttribute('aria-pressed',String(pose >= .5));
    root.dataset.pose = pose.toFixed(4);
    root.dataset.time = time.toFixed(3);
    root.dataset.playing = String(active);
    notify({ time, pose, active, speed, loop });
  }
  function stop() {
    sequence++;
    cancelAnimationFrame(frame);
    active = false;
    target = null;
    last = null;
  }
  function seek(seconds) {
    stop();
    time = clamp(seconds,0,project.duration);
    pose = poseAt(project,time);
    render();
  }
  function tick(now) {
    if (!active) return;
    time += (now - (last ?? now))/1000 * speed;
    last = now;
    if (time >= project.duration) {
      if (!loop) return seek(project.duration);
      time %= project.duration;
    }
    pose = poseAt(project,time);
    render();
    frame=requestAnimationFrame(tick);
  }
  function play(replay = false) {
    stop();
    if (replay || time >= project.duration) time = 0;
    active=true;
    tick(performance.now());
  }
  function toggle() {
    const next = (target ?? pose) >= .5 ? 0 : 1;
    stop();
    target = next;
    const id = sequence, start = performance.now(), from = pose;
    const end = project.keys.find(([t,value]) => value === next && t*project.duration > time+.001)
      ?? project.keys.find(([,value]) => value === next);
    const initialTime = time;
    const finish = end ? end[0]*project.duration : time;
    const animate = now => {
      if (id !== sequence) return;
      const t = reduced.matches ? 1 : clamp((now-start)*speed/650);
      pose = from + (next - from)*easings.smooth(t);
      time = initialTime + (finish - initialTime)*t;
      render();
      if (t<1) frame=requestAnimationFrame(animate);
      else target=null;
    };
    animate(start);
  }
  action.onclick = toggle;
  scene.onclick = e => {
    if (dragged && e.detail) { dragged=false; return; }
    toggle();
  };
  if (move) {
    scene.dataset.move = '';
    scene.title = 'Click to interact · Drag or use arrow keys to move';
    scene.onkeydown = e => {
      const direction = {ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
      if (!direction) return;
      e.preventDefault();
      move(project.x + direction[0], project.y + direction[1], true);
    };
    scene.onpointerdown = e => {
      if (!e.isPrimary || e.button !== 0) return;
      dragged = false;
      drag = { id:e.pointerId, x:e.clientX, y:e.clientY, a:project.x, b:project.y, rect:scene.getBoundingClientRect() };
      scene.setPointerCapture(e.pointerId);
    };
    scene.onpointermove = e => {
      if (drag?.id !== e.pointerId) return;
      const dx=e.clientX-drag.x, dy=e.clientY-drag.y;
      if (!dragged && Math.hypot(dx,dy) < 5) return;
      dragged=true;
      move(drag.a + dx/drag.rect.width*100, drag.b + dy/drag.rect.height*100);
    };
    scene.onlostpointercapture = () => {
      if (dragged && drag) move(project.x,project.y,true);
      drag=null;
    };
  }
  const onPreference = () => { if (reduced.matches) seek(project.duration); };
  reduced.addEventListener('change', onPreference);
  return {
    set(p,asset,seconds) { project=p; image=asset; seek(seconds ?? time); },
    seek, play, toggle, pause() { stop(); render(); },
    get time() { return time; }, get pose() { return pose; }, get playing() { return active; },
    speed(value) { speed=value; render(); },
    loop(value) { loop=value; render(); },
    dispose() { stop(); reduced.removeEventListener('change',onPreference); root.replaceChildren(); },
  };
}
