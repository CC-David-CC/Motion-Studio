import bounds from './art/bounds.json' with { type: 'json' };
import { clamp, workflows } from './project.mjs';
import { mix, foreground } from './colors.mjs';

const tau = Math.PI * 2;
function polygon(c, fill, points) {
  c.beginPath();
  for (const [x,y] of points) c.lineTo(x,y);
  c.closePath();
  c.fillStyle = fill;
  c.fill();
}
function oval(c, fill, x, y, w, h = w) {
  c.fillStyle = fill;
  c.beginPath();
  c.ellipse(x, y, w, h, 0, 0, tau);
  c.fill();
}
function shade(c, x, x2, stops) {
  const g = c.createLinearGradient(x, 0, x2, 0);
  stops.forEach((color,i) => g.addColorStop(i / (stops.length-1), color));
  return g;
}

export function stroke(c, color, width, ...points) {
  c.beginPath();
  for (const [x,y] of points) c.lineTo(x,y);
  c.lineWidth = width;
  c.strokeStyle = color;
  c.stroke();
}

// Registered orthographic plates. Each seam moves all of the floors above it.
function house(c, plates, pose, tall, veryTall, legend, ink) {
  const [scale, drop, gap] = veryTall ? [.97, 198, 139] : tall ? [.83, 122, 89] : [.59, 61, 46];
  const zoom = 1 + pose * (scale - 1);
  const shifts = [.30, .15, 0].map(offset => clamp((pose-offset) / .7));
  const levels = [0];
  for (const fraction of shifts) levels.push(levels.at(-1) - gap * fraction);
  c.translate(0, -10 + pose * (drop + 10));
  c.save();
  c.scale(zoom, zoom);
  c.shadowColor = '#16253369';
  c.shadowBlur = Math.max(2, 9 * c.getTransform().a);
  c.shadowOffsetY = 6 * c.getTransform().a;
  polygon(c, '#18323766', [[-289, 60], [-151,-23], [289,71], [151,155]]);
  c.restore();
  if (pose > .65) {
    c.save();
    c.globalAlpha = clamp((pose - .65) / .35);
    c.setLineDash([5,4]);
    for (const [x,y] of [[-137,39], [120,94], [205,46], [-58,-6]])
      stroke(c, ink + 'aa', 1.6, [x*zoom,y*zoom], [x*zoom,(y-108)*zoom + levels[3]]);
    c.restore();
  }
  const labels = ['Terrain', 'Ground floor', 'Upper floor', 'Roof'];
  const parts = ['site', 'lower', 'upper', 'roof'];
  for (const [i,name] of parts.entries()) {
    c.save();
    c.translate(0, levels[i]);
    c.scale(zoom,zoom);
    const contact = 1 - clamp(shifts[i] * 3);
    if (!(contact >= 1)) c.drawImage(plates[name], ...bounds[name]);
    if (contact > 0) {
      c.globalAlpha = contact;
      c.drawImage(plates[name + '-shaded'], ...bounds[name]);
    }
    c.restore();
  }
  if (tall && legend) {
    c.font = 'bold ' + (veryTall ? 34 : 22) + 'px "Motion Sans"';
    c.letterSpacing = '1.5px';
    const lift = -10 + pose * (drop+10);
    for (const [part, x, y, end] of [['Roof', -45,-97, veryTall ? -283 : -193], ['Terrain', -42,96,veryTall ? 360 : 251]]) {
      const reach = veryTall ? -279 : -254;
      const px = x * zoom, py = y*zoom + (part === 'Roof' ? levels[3] : 0);
      const dy = end - lift;
      stroke(c,ink+'9a',veryTall ? 2.6 : 1.5,[px,py],[-146,dy],[reach,dy]);
      oval(c,'#fff',px,py,7); oval(c,ink,px,py,4.5);
      c.fillStyle=ink;
      c.fillText(part.toUpperCase(),reach,dy-(veryTall ? 16 : 10));
    }
    return;
  }
  if (!legend || pose < .87) return;
  c.globalAlpha = clamp((pose - .87) / .13);
  c.font = 'bold 15px "Motion Sans"';
  c.letterSpacing = '1px';
  const pins = [[-82, 92], [93, 6], [-69, -35], [46, -109]];
  for (const [i,label] of labels.entries()) {
    const [x,y] = pins[i];
    const direction = i % 2 ? 1 : -1;
    const end = 292 * direction;
    const py = y * zoom + levels[i], px = x * zoom;
    const leader = [48, -61, -138, -198][i];
    stroke(c, ink + 'ac', 1.2, [px,py], [px + direction*45,leader], [end,leader]);
    oval(c,'#fff',px,py,5);
    oval(c,ink,px,py,3.5);
    c.fillStyle = ink;
    c.textAlign = direction > 0 ? 'right' : 'left';
    c.fillText(label.toUpperCase(), end, leader-8);
  }
}

