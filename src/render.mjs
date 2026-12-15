import { artwork, stroke } from './art.mjs';
import { dimensions, workflows } from './project.mjs';

const sans = (size, weight=500) => `${weight} ${size}px "Motion Sans", sans-serif`;
const italic = size => `italic ${size}px "Motion Display", serif`;
const rgb = color => [1,3,5].map(i => parseInt(color.slice(i,i+2),16));
export function mix(a,b,t) {
  const dest = rgb(b);
  return 'rgb(' + rgb(a).map((n,i) => Math.round(n + (dest[i]-n)*t)).join(',') + ')';
}
export function foreground(color) {
  const [r,g,b] = rgb(color).map(n => (n/255)**2.2);
  return r*.2126 + g*.7152 + b*.0722 > .2 ? '#10212d' : '#ffffff';
}

export function layout(project) {
  const [w,h] = dimensions(project.size);
  let options;
  if (w === 970) options = {
    brand: [40,38,19,389], title: [38,112,57,425], caption: [40,148,17,416],
    scene: [454,1,496,248], primary: [40,179,155,44], secondary: [207,179,142,44],
    compass: [933,35,15],
  };
  else if (w === 728) options = {
    brand: [20,22,13,288], title: [19,67,37,282],
    scene: [312,0,209,90], primary: [544,14,151,32], secondary: [544,50,151,29],
  };
  else if (h === 100) options = {
    brand: [11,16,10,137], title: [10,49,20,145],
    scene: [153,4,167,92], primary: [11,65,104,25],
  };
  else if (w === 160) options = {
    brand: [11,34,11,138], title: [11,101,30,138], stacked: true,
    scene: [0,171,160,208], compass: [138,158,10], wrap: [80,416,14,138], primary: [12,489,136,40], secondary: [12,539,136,38],
  };
  else if (h === 600) options = {
    brand: [23,39,18,252], title: [21,112,47,257], stacked: true,
    caption: [23,199,14,254], scene: [1,214,298,250], primary: [24,477,252,45], secondary: [24,534,252,43],
  };
  else {
    options = {
      brand: [15,20,12,240], title: [14,61,32,272],
      scene: [15,66,270,134], primary: [15,204,134,33], secondary: [157,204,128,33],
      compass: [274,21,11],
    };
    const scale = w/300;
    for (const field of Object.keys(options)) options[field] = options[field].map(n => n*scale);
  }
  if (!project.url) delete options.secondary;
  return { w, h, ...options };
}

function background(c,p,l) {
  const {w,h} = l;
  const gradient = h>w ? c.createLinearGradient(0,0,w*.4,h) : c.createLinearGradient(0,0,w,h*.2);
  gradient.addColorStop(0,mix(p.paper,'#ffffff',.64));
  gradient.addColorStop(1,p.paper);
  c.fillStyle=gradient;
  c.fillRect(0,0,w,h);
  c.save();
  const [x,y,a,b] = l.scene;
  if (p.template === 'cardboard' && !p.asset) {
    const step = w===970 || h===600 ? 19 : 13;
    const grid = h>w ? c.createLinearGradient(0,0,0,h*.72) : c.createLinearGradient(0,0,w*.83,0);
    grid.addColorStop(0,p.ink+'06');
    grid.addColorStop(.35,p.ink+'08');
    grid.addColorStop(.76,p.ink+'1b');
    for(let u=0;u<w;u+=step) stroke(c,grid,.65,[u+.5,0],[u+.5,h]);
    for(let v=0;v<h;v+=step) stroke(c,grid,.65,[0,v+.5],[w,v+.5]);
    if (w === 970 || h === 600) {
      for (const [u,v] of [[x+15,y+25],[x+15,y+b-26],[x+a-20,y+b-26]]) {
        stroke(c,p.accent+'85',1,[u-5,v],[u+5,v]);
        stroke(c,p.accent+'85',1,[u,v-5],[u,v+5]);
      }
    }
    if(l.compass) {
      const [cx,cy,r] = l.compass;
      c.translate(cx,cy);
      c.strokeStyle=p.ink+'99'; c.lineWidth=.8;
      c.beginPath(); c.arc(0,0,r*.8,0,Math.PI*2); c.stroke();
      stroke(c,p.ink+'80',.7,[0,-r-2],[0,r+2]);
      stroke(c,p.ink+'80',.7,[-r-2,0],[r+2,0]);
      c.rotate(.47);
      c.beginPath(); c.moveTo(0,-r); c.lineTo(r/3,r*.44); c.lineTo(0,r*.25); c.lineTo(-r/3,r*.44);
      c.closePath(); c.fillStyle=p.accent+'b0'; c.fill(); c.stroke();
    }
  } else {
    c.translate(x+a*.5,y+b*.5);
    const r = Math.min(a,b) * .47;
    for(const scale of [1,1.2,1.4]) {
      c.beginPath(); c.arc(0,0,r*scale,0,Math.PI*2);
      c.strokeStyle=p.accent+'30'; c.lineWidth=.7; c.stroke();
    }
    c.beginPath(); c.arc(0,0,r,0,Math.PI*2);
    c.fillStyle = '#ffffff44'; c.fill();
  }
  c.restore();
  c.strokeStyle=p.ink+'10'; c.lineWidth=1;
  c.strokeRect(.5,.5,w-1,h-1);
}

