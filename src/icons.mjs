// A shared 24-unit stroke grid for the editor.
const paths = {
  spark: 'M10 3c1.4 7 2 8 8 9-6 1-6.6 2-8 9-1.4-7-2-8-8-9 6-1 6.6-2 8-9Zm9-1v6m-3-3h6m-2 11v4m-2-2h4',
  undo: 'M9 5 3 11l6 6M3 11h11a7 7 0 0 1 7 7',
  redo: 'M15 5l6 6-6 6m6-6H10a7 7 0 0 0-7 7',
  open: 'M3 17V6a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v1M3 19l2-8h17l-2 8a1 1 0 0 1-1 1H4Z',
  save: 'M4 4h12l4 4v12H4ZM8 4v6h7V4M8 20v-6h8v6',
  download: 'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',
  export: 'M12 16V3M6 9l6-6 6 6M4 15v5h16v-5',
  down: 'm6 9 6 6 6-6', right:'m9 6 6 6-6 6',
  grid: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  layers:'m2 7 10-5 10 5-10 5ZM3 12l9 5 9-5M3 17l9 5 9-5',
  image:'M4 4h16v16H4ZM4 16l5-5 5 5 3-3 3 3M15 9h.1',
  close:'M6 6l12 12M18 6 6 18',
  help:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM9 9a3 3 0 1 1 4 2.8c-1 .4-1 1.2-1 2.2M12 17.5h.01',
  undoAll:'M4 10a8 8 0 1 1 0 5M4 4v6h6',
  repeat:'M4 11V9a3 3 0 0 1 3-3h13l-3-3m3 3-3 3M20 13v2a3 3 0 0 1-3 3H4l3 3m-3-3 3-3',
  eye:'M2 12S6 5 12 5s10 7 10 7-4 7-10 7S2 12 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z',
  zoom:'M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5',
  screen:'M3 5h18v14H3Z',
  tune:'M4 6h6m4 0h6M4 12h10m4 0h2M4 18h2m4 0h10M10 4v4m8 2v4M6 16v4',
  pen:'M4 20l1-5L17 3l4 4L9 19ZM14 6l4 4',
  pause:'M7 5h3v14H7zM14 5h3v14h-3z',
  play:'M7 4l13 8-13 8z',
  start:'M5 5v14m14-14L9 12l10 7Z',
  end:'M19 5v14M5 5l10 7-10 7Z',
  text:'M5 8V5h14v3M12 5v14m-4 0h8',
  plus:'M5 12h14M12 5v14',
  minus:'M5 12h14',
  key:'M3 12l9-9 9 9-9 9Z',
  check:'m4 12 5 5L20 6',
  file:'M5 3h9l5 5v13H5ZM14 3v6h5M9 13h6M9 17h5',
  code:'m7 7-5 5 5 5m10-10 5 5-5 5M14 4l-4 16',
  video:'M3 5h13v14H3ZM16 10l5-3v10l-5-3',
  clock:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM12 6v6l4 2',
  link:'M10 14a5 5 0 0 1 0-7l3-3a5 5 0 1 1 7 7l-2 2m-4-3a5 5 0 0 1 0 7l-3 3a5 5 0 1 1-7-7l2-2',
  folderPlus:'M3 19V5h7l2 3h9v11H3ZM10 14h5m-2.5-2.5v5',
  laptop:'M5 5h14v12H5ZM2 19h20',
  trash:'M3 6h18M9 3h6m4 3-1 15H6L5 6m5 4v7m4-7v7',
  palette:'M12 3a9 9 0 1 0 0 18c2 0 2-1 2-2l-1-2c-1-3 2-3 4-3 6 0 5-11-5-11ZM8 9h.1m4-2h.1m4 2h.1M7 14h.1',
};
export const icon = (name, n=18) => `<svg aria-hidden="true" width="${n}" height="${n}" viewBox="0 0 24 24" fill="${['play','pause'].includes(name)?'currentColor':'none'}" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`;

export const logo = `<svg class="logo" aria-hidden="true" width="32" height="32" viewBox="0 0 36 36">
<rect width="36" height="36" rx="10" fill="#5144ec"/>
<path d="M5 26 13 10h5l-8 16Z" fill="#bdbaff"/><path d="M13 26 21 10h5l-8 16Z" fill="#fff"/>
<path d="M21 26l5-10 5 10Z" fill="#bcf7d2"/></svg>`;
