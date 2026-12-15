const rgb = color => [1,3,5].map(i => parseInt(color.slice(i,i+2),16));
export function mix(a,b,t) {
  const dest = rgb(b);
  return 'rgb(' + rgb(a).map((n,i) => Math.round(n + (dest[i]-n)*t)).join(',') + ')';
}
export function foreground(color) {
  const [r,g,b] = rgb(color).map(n => (n/255)**2.2);
  return r*.2126 + g*.7152 + b*.0722 > .2 ? '#10212d' : '#ffffff';
}
