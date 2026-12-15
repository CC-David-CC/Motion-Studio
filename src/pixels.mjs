// H.264 output is limited-range BT.709 YUV 4:2:0. Lay out one frame directly
// in the worker input. The source is an opaque, sRGB canvas (RGBA bytes).
export function frameBytes(width, height, count = 1) {
  const bytes = width * height * 3 / 2 * count;
  if (![width, height, count].every(n => Number.isSafeInteger(n) && n > 0) ||
      width%2 || height%2 || bytes > 120*1024*1024)
    throw Error('This size and duration exceed the browser video limit.');
  return bytes;
}

const red = .2126, green = .7152, blue = .0722;
const gain = 219 / 255;
// Use one chroma sample at the center of each 2×2 block (mean of four pixels).
const cb = 112 / (4 * 255 * (1-blue)), cr = 112 / (4 * 255 * (1-red));
export function packFrame(rgba, width, height, output, start) {
  const pixels = width * height;
  let u = start + pixels, v = u + pixels/4;
  for (let y=0; y<height; y+=2) {
    for (let x=0; x<width; x+=2) {
      let deltaRed = 0, deltaBlue = 0;
      for (let dy=0; dy<2; dy++) {
        const row = (y + dy)*width + x;
        for (let i=row; i<row+2; i++) {
          const j=i*4, r=rgba[j], g=rgba[j+1], b=rgba[j+2];
          const luma = r*red + g*green + b*blue;
          output[start+i] = 16.5 + gain*luma;
          deltaRed += r-luma;
          deltaBlue += b-luma;
        }
      }
      output[u++] = 128.5 + cb*deltaBlue;
      output[v++] = 128.5 + cr*deltaRed;
    }
  }
}
