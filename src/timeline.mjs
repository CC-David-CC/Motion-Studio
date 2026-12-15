import { clamp, workflows } from './project.mjs';
import { icon } from './icons.mjs';

export function timeline(root, stage, {get,edit,finish,inspect,alert}) {
  const find = s => root.querySelector(s);
  const lanes = find('.lanes'), ruler=find('.ruler'), keys = find('[data-keys]');
  const scrub=find('[data-scrub]'), pose=find('input[data-pose]');
  const play=find('[data-cmd=play]'), loop=find('[data-cmd=loop]');
  const add=find('[data-cmd=add-key]'), remove=find('[data-cmd=remove-key]');
  let current=-1, lastDuration=0;
  const position = () => stage.time/get().duration;

  function render(p) {
    find('[data-track]').textContent = p.asset ? 'Image' : workflows[p.template].track;
    find('[data-copy]').textContent=[p.headline,p.highlight].join(' ');
    find('[data-duration]').textContent=p.duration.toFixed(2)+' s';
    scrub.max=String(p.duration);
    if (lastDuration !== p.duration) {
      lastDuration=p.duration;
      const count = p.duration > 6 ? Math.round(p.duration/2) : Math.round(p.duration);
      ruler.replaceChildren();
      for(let i=0; i<=count; i++) {
        const label=document.createElement('span');
        label.style.left=i/count*100+'%';
        label.textContent=Number((p.duration*i/count).toFixed(1))+'s';
        ruler.append(label);
      }
      ruler.style.setProperty('--tick',100/(count*5)+'%');
    }
    while (keys.childElementCount>p.keys.length) keys.lastElementChild.remove();
    const narrow=lanes.clientWidth < 350;
    p.keys.forEach(([t,value],i) => {
      if (!keys.children[i]) {
        const button=document.createElement('button');
        button.dataset.key=String(i);
        keys.append(button);
      }
      const button = keys.children[i];
      button.style.left=t*100+'%';
      button.title=`Keyframe ${i+1} · ${(t*p.duration).toFixed(2)} s · ${Math.round(value*100)}%`;
      button.setAttribute('aria-label',button.title);
      if (narrow || p.keys.length>12) button.style.minWidth=button.style.width='12px';
      else button.style.minWidth=button.style.width='';
    });
  }
  function tick({time,pose:value,active,loop:repeat}) {
    const p = get();
    const fraction = time/p.duration;
    current=p.keys.findIndex(([t])=>Math.abs(t-fraction)<.004);
    lanes.style.setProperty('--now',fraction*100+'%');
    scrub.value=String(time);
    scrub.setAttribute('aria-valuetext',time.toFixed(2)+' seconds');
    find('.time [data-time]').textContent=time.toFixed(2);
    if (play.title !== (active ? 'Pause' : 'Play')) {
      play.innerHTML=icon(active?'pause':'play');
      play.title=active?'Pause':'Play';
      play.setAttribute('aria-label',play.title);
    }
    loop.setAttribute('aria-pressed',String(repeat));
    for (const b of keys.children) b.setAttribute('aria-current', String(+b.dataset.key===current));
    pose.value=String(Math.round(value*100));
    find('[data-pose-label]').textContent=pose.value+'%';
    const fits=p.keys.every(([t]) => Math.abs(t-fraction)>=.01-1e-7);
    add.disabled=!fits || p.keys.length>=32;
    remove.disabled=current<1 || current===p.keys.length-1;
  }
  function set(value) {
    const p=get();
    if (current<0 && add.disabled) return alert('Choose a time at least 1% away from a keyframe. Up to 32 fit.');
    const next = p.keys.slice();
    if (current>=0) next[current]=[next[current][0],value];
    else {
      next.push([position(),value]);
      next.sort(([a],[b])=>a-b);
    }
    edit({keys:next},'pose');
  }
  function shift(i,t) {
    const p=get();
    if (i===0 || i===p.keys.length-1) return;
    t=clamp(t,p.keys[i-1][0]+.01,p.keys[i+1][0]-.01);
    const next=p.keys.slice();
    next[i]=[t,next[i][1]];
    edit({keys:next},'shift',t*p.duration);
  }
  function choose(i) {
    const p=get();
    inspect();
    stage.seek(p.keys[i][0]*p.duration);
  }
  pose.oninput=()=>set(+pose.value/100);
  pose.onchange=finish;
  add.onclick=()=>{set(Math.round(stage.pose*100)/100); finish();};
  remove.onclick=()=>{
    if (remove.disabled) return;
    edit({keys:get().keys.filter((_,i)=>i!==current)});
  };
  let drag;
  const ratio = e => {
    const rect=keys.getBoundingClientRect();
    return clamp((e.clientX-rect.left)/rect.width);
  };
  lanes.onpointerdown=e=>{
    if (e.button !== 0 || e.target===scrub) return;
    const key=e.target.closest('[data-key]');
    const i=key ? Number(key.dataset.key) : -1;
    if (key) choose(i);
    else stage.seek(ratio(e)*get().duration);
    drag={id:e.pointerId,i,start:e.clientX};
    lanes.setPointerCapture(e.pointerId);
    lanes.classList.add('grabbing');
  };
  lanes.onpointermove=e=>{
    if (drag?.id!==e.pointerId) return;
    if (drag.i<0) stage.seek(ratio(e)*get().duration);
    else if (Math.abs(e.clientX-drag.start)>2) shift(drag.i,ratio(e));
  };
  lanes.onlostpointercapture=()=>{drag=null;finish();lanes.classList.remove('grabbing');};
  keys.onclick=e=>{ if(e.detail===0 && e.target.dataset.key) choose(+e.target.dataset.key); };
  keys.onkeydown=e=>{
    if (!['ArrowRight','ArrowLeft'].includes(e.key)) return;
    e.preventDefault();
    const i=+e.target.dataset.key;
    shift(i,get().keys[i][0]+(e.key==='ArrowRight'?.01:-.01));
    finish();
  };
  scrub.oninput=()=>stage.seek(Number(scrub.value));
  find('.speed select').onchange=e=>stage.speed(+e.target.value);
  play.onclick=()=>stage.playing ? stage.pause() : stage.play();
  loop.onclick=()=>stage.loop(loop.getAttribute('aria-pressed')!=='true');
  find('[data-cmd=start]').onclick=()=>stage.seek(0);
  find('[data-cmd=end]').onclick=()=>stage.seek(get().duration);
  find('[data-cmd=replay]').onclick=()=>stage.play(true);
  return {render,tick};
}
