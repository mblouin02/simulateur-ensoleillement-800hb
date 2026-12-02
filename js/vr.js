// VR exports: 360° equirectangular image (JPEG + GPano XMP) and 360° video of the day at 1 h/s
// (H.264 MP4 via WebCodecs + Google spherical v1 metadata), from any viewpoint. Both open as 360°
// media in headset galleries (e.g. Meta Quest: copy the file to the headset, open it in Files/Gallery).
import * as THREE from 'three';

const FRAG = `
precision highp float;
uniform samplerCube cube; uniform float yaw; uniform float exposure; varying vec2 vUv;
vec3 RRTAndODTFit(vec3 v){ vec3 a = v * (v + 0.0245786) - 0.000090537; vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081; return a / b; }
vec3 aces(vec3 color){
  const mat3 ACESInputMat = mat3(vec3(0.59719, 0.07600, 0.02840), vec3(0.35458, 0.90834, 0.13383), vec3(0.04823, 0.01566, 0.83777));
  const mat3 ACESOutputMat = mat3(vec3(1.60475, -0.10208, -0.00327), vec3(-0.53108, 1.10813, -0.07276), vec3(-0.07367, -0.00605, 1.07602));
  color *= exposure / 0.6; color = ACESInputMat * color; color = RRTAndODTFit(color); color = ACESOutputMat * color; return clamp(color, 0.0, 1.0);
}
vec3 toSRGB(vec3 c){ return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
void main(){
  float lon = (vUv.x - 0.5) * 6.28318530718;            // image centre = current viewing direction
  float lat = (0.5 - vUv.y) * 3.14159265359;            // row 0 of the read-back = top of the image
  vec3 d = vec3(sin(lon) * cos(lat), sin(lat), -cos(lon) * cos(lat));
  float c = cos(yaw), s = sin(yaw);
  d = vec3(c * d.x + s * d.z, d.y, -s * d.x + c * d.z);
  gl_FragColor = vec4(toSRGB(aces(textureCube(cube, d).rgb)), 1.0);
}`;
const VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

/** Renders equirectangular 360° frames of the scene from a point. */
class Pano {
  constructor(renderer, scene, W, H, face) {
    Object.assign(this, { renderer, scene, W, H });
    this.cubeRT = new THREE.WebGLCubeRenderTarget(face, { type: THREE.HalfFloatType, generateMipmaps: false });
    this.cubeCam = new THREE.CubeCamera(1, 12000, this.cubeRT);   // near 1 m: keeps depth precision for the layered ground
    this.rt = new THREE.WebGLRenderTarget(W, H, { depthBuffer: false });
    this.mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, depthTest: false, depthWrite: false,
      uniforms: { cube: { value: this.cubeRT.texture }, yaw: { value: 0 }, exposure: { value: 1 } } });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat);
    this.qScene = new THREE.Scene(); this.qScene.add(this.quad);
    this.qCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.pixels = new Uint8Array(W * H * 4);
  }
  /** returns RGBA pixels, top row first */
  render(pos, yaw) {
    const r = this.renderer, prevRT = r.getRenderTarget();
    this.cubeCam.position.copy(pos); this.cubeCam.updateMatrixWorld();
    r.shadowMap.needsUpdate = true;
    this.cubeCam.update(r, this.scene);
    this.mat.uniforms.yaw.value = yaw; this.mat.uniforms.exposure.value = r.toneMappingExposure;
    r.setRenderTarget(this.rt); r.render(this.qScene, this.qCam);
    r.readRenderTargetPixels(this.rt, 0, 0, this.W, this.H, this.pixels);
    r.setRenderTarget(prevRT);
    return this.pixels;
  }
  dispose() { this.cubeRT.dispose(); this.rt.dispose(); this.mat.dispose(); this.quad.geometry.dispose(); }
}