function cylinder(c, y, h, r, skin, top) {
  const ry = r * .28;
  c.fillStyle = skin;
  c.beginPath();
  c.ellipse(0, y, r, ry, 0, Math.PI, tau);
  c.ellipse(0, y+h, r, ry, 0, 0, Math.PI);
  c.closePath();
  c.fill();
  oval(c, top, 0, y, r, ry);
}

function speaker(c, pose, tall, {accent, brand}) {
  const copper=accent.toLowerCase()===workflows.speaker.accent;
  const shadeColor=t=>mix(accent,t<0?'#100e21':'#ffffff',Math.abs(t));
  const badge=brand.trim().split(/\s+/)[0];
  const mark=Array.from(badge).length<=7 ? badge.toLowerCase() :
    brand.trim().split(/\s+/).slice(0,3).map(word=>Array.from(word)[0]).join('').toUpperCase();
  const spread = pose * (tall ? 1.45 : 1);
  const z = 1 - .26 * pose;
  c.translate(0, (tall ? 102 : 68) * pose);
  c.scale(z,z);
  const alloy = shade(c,-142,142,['#84391c','#ffbc85','#ffe3bd','#d37f50','#873616','#faac78']);
  const rubber = shade(c,-145,145,['#362d29','#696059','#4a3d36','#211f1e','#463b35']);
  const fabric = shade(c,-147,147,copper?['#672619','#cf5334','#fc895d','#ea6741','#c44424','#812a18','#ae462d']:
    [-.46,.08,.38,.18,-.04,-.46,-.14].map(shadeColor));
  c.save();
  c.shadowColor = '#5b2a2866';
  c.shadowBlur = 13;
  oval(c, '#58281935', 0,121,147,40);
  c.restore();
  cylinder(c, 91, 17, 129, rubber, '#44362b');
  cylinder(c, 74, 19, 139, alloy, '#e8ad85');
  cylinder(c, -55, 137, 146, fabric, '#ffb58b');
  // A wraparound staggered weave, foreshortened at the sides.
  for (let i=0; i<22; i++) {
    for (let j=1; j<68; j++) {
      const a = Math.PI * (j + (i%2)*.5) / 68;
      const x = 145.7 * Math.cos(a), y = -51 + i*6 + 41*Math.sin(a);
      const rx = 2.2 * Math.sin(a);
      oval(c,copper?'#ffc8a982':'#ffffff55',x,y+1,rx,2);
      oval(c,copper?'#5a1c1599':'#160f28a6',x,y,rx,2);
    }
  }
  c.save();
  c.fillStyle = copper?'#542719':shadeColor(-.64);
  c.beginPath(); c.roundRect(-31,36,62,32,7); c.fill();
  c.fillStyle = copper?'#fbc69d':'#ffffff'; c.font='bold 15px "Motion Sans"'; c.textAlign='center';
  c.fillText(mark,0,57,52);
  c.restore();
  cylinder(c, -72, 19, 145, alloy, '#ffbf94');
  oval(c, '#3a241d', 0,-72,128,36);
  c.translate(0,-75*spread);
  cylinder(c, -90, 24, 115, rubber, '#54473e');
  oval(c,'#201b19',0,-90,103,29);
  oval(c,shade(c,-80,80,['#181616','#746258','#382a25']),0,-89,84,23);
  oval(c,alloy,0,-87,35,10);
  c.translate(0,-106*spread);
  cylinder(c,-109,22,147,alloy,'#ffdcba');
  oval(c,copper?'#be5028':shadeColor(-.24),0,-108,139,39);
  oval(c,shade(c,-138,138,copper?['#ffb688','#f9824a','#ef6023']:
    [.61,.32,.13].map(shadeColor)),0,-108,136,37);
  c.save();
  c.translate(0,-109); c.scale(1,.42);
  stroke(c,'#fff7dc',5,[-68,0],[-42,0]);
  stroke(c,'#fff7dc',5,[42,0],[68,0]); stroke(c,'#fff7dc',5,[55,-13],[55,13]);
  oval(c,accent,0,0,28);
  polygon(c,copper?'#fff6e6':foreground(accent),[[-6,-13],[13,0],[-6,13]]);
  c.restore();
}

