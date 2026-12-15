import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dimensions, fps, sizes } from '../src/project.mjs';
import { frameBytes, packFrame } from '../src/pixels.mjs';

test('every supported movie fits the single WebOS worker input', () => {
  const costs=sizes.map(size => frameBytes(...dimensions(size),10*fps));
  assert.equal(Math.max(...costs),109125000);
  assert(Math.max(...costs)<128*1024*1024);
  for (const args of [[41,24],[2,17],[1,1],[0,0],[2,2,-1],[2,2,4.1],[1280,720,300]])
    assert.throws(()=>frameBytes(...args),/video limit/);
});

test('BT.709 limited range reference colors and chroma plane order', () => {
  const output=new Uint8Array(18).fill(13);
  function encode(pixels) {
    packFrame(new Uint8ClampedArray(pixels.flatMap(rgb=>[...rgb,255])),2,2,output,6);
    assert(output.slice(0,6).every(n=>n===13));
    assert(output.slice(12).every(n=>n===13));
    return [...output.slice(6,12)];
  }
  const red=[255,0,0],green=[0,255,0],blue=[0,0,255],white=[255,255,255];
  for (const [rgb,y,cb,cr] of [
    [[0,0,0],16,128,128],[white,235,128,128],[red,63,102,240],
    [green,173,42,26],[blue,32,240,118],
  ]) assert.deepEqual(encode(Array(4).fill(rgb)),[y,y,y,y,cb,cr]);
  assert.deepEqual(encode([red,green,blue,white]),[63,173,32,235,128,128]);
});

test('chroma follows the correct 2×2 block across rows and columns', () => {
  const output=new Uint8Array(frameBytes(4,4));
  const r=[255,0,0,255], b=[0,0,255,255], k=[0,0,0,255], w=[255,255,255,255];
  const top=[r,r,b,b],bottom=[k,k,w,w];
  packFrame(new Uint8ClampedArray([...top,...top,...bottom,...bottom].flat()),4,4,output,0);
  assert.deepEqual([...output],[63,63,32,32,63,63,32,32,16,16,235,235,16,16,235,235,102,240,128,128,240,118,128,128]);
});