// ---------------------------------------------------------------- metadata
function gpanoXMP(W, H) {
  return `<?xpacket begin="﻿" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">`
    + `<rdf:Description rdf:about="" xmlns:GPano="http://ns.google.com/photos/1.0/panorama/" GPano:ProjectionType="equirectangular" GPano:UsePanoramaViewer="True"`
    + ` GPano:CroppedAreaImageWidthPixels="${W}" GPano:CroppedAreaImageHeightPixels="${H}" GPano:FullPanoWidthPixels="${W}" GPano:FullPanoHeightPixels="${H}"`
    + ` GPano:CroppedAreaLeftPixels="0" GPano:CroppedAreaTopPixels="0" GPano:PoseHeadingDegrees="0"/></rdf:RDF></x:xmpmeta><?xpacket end="w"?>`;
}
/** insert an XMP APP1 segment after the JFIF APP0 (or after SOI) */
function jpegWithXMP(buf, xmp) {
  const b = new Uint8Array(buf), enc = new TextEncoder();
  const head = enc.encode('http://ns.adobe.com/xap/1.0/\0'), body = enc.encode(xmp);
  const len = 2 + head.length + body.length;
  const seg = new Uint8Array(2 + len); seg[0] = 0xff; seg[1] = 0xe1; seg[2] = len >> 8; seg[3] = len & 255;
  seg.set(head, 4); seg.set(body, 4 + head.length);
  let at = 2;
  if (b[2] === 0xff && b[3] === 0xe0) at = 4 + ((b[4] << 8) | b[5]);
  const out = new Uint8Array(b.length + seg.length);
  out.set(b.subarray(0, at)); out.set(seg, at); out.set(b.subarray(at), at + seg.length);
  return out;
}
/** add the Google spherical v1 'uuid' box to the video track of an MP4 whose moov follows mdat */
function mp4WithSpherical(buf) {
  const b = new Uint8Array(buf), dv = new DataView(buf);
  const xml = new TextEncoder().encode('<?xml version="1.0"?><rdf:SphericalVideo xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns:GSpherical="http://ns.google.com/videos/1.0/spherical/">'
    + '<GSpherical:Spherical>true</GSpherical:Spherical><GSpherical:Stitched>true</GSpherical:Stitched><GSpherical:StitchingSoftware>Simulateur d\'ensoleillement</GSpherical:StitchingSoftware>'
    + '<GSpherical:ProjectionType>equirectangular</GSpherical:ProjectionType></rdf:SphericalVideo>');
  const uuid = [0xff, 0xcc, 0x82, 0x63, 0xf8, 0x55, 0x4a, 0x93, 0x88, 0x14, 0x58, 0x7a, 0x02, 0x52, 0x1f, 0xdd];
  const box = new Uint8Array(8 + 16 + xml.length); const bv = new DataView(box.buffer);
  bv.setUint32(0, box.length); box.set([0x75, 0x75, 0x69, 0x64], 4); box.set(uuid, 8); box.set(xml, 24);
  const type = (o) => String.fromCharCode(b[o + 4], b[o + 5], b[o + 6], b[o + 7]);
  let o = 0, moov = -1;
  while (o + 8 <= b.length) { const s = dv.getUint32(o); if (type(o) === 'moov') { moov = o; break; } if (s < 8) break; o += s; }
  if (moov < 0) return b;
  let t = moov + 8, trak = -1; const moovEnd = moov + dv.getUint32(moov);
  while (t + 8 <= moovEnd) { if (type(t) === 'trak') { trak = t; break; } t += dv.getUint32(t); }
  if (trak < 0) return b;
  const trakEnd = trak + dv.getUint32(trak);
  const out = new Uint8Array(b.length + box.length); const ov = new DataView(out.buffer);
  out.set(b.subarray(0, trakEnd)); out.set(box, trakEnd); out.set(b.subarray(trakEnd), trakEnd + box.length);
  ov.setUint32(trak, dv.getUint32(trak) + box.length); ov.setUint32(moov, dv.getUint32(moov) + box.length);
  return out;
}

function download(bytes, name, type) {
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 4000);
}

// ---------------------------------------------------------------- public API
/**
 * ctx: { renderer, scene, world, pos: THREE.Vector3, yaw, name, mobile }
 */
export async function exportVRImage(ctx) {
  // 12K on desktop (~34 px per degree, above what headsets display), 8K on phones
  const caps = ctx.renderer.capabilities;
  const W = Math.min(ctx.mobile ? 8192 : 12288, caps.maxTextureSize), H = W / 2;
  const pano = new Pano(ctx.renderer, ctx.scene, W, H, Math.min(W / 4, caps.maxCubemapSize));
  ctx.world.follow({ position: ctx.pos });
  ctx.world.fitShadow(ctx.pos, 260);
  const px = pano.render(ctx.pos, ctx.yaw);
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  cv.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(px.buffer, 0, W * H * 4), W, H), 0, 0);
  pano.dispose();
  const blob = await new Promise((r) => cv.toBlob(r, 'image/jpeg', 0.92));
  cv.width = cv.height = 1;
  download(jpegWithXMP(await blob.arrayBuffer(), gpanoXMP(W, H)), `${ctx.name}_360.jpg`, 'image/jpeg');
  return { W, H };
}