function box(c,x,y,w,h,r,color) {
  c.beginPath(); c.roundRect(x,y,w,h,r); c.fillStyle=color; c.fill();
}
function brand(c,p,[x,y,size,width]) {
  const mark = size*1.4;
  c.save();
  c.translate(x,y);
  box(c,0,-mark/2,mark,mark,.23*mark,p.accent);
  c.save();
  c.translate(mark/2,0);
  c.scale(mark/30,mark/30);
  c.strokeStyle = foreground(p.accent);
  c.lineWidth = 2;
  if (p.template === 'cardboard') {
    stroke(c,c.strokeStyle,2,[-9,5],[4,5],[9,-5],[-4,-5],[-9,5],[-8,5]);
  } else if (p.template === 'speaker') {
    for (let i=-2; i<=2; i++) stroke(c,c.strokeStyle,2.3,[i*3.5,7-Math.abs(i)*2],[i*3.5,-7+Math.abs(i)*2]);
  } else {
    c.beginPath(); c.arc(0,0,7,0,Math.PI*2); c.stroke();
    stroke(c,c.strokeStyle,2,[-10,0],[10,0]);
  }
  c.restore();
  c.fillStyle=p.ink; c.textBaseline='middle'; c.font=sans(size,780); c.letterSpacing= -size*.04+'px';
  c.fillText(p.brand,mark*1.32,1,width-mark*1.32);
  c.restore();
}

function title(c,p,l) {
  const [x,y,max,width] = l.title;
  const start = p.headline.trim(), end = p.highlight.trim();
  function measure(n) {
    c.font=sans(n,760); c.letterSpacing= -n*.06+'px';
    const a = c.measureText(start).width;
    c.font=italic(n); c.letterSpacing= -n*.04+'px';
    const b = c.measureText(end).width;
    const pad = start && end ? n*.22 : 0;
    return { a, pad, width: l.stacked ? Math.max(a,b) : a+b+pad };
  }
  c.save();
  const size = Math.min(max,max*(width-3)/Math.max(1,measure(max).width));
  const {a,pad} = measure(size);
  c.font=sans(size,760); c.letterSpacing= -size*.06+'px'; c.fillStyle=p.ink;
  const baseline = y - (max-size)*.28;
  c.fillText(start,x,baseline);
  c.font=italic(size); c.letterSpacing= -size*.04+'px'; c.fillStyle=p.accent;
  c.fillText(end,l.stacked ? x : x+a+pad,baseline + (l.stacked ? size*1.02 : 0));
  c.restore();
  if(l.wrap && p.caption) {
    const [cx,top,n,w] = l.wrap;
    c.save(); c.fillStyle=p.ink; c.font=sans(n,500); c.textAlign='center';
    const words=p.caption.trim().split(/\s+/);
    let line = '';
    while (words.length && c.measureText(line + words[0]).width <= w) line += words.shift()+' ';
    c.fillText(line.trim() || words.shift() || '',cx,top,w);
    c.fillText(words.join(' '),cx,top+n*1.35,w);
    c.restore();
  }
  if(l.caption) {
    const [left,bottom,n,w] = l.caption;
    c.fillStyle=p.ink; c.font=sans(n,500);
    c.fillText(p.caption,left,bottom,w);
  }
}

function button(c,p,rect,text,primary,outbound) {
  const [x,y,w,h] = rect;
  const r = Math.min(h*.23,10);
  const size = Math.min(16,h*.4,w*.115);
  c.save();
  c.translate(x,y);
  if(primary) {
    box(c,0,0,w,h,r,p.accent);
    c.fillStyle=foreground(p.accent);
  } else {
    box(c,0,0,w,h,r,'#ffffffbd');
    c.strokeStyle=p.accent+'60'; c.lineWidth=1; c.stroke();
    c.fillStyle=p.ink;
  }
  c.textBaseline='middle'; c.font=sans(size,740);
  const measure = Math.min(w-size*2.6,c.measureText(text).width);
  const start = (w-measure-size*1.59)/2;
  c.fillText(text, start+(outbound ? 0 : 1.59*size),h/2+.8,measure);
  c.translate(outbound ? w-start-size*.55 : start+size*.55, h/2);
  c.scale(size/20,size/20);
  c.lineJoin='round'; c.lineCap='round';
  const icon = c.fillStyle;
  if(outbound) {
    stroke(c,icon,2,[-7,7],[7,-7],[-6,-7]); stroke(c,icon,2,[7,-7],[7,6]);
  } else {
    stroke(c,icon,1.75,[0,-9],[10,-4],[0,1],[-10,-4],[0,-9]);
    stroke(c,icon,1.75,[-10,0],[0,5],[10,0]);
    stroke(c,icon,1.75,[-10,4],[0,9],[10,4]);
  }
  c.restore();
}

export function toggleLabel(p,pose) {
  if (p.asset) return pose >= .5 ? 'Zoom out' : 'Zoom in';
  return workflows[p.template].controls[pose >= .5 ? 1 : 0];
}

export function draw(canvas, p, plates, image, pose, { movie = false, ratio = 1 } = {}) {
  const l = layout(p);
  const width = Math.round(l.w*ratio), height = Math.round(l.h*ratio);
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width=width;
    canvas.height=height;
  }
  const c = canvas.getContext('2d', { alpha: false });
  c.save();
  c.scale(width/l.w,height/l.h);
  c.imageSmoothingQuality = 'high';
  background(c,p,l);
  artwork(c,p,plates,image,l.scene,pose,(l.w === 970 || l.h === 600) && p.scale <= 106);
  brand(c,p,l.brand);
  title(c,p,l);
  if (p.url || !movie) {
    const text = p.url ? p.action || 'Learn more' : (pose >= .5 || p.asset ? toggleLabel(p,pose) : (p.action || toggleLabel(p,pose)));
    button(c,p,l.primary,text,true,!!p.url);
  }
  if (!movie && l.secondary) button(c,p,l.secondary,toggleLabel(p,pose),false,false);
  c.restore();
  return l;
}
