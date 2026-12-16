import { limits, sizes, workflows } from './project.mjs';
import { aiMarkup } from './ai-dialog.mjs';
import { icon, logo } from './icons.mjs';

const sizeName = s => s.replace('x',' × ');
const button = (cmd, ico, name, cls='', text='') =>
  `<button type="button" data-cmd="${cmd}" class="${cls}" aria-label="${name}" title="${name}">${icon(ico)}${text ? `<span>${text}</span>` : ''}</button>`;
const input = (key,title,props='') => `<label>${title}<input data-field="${key}" maxlength="${limits[key]}" autocomplete="off" ${props}></label>`;
const range = (key,label,min,max,step=1) => `<label class="range"><span>${label}</span><output data-out="${key}"></output>
  <input data-field="${key}" min="${min}" max="${max}" step="${step}" type="range"></label>`;
export const formats = {
  html: ['code','Interactive HTML','One standalone file with controls and fonts.'],
  mp4: ['video','MP4 video','Silent H.264 video at 30 fps. Rendered on this device.'],
  png: ['image','PNG image','A still of the current frame without interactive controls.'],
  json: ['file','Project file','Editable .motion.json with a copy of your image.'],
};

export function markup(webos) {
  // Compiled UI strings only. Project content is assigned to textContent or input.value.
  return `<div class="shell" data-panel="" data-tab="design">
    <header>
      <div class="wordmark">${logo}<span>Motion Studio</span></div>
      <div class="project-name"><label>
        <input data-field="name" aria-label="Project name" maxlength="64" autocomplete="off">
        ${icon('pen',14)}
      </label><span data-state>New project</span></div>
      <div class="grow"></div>
      <div class="group history">
        ${button('undo','undo','Undo')}${button('redo','redo','Redo')}
      </div>
      <div class="group files">
        <div class="file-menu">
          ${button('open','open','Open project','quiet','Open')}
          <div class="menu" data-menu hidden>
            ${webos ? button('workspace-open','open','Open from My Files','','Open from My Files') : ''}
            ${button('local-open','laptop','Open from device','','Open from device')}
            ${webos ? button('save-as','folderPlus','Save as in My Files','','Save as in My Files') : ''}
            ${button('download','download','Download project','','Download project')}
          </div>
        </div>
        ${button('save','save',webos ? 'Save to My Files' : 'Save project','quiet','Save')}
        ${button('export','export','Export','primary','Export')}
      </div>
    </header>
    <aside class="library">
      <div class="panel-title"><h2>Templates</h2>${button('hide','close','Close templates','compact close-panel')}</div>
      ${button('ai','spark','Create with AI','create-ai','Create with AI')}
      <div class="templates">
        ${Object.entries(workflows).map(([key,v]) => `<button class="template" data-template="${key}">
          <div class="thumb"><canvas aria-hidden="true"></canvas><i>${icon('check',13)}</i></div>
          <b>${v.name}</b><small>${v.label}</small>
        </button>`).join('')}
      </div>
      <section class="assets">
        <h2>Artwork</h2>
        <button class="drop" data-cmd="image">${icon('image')}<span>Import image</span></button>
        ${webos ? button('workspace-image','open','Image from My Files','image-file','From My Files') : ''}
        <div class="asset-label" hidden><span></span>${button('remove-image','trash','Restore template artwork','compact')}</div>
      </section>
      <div class="bottom-help">${button('help','help','Offline guide','guide','Offline guide')}</div>
    </aside>
    <main>
      <div class="canvas-tools">
        ${button('templates','grid','Templates','panel-left','Templates')}
        <label class="size">${icon('screen',17)}
          <select data-field="size" aria-label="Canvas size">${sizes.map(s => `<option value="${s}">${sizeName(s)}</option>`).join('')}</select>
          ${icon('down',14)}
        </label>
        <div class="grow"></div>
        <div class="group zoom">
          ${button('zoom-out','minus','Zoom out','compact')}
          <button data-cmd="fit" title="Fit to canvas" aria-label="Fit to canvas">100%</button>
          ${button('zoom-in','plus','Zoom in','compact')}
        </div>
        ${button('preview','eye','Preview','preview','Preview')}
        ${button('inspector','tune','Edit design','panel-right','Edit')}
      </div>
      <div class="workspace"><div class="mat"><div class="artboard"><div data-stage></div></div></div></div>
    </main>
    <aside class="inspector">
      <nav aria-label="Inspector">
        <button data-tab="design">Design</button><button data-tab="motion">Motion</button>
        <button data-tab="source" aria-label="Project JSON">${icon('code',16)} JSON</button>
        ${button('hide','close','Close inspector','compact close-panel')}
      </nav>
      <div data-pane="design">
        <section>
          <h2>Copy</h2>
          ${input('brand','Brand')}
          ${input('headline','Headline')}
          ${input('highlight','Emphasis')}
          <label>Caption<textarea data-field="caption" maxlength="80" rows="2"></textarea></label>
          <small data-caption hidden>Caption hidden at this size</small>
        </section>
        <section>
          <h2>Call to action</h2>
          ${input('action','Button label')}
          ${input('url','Destination','type="url" inputmode="url" placeholder="https:// (optional)"')}
          <small data-url-error hidden>Enter an HTTPS link or leave it empty.</small>
          <small data-local-link hidden>With no link, the button plays the interaction.</small>
        </section>
        <section class="colors">
          <h2>Colors</h2>
          ${[['paper','Background'],['ink','Text'],['accent','Accent']].map(([k,label]) =>
            `<label><span>${label}</span><div><input type="color" data-field="${k}"><output data-out="${k}"></output></div></label>`).join('')}
        </section>
      </div>
      <div data-pane="motion" hidden>
        <section><h2>Timing</h2>
          ${range('duration','Duration',2,10,.1)}
          <label>Easing<select data-field="easing">
            <option value="smooth">Smooth</option><option value="gentle">Gentle</option>
            <option value="linear">Linear</option><option value="swift">Quick start</option>
          </select></label>
        </section>
        <section><h2>Keyframes</h2>
          <p>Scrub to a frame and set the amount of motion. Drag a diamond to change its time.</p>
          <label class="range"><span>Pose</span><output data-pose-label></output>
            <input type="range" min="0" max="100" step="1" data-pose aria-label="Keyframe pose"></label>
          <div class="group key-actions">${button('add-key','key','Add keyframe','outline','Add keyframe')}${button('remove-key','trash','Delete keyframe','outline')}</div>
          <small>The first and last frames stay in place.</small>
        </section>
        <section><div class="section-row"><h2>Artwork</h2>${button('reset-art','undoAll','Reset placement','compact')}</div>
          ${range('scale','Scale',50,150)}${range('x','Horizontal',-40,40)}${range('y','Vertical',-40,40)}
        </section>
      </div>
      <div data-pane="source" hidden>
        <section><h2>Project JSON</h2>
          <p>Edit the project data here. Apply to update the canvas. Image bytes stay in the project.</p>
          <textarea aria-label="JSON source" spellcheck="false" data-source></textarea>
          <p data-source-error role="alert"></p>
          <div class="group"><button data-cmd="apply" class="primary">Apply</button><button data-cmd="revert">Reset</button></div>
        </section>
      </div>
    </aside>
    <section class="timeline" aria-label="Timeline">
      <div class="transport">
        <h2>Timeline</h2>
        <div class="group playback">
          ${button('start','start','Go to start','compact')}
          ${button('play','play','Play','primary play')}
          ${button('end','end','Go to end','compact')}
        </div>
        <div class="time"><b data-time>0.00</b><span>/</span><span data-duration>5.00 s</span></div>
        <div class="grow"></div>
        ${button('replay','undoAll','Replay','compact')}
        ${button('loop','repeat','Loop','compact')}
        <label class="speed"><select aria-label="Playback speed">
          ${[.25,.5,1,1.5,2].map(s => `<option value="${s}" ${s===1?'selected':''}>${s}×</option>`).join('')}
        </select>${icon('down',12)}</label>
      </div>
      <div class="tracks">
        <div class="tracknames"><div></div>
          <button data-cmd="motion-tab">${icon('layers',15)}<span data-track>Building</span></button>
          <button data-cmd="design-tab">${icon('text',15)}<span>Copy</span></button>
        </div>
        <div class="lanes">
          <div class="ruler"></div>
          <div class="lane art-lane" aria-label="Motion keyframes"><div data-keys></div></div>
          <div class="lane copy-lane"><span data-copy></span></div>
          <div class="playhead"></div>
          <input aria-label="Timeline position" type="range" min="0" max="5" step="0.001" data-scrub>
        </div>
      </div>
    </section>
    <div class="shade" data-cmd="hide" hidden></div>
    <div role="status" aria-live="polite" class="toast" hidden></div>
    <input type="file" data-open-project accept=".motion.json,.json,application/json" hidden>
    <input type="file" data-open-image accept="image/png,image/jpeg,image/webp" hidden>
    ${aiMarkup()}
    <dialog data-preview aria-label="Preview">
      <div class="dialog-bar"><h2>Preview</h2>${button('close','close','Close preview')}</div>
      <div class="preview-mat"><div data-player></div></div>
      <div class="preview-help"><span>Tap the artwork to interact</span>${button('preview-replay','undoAll','Replay preview','outline','Replay')}</div>
    </dialog>
    <dialog data-help aria-label="Offline guide">
      <div class="dialog-bar"><h2>Offline guide</h2>${button('close','close','Close guide')}</div>
      <ol>
        <li><b>Start with a template.</b> Edit the text and colors. Drag the artwork to position it, or use its arrow keys. Import a PNG, JPEG or WebP to replace it.</li>
        <li><b>Create with AI.</b> With WebOS compute or the private AI launcher, describe an idea under Templates. Review the price or usage notice, generate a draft, then choose Edit animation. Saved drafts work offline.</li>
        <li><b>Try the animation.</b> Click the picture, press Space to play or pause, or drag the timeline. Select a diamond to edit a keyframe in Motion.</li>
        <li><b>Keep your work.</b> ${webos?'Save uses your signed-in My Files account. For an offline copy, choose Open → Download project.':'Save downloads a .motion.json file. Open it later from your device.'} A project includes its imported picture.</li>
        <li><b>Export on this device.</b> HTML runs by itself and responds to clicks. MP4 uses the browser’s FFmpeg and plays a silent animation. Export all sizes to get a ZIP.</li>
      </ol>
      <p>The local version runs without internet after setup. WebOS sign-in and My Files need the desktop service. Destination links open only when clicked.</p>
      ${webos ? '<p><a href="/notices/ffmpeg-core-0.12.10-sources.tar" download>FFmpeg source and licenses (68 MiB)</a></p>' : ''}
    </dialog>
    <dialog data-export aria-label="Export">
      <div class="dialog-bar"><h2>Export</h2>${button('close','close','Close export')}</div>
      <div class="export-options">
        ${Object.entries(formats).map(([type,[ico,title,desc]]) =>
          `<button data-format="${type}">${icon(ico,22)}<span><b>${title}</b><small>${desc}</small></span><i></i></button>`).join('')}
        <label>Sizes<select data-batch aria-label="Export sizes"><option value="one">Current size</option><option value="all">All 7 sizes · ZIP</option></select></label>
      </div>
      <div class="export-job" hidden>
        <b data-job-title></b><progress max="100" value="0"></progress>
        <small data-job-detail></small>
      </div>
      <div class="dialog-actions"><button data-cmd="cancel" hidden>Cancel export</button>
        <button class="primary" data-cmd="render">${icon('download')}<span>Download HTML</span></button>
      </div>
    </dialog>
  </div>`;
}