export function vrVideoSupported() { return typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined'; }

/**
 * Whole day (00:00 -> 24:00) at 1 h per second, 30 fps -> 24 s that loops.
 * ctx adds: setMinutes(min) to set the scene time; onProgress(0..1); cancelled() -> bool
 */
// candidate encodings, best first: 8K HEVC (Quest 3 plays 8K30 HEVC), then smaller HEVC, then H.264 (max 4K)
const VIDEO_CFGS = {
  desktop: [[8192, 4096, 'hevc', 'hvc1.1.6.L180.B0'], [7680, 3840, 'hevc', 'hvc1.1.6.L180.B0'], [5760, 2880, 'hevc', 'hvc1.1.6.L153.B0'],
    [4096, 2048, 'avc', 'avc1.640034'], [3840, 1920, 'avc', 'avc1.640033'], [2880, 1440, 'avc', 'avc1.4d0033']],
  mobile: [[5760, 2880, 'hevc', 'hvc1.1.6.L153.B0'], [3840, 1920, 'hevc', 'hvc1.1.6.L153.B0'], [3840, 1920, 'avc', 'avc1.640033'], [2560, 1280, 'avc', 'avc1.640033']],
};
const bitrate = (W, H, kind) => Math.round(W * H * 30 * (kind === 'hevc' ? 0.07 : 0.12));   // 8K HEVC ≈ 70 Mb/s

export async function exportVRVideo(ctx) {
  const { Muxer, ArrayBufferTarget } = await import('https://cdn.jsdelivr.net/npm/mp4-muxer@5.1.3/+esm');
  const caps = ctx.renderer.capabilities, cands = [];
  for (const [W, H, kind, codec] of VIDEO_CFGS[ctx.mobile ? 'mobile' : 'desktop']) {
    if (W > caps.maxTextureSize) continue;
    const cfg = { codec, width: W, height: H, bitrate: bitrate(W, H, kind), framerate: 30 };
    const r = await VideoEncoder.isConfigSupported(cfg).catch(() => ({ supported: false }));
    if (r.supported) cands.push({ W, H, kind, codec });
  }
  if (!cands.length) throw new Error('codec');
  // an encoder can accept a configuration and still fail on the first frames: then try the next one
  let lastErr;
  for (const c of cands) {
    try { return await encodeDay(ctx, c, Muxer, ArrayBufferTarget); } catch (e) {
      if (e && e.message === 'cancelled') throw e;
      lastErr = e; console.warn('VR video: encoding failed at', c.W, c.kind, e);
    }
  }
  throw lastErr;
}

async function encodeDay(ctx, { W, H, kind, codec }, Muxer, ArrayBufferTarget) {
  const muxer = new Muxer({ target: new ArrayBufferTarget(), video: { codec: kind, width: W, height: H, frameRate: 30 }, fastStart: false });
  let encErr = null;
  const enc = new VideoEncoder({ output: (chunk, meta) => muxer.addVideoChunk(chunk, meta), error: (e) => { encErr = e; } });
  enc.configure({ codec, width: W, height: H, bitrate: bitrate(W, H, kind), framerate: 30, latencyMode: 'quality',
    ...(kind === 'hevc' ? { hevc: { format: 'hevc' } } : { avc: { format: 'avc' } }) });
  const pano = new Pano(ctx.renderer, ctx.scene, W, H, Math.min(W / 4, ctx.mobile ? 1536 : 2048, ctx.renderer.capabilities.maxCubemapSize));
  ctx.world.follow({ position: ctx.pos });
  const N = 720;                                          // 24 h × 30 frames, 2 min per frame
  try {
    for (let i = 0; i < N; i++) {
      if (ctx.cancelled()) throw new Error('cancelled');
      if (encErr) throw encErr;
      ctx.setMinutes(i * 2);
      ctx.world.follow({ position: ctx.pos });
      ctx.world.fitShadow(ctx.pos, 260);
      const px = pano.render(ctx.pos, ctx.yaw);
      const frame = new VideoFrame(px, { format: 'RGBA', codedWidth: W, codedHeight: H, timestamp: Math.round(i * 1e6 / 30), duration: Math.round(1e6 / 30) });
      enc.encode(frame, { keyFrame: i % 60 === 0 }); frame.close();
      while (enc.encodeQueueSize > 2) { if (encErr) throw encErr; await new Promise((r) => setTimeout(r, 5)); }
      if (i % 4 === 0) { ctx.onProgress(i / N); await new Promise((r) => setTimeout(r, 0)); }
    }
    await enc.flush();
    if (encErr) throw encErr;
    muxer.finalize();
  } finally { pano.dispose(); if (enc.state !== 'closed') enc.close(); }
  ctx.onProgress(1);
  download(mp4WithSpherical(muxer.target.buffer), `${ctx.name}_360.mp4`, 'video/mp4');
  return { W, H, kind };
}