function solar(c, p, accent) {
  const light = clamp(p * 3);
  c.save(); c.translate(-112,-87);
  c.rotate(p * .8);
  for (let i=0; i<12; i++) {
    c.rotate(Math.PI/6);
    stroke(c,'#f1a138',6,[68,0],[78+10*light,0]);
  }
  oval(c,'#ed9827',0,3,54);
  oval(c,'#ffca47',0,0,54);
  oval(c,'#ffe695',-19,-22,11);
  c.restore();
  oval(c,'#1838751e',-66,105,171,31);
  oval(c,'#1838751e',173,108,86,20);
  // Sunlight beams arrive before the battery begins to charge.
  for (const x of [-27,0,27]) {
    stroke(c,'#ffb338',5,[-54+x*.7,-43-x*.44],[-54+x*.7+44*light,-43-x*.44+60*light]);
  }
  stroke(c,'#24417d',9,[11,86],[90,106],[164,85]);
  for (let i=0; i<5; i++) {
    const pos = (p * 3 + i/5) % 1;
    if (p > .3 && pos <= (p-.3)*3) oval(c, '#ffe065',11+153*pos,86+20*(1-Math.abs(2*pos-1)),5);
  }
  polygon(c,'#3f608c',[[-190,96],[-176,100],[-161,36],[-180,24]]);
  polygon(c,'#3f608c',[[-18,115],[-2,118],[16,43],[1,32]]);
  c.save();
  c.transform(.91,.18,-.55,.59,-138,-19);
  c.fillStyle='#29476d'; c.fillRect(-7,-4,237,181);
  c.fillStyle='#fff'; c.fillRect(-7,-9,237,175);
  const sheen=shade(c,0,210,['#356edf',accent,'#1f357a']);
  for (let i=0; i<5; i++) for (let j=0; j<4; j++) {
    c.beginPath(); c.roundRect(i*45,j*40,42,37,5); c.fillStyle=sheen; c.fill();
    for(let s=1;s<4;s++) stroke(c,'#b4defc70',.85,[i*45+s*10.5,j*40],[i*45+s*10.5,j*40+37]);
  }
  polygon(c,'#ffffff26',[[10,0],[94,0],[181,156],[99,156]]);
  c.restore();
  c.translate(176,8);
  cylinder(c,-83,154,56,shade(c,-56,56,['#adc6e0','#f3fdff','#b7cfe0','#8cb0d0']),'#fff');
  cylinder(c,-95,12,25,'#597ea7','#9dbce4');
  c.beginPath(); c.roundRect(-27,-45,54,101,9); c.fillStyle='#203959'; c.fill();
  for(let i=0;i<4;i++) {
    c.fillStyle = p >= .54+i*.13 ? '#8bfaba' : '#536a80';
    c.beginPath(); c.roundRect(-19,27-i*22,38,17,3); c.fill();
  }
}

export function artwork(c, project, plates, asset, rect, pose, legend) {
  const [x, y, w, h] = rect;
  const tall = h/w > .75;
  const veryTall = h/w > 1.1;
  c.save();
  c.translate(x+w*(.5+project.x/100),y+h*(.5+project.y/100));
  const factor = project.scale/100;
  c.scale(factor,factor);
  if (asset) {
    const z = Math.min(w/asset.width, h/asset.height) * (.82+.16*pose);
    c.translate(0, h * (.04 - pose * .08));
    c.rotate((pose-.5)*.12);
    c.scale(z,z);
    c.drawImage(asset,-asset.width/2,-asset.height/2);
  } else if (project.template === 'cardboard') {
    const z = Math.min(w / 630, h / (veryTall ? 736 : tall ? 536 : 340));
    c.scale(z,z);
    house(c,plates,pose,tall,veryTall,legend,project.ink);
  } else if (project.template === 'speaker') {
    const z = Math.min(w / 344, h / (tall ? 462 : 382));
    c.scale(z,z);
    speaker(c,pose,tall,project);
  } else {
    const z = Math.min(w/520, h/360);
    c.scale(z,z);
    solar(c,pose,project.accent);
  }
  c.restore();
}
