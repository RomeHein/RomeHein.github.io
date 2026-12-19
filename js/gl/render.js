/* =====================================================================
   WEBGL · GPU — draws the planes, one quad each, in two passes: opaque
   pixels first, with a depth buffer (exact occlusion whatever the
   orientation), then every partly transparent pixel (anti-aliased edges,
   glows, face shades) back to front, blended. Coplanar planes keep their
   CSS paint order through a tiny depth offset. What the CSS computed per
   element as the cube turns (box-side lighting, dimming, face shading,
   culling) is computed here, per vertex.
   ===================================================================== */
const GLR = { gl: null };
const GLR_F = 37; // floats per vertex
const GLR_VS = `#version 300 es
layout(location=0) in vec3 a_pos;
layout(location=1) in vec2 a_uv;
layout(location=2) in vec2 a_local;
layout(location=3) in float a_page;
layout(location=4) in vec4 a_color;
layout(location=5) in vec4 a_after;
layout(location=6) in vec4 a_light;
layout(location=7) in vec4 a_misc;
layout(location=8) in vec4 a_misc2;
layout(location=9) in vec3 a_normal;
layout(location=10) in vec2 a_grad;
layout(location=11) in vec4 a_clamp;
uniform mat4 u_rot;
uniform vec2 u_cam;
uniform vec4 u_view;
uniform float u_zr, u_bias;
uniform vec2 u_light[5];
uniform float u_lum[6], u_shade[12], u_cull[6];
out vec2 v_uv, v_local;
flat out float v_page, v_alpha, v_lum, v_op;
flat out vec4 v_color, v_after, v_clamp;
flat out vec2 v_box, v_grad;
void main() {
  vec4 p = u_rot * vec4(a_pos, 1.0);
  int cf = int(a_misc2.x), bind = int(a_misc.y), lg = int(a_light.z), df = int(a_misc.x);
  float op = a_misc.z * (bind >= 0 ? u_shade[bind] : 1.0);
  bool hide = op <= 0.0 || (cf >= 0 && u_cull[cf] > 0.5) || (a_misc2.y > 0.5 && (mat3(u_rot) * a_normal).z <= 0.0);
  vec2 s = (u_cam + p.xy - u_view.xy) / u_view.zw;
  gl_Position = hide ? vec4(2.0, 2.0, 2.0, 1.0) : vec4(s.x * 2.0 - 1.0, 1.0 - s.y * 2.0, -p.z / u_zr - a_misc.w * u_bias, 1.0);
  v_uv = a_uv; v_local = a_local; v_page = a_page; v_color = a_color; v_after = a_after; v_clamp = a_clamp;
  v_alpha = lg >= 0 ? clamp(-1.3 * (u_light[lg].x * a_light.x + u_light[lg].y * a_light.y), 0.0, 1.0) : a_light.w;
  v_lum = df >= 0 ? u_lum[df] : 1.0;
  v_op = op;
  v_box = a_misc2.zw;
  v_grad = a_grad;
}`;
const GLR_FS = `#version 300 es
precision highp float;
uniform sampler2D u_t0, u_t1, u_t2, u_t3, u_lut;
uniform float u_rows;
uniform int u_pass;
in vec2 v_uv, v_local;
flat in float v_page, v_alpha, v_lum, v_op;
flat in vec4 v_color, v_after, v_clamp;
flat in vec2 v_box, v_grad;
out vec4 o;
vec4 tex(vec2 uv) {
  uv = clamp(uv, v_clamp.xy, v_clamp.zw);
  if (v_page < 0.5) return texture(u_t0, uv);
  if (v_page < 1.5) return texture(u_t1, uv);
  if (v_page < 2.5) return texture(u_t2, uv);
  return texture(u_t3, uv);
}
void main() {
  vec4 c = v_page >= 0.0 ? tex(v_uv) : v_color;
  if (v_grad.x >= 0.0) {
    // a CSS linear-gradient that turns with the camera, in the ellipse of border-radius: 50%
    vec2 h = v_box * 0.5, q = (v_local - h) / h;
    float r = length(q), cov = clamp((1.0 - r) / max(fwidth(r), 1e-4) + 0.5, 0.0, 1.0);
    float s = sin(v_grad.y), co = cos(v_grad.y);
    float t = 0.5 + dot(v_local - h, vec2(s, -co)) / (abs(v_box.x * s) + abs(v_box.y * co));
    vec4 g = texture(u_lut, vec2(clamp(t, 0.0, 1.0) * (255.0 / 256.0) + 0.5 / 256.0, (v_grad.x + 0.5) / u_rows));
    c += g * cov * (1.0 - c.a);
  }
  if (v_alpha > 0.0) {
    // a box side's lit layer: its ::after, over its border box
    vec2 inb = step(vec2(0.0), v_local) * step(v_local, v_box);
    float a = v_alpha * inb.x * inb.y;
    c = v_after * a + c * (1.0 - v_after.a * a);
  }
  c.rgb *= v_lum;
  c *= v_op;
  if (u_pass == 0) { if (c.a < 0.998) discard; }
  else if (c.a >= 0.998 || c.a < 0.002) discard;
  o = c;
}`;

/* ---------------- context ---------------- */
function glrInit(canvas) {
  const gl = canvas.getContext("webgl2", {
    alpha: true,
    premultipliedAlpha: true,
    antialias: false,
    depth: false,
    stencil: false,
    powerPreference: "high-performance",
  });
  if (!gl) throw new Error("no WebGL2");
  GLR.gl = gl;
  const sh = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  };
  const prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, GLR_VS));
  gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, GLR_FS));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
  GLR.prog = prog;
  GLR.u = {};
  for (const name of [
    "u_rot",
    "u_cam",
    "u_view",
    "u_zr",
    "u_bias",
    "u_light",
    "u_lum",
    "u_shade",
    "u_cull",
    "u_rows",
    "u_pass",
    "u_lut",
    "u_t0",
    "u_t1",
    "u_t2",
    "u_t3",
  ])
    GLR.u[name] = gl.getUniformLocation(prog, name);
  GLR.samples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES));
  GLR.blank = glrTexture(1, 1);
  GLR.ixT = new Uint32Array(0);
}
function glrTexture(w, h) {
  const gl = GLR.gl,
    t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return t;
}
/* an atlas page, from its canvas */
function glrPage(cv) {
  const gl = GLR.gl,
    t = glrTexture(1, 1);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, cv);
  return t;
}
/* part of a scratch canvas into a page */
function glrSub(t, x, y, cv, sx, sy, w, h) {
  const gl = GLR.gl;
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, sx);
  gl.pixelStorei(gl.UNPACK_SKIP_ROWS, sy);
  gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, w, h, gl.RGBA, gl.UNSIGNED_BYTE, cv);
  gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0);
  gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
}
/* the drawing buffers: multisampled colour + 24-bit depth, resolved into the canvas */
function glrResize(w, h) {
  const gl = GLR.gl;
  if (GLR.w === w && GLR.h === h) return;
  GLR.w = gl.canvas.width = w;
  GLR.h = gl.canvas.height = h;
  if (GLR.fb) {
    gl.deleteFramebuffer(GLR.fb);
    gl.deleteRenderbuffer(GLR.rbC);
    gl.deleteRenderbuffer(GLR.rbD);
  }
  GLR.fb = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, GLR.fb);
  const rb = fmt => {
    const r = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, r);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, GLR.samples, fmt, w, h);
    return r;
  };
  GLR.rbC = rb(gl.RGBA8);
  GLR.rbD = rb(gl.DEPTH_COMPONENT24);
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, GLR.rbC);
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, GLR.rbD);
  if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error("framebuffer incomplete");
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
}

/* ---------------- a scene's buffers ---------------- */
/* every plane → 4 vertices in one buffer (slots reused as planes come and go, see glrPatch); the indices; the
   colour ramps */
function glrBuild(S) {
  const gl = GLR.gl,
    P = S.planes,
    G =
      S.gpu ||
      (S.gpu = {
        vao: gl.createVertexArray(),
        vb: gl.createBuffer(),
        ibO: gl.createBuffer(),
        ibT: gl.createBuffer(),
        lut: gl.createTexture(),
      });
  G.cap = Math.ceil(P.length * 1.25) + 64;
  G.count = P.length;
  G.free = [];
  G.data = new Float32Array(G.cap * 4 * GLR_F);
  P.forEach((p, i) => {
    p.vi = i;
    glrWrite(S, p);
  });
  gl.bindVertexArray(G.vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, G.vb);
  gl.bufferData(gl.ARRAY_BUFFER, G.data, gl.DYNAMIC_DRAW);
  [3, 2, 2, 1, 4, 4, 4, 4, 4, 3, 2, 4].reduce((off, size, loc) => {
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, size, gl.FLOAT, false, GLR_F * 4, off * 4);
    return off + size;
  }, 0);
  gl.bindVertexArray(null);
  G.grads = -1;
  let r = 1;
  for (const p of P) for (const c of p.c) r = Math.max(r, Math.hypot(c[0], c[1], c[2]));
  S.radius = r;
  G.zr = r * 1.5 + 50;
  glrIndices(S);
}
/* planes came and went: new ones take free slots (the buffer grows if it must), the rest is left as it is */
function glrPatch(S, added, removed) {
  const gl = GLR.gl,
    G = S.gpu;
  for (const p of removed) if (p.vi != null && p.vi >= 0) (G.free.push(p.vi), (p.vi = -1));
  let grown = false;
  for (const p of added) {
    p.vi = G.free.length ? G.free.pop() : G.count++;
    if (G.count > G.cap) grown = true;
  }
  if (grown) {
    G.cap = Math.ceil(G.count * 1.5) + 64;
    const d = new Float32Array(G.cap * 4 * GLR_F);
    d.set(G.data);
    G.data = d;
  }
  for (const p of added) {
    glrWrite(S, p);
    for (const c of p.c) S.radius = Math.max(S.radius, Math.hypot(c[0], c[1], c[2]));
  }
  if (grown) {
    gl.bindBuffer(gl.ARRAY_BUFFER, G.vb);
    gl.bufferData(gl.ARRAY_BUFFER, G.data, gl.DYNAMIC_DRAW);
  } else glrUpload(S, added);
  G.zr = Math.max(G.zr, S.radius * 1.5 + 50);
  glrIndices(S);
}
/* the opaque pass draws every plane; the transparent one, the units that may have transparent pixels */
function glrIndices(S) {
  const gl = GLR.gl,
    G = S.gpu,
    ix = new Uint32Array(S.planes.length * 6);
  S.planes.forEach((p, i) =>
    ix.set([4 * p.vi, 4 * p.vi + 1, 4 * p.vi + 2, 4 * p.vi, 4 * p.vi + 2, 4 * p.vi + 3], 6 * i),
  );
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, G.ibO);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, ix, gl.STATIC_DRAW);
  G.nO = ix.length;
  G.trans = S.units.filter(u => u.planes.some(glrMaybeClear));
  if (GLR.ixT.length < ix.length) GLR.ixT = new Uint32Array(ix.length * 1.5);
  // colour ramps
  if (G.grads !== S.grads.length) {
    G.grads = S.grads.length;
    const rows = Math.max(1, S.grads.length),
      lut = new Uint8Array(256 * 4 * rows);
    S.grads.forEach((g, i) => lut.set(g, i * 1024));
    gl.bindTexture(gl.TEXTURE_2D, G.lut);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 256, rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, lut);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    G.rows = rows;
  }
}
const glrMaybeClear = p => !(p.solid && p.solid[3] >= 1 && p.bind < 0 && p.node.op >= 1 && p.grad < 0);
/* one plane's 4 vertices */
function glrWrite(S, p) {
  const d = S.gpu.data,
    n = p.node,
    o = p.vi * 4 * GLR_F,
    [x0, y0, x1, y1] = p.ext;
  const pg = p.solid ? null : S.atlas.pages[p.slot.page];
  const s = S.k * p.f,
    W = GLA.W,
    H = pg ? pg.h : 1,
    sx = pg ? p.slot.x + GLA.PAD : 0,
    sy = pg ? p.slot.y + GLA.PAD : 0;
  const color = p.solid || [0, 0, 0, 0],
    after = p.after || [0, 0, 0, 0],
    clampR = pg ? [(sx + 0.5) / W, (sy + 0.5) / H, (sx + p.tw - 0.5) / W, (sy + p.th - 0.5) / H] : [0, 0, 1, 1];
  const loc = [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ];
  for (let v = 0; v < 4; v++) {
    const b = o + v * GLR_F,
      [lx, ly] = loc[v];
    d.set(p.c[v], b);
    d[b + 3] = pg ? (sx + (lx - x0) * s) / W : 0;
    d[b + 4] = pg ? (sy + (ly - y0) * s) / H : 0;
    d[b + 5] = lx;
    d[b + 6] = ly;
    d[b + 7] = pg ? p.slot.page : -1;
    d.set(color, b + 8);
    d.set(after, b + 12);
    d[b + 16] = p.after ? Math.sin(p.d) : 0;
    d[b + 17] = p.after ? Math.cos(p.d) : 0;
    d[b + 18] = p.after ? p.lgroup : -1;
    d[b + 19] = p.after && p.lgroup < 0 ? p.lstatic : 0;
    d[b + 20] = p.dimFace;
    d[b + 21] = p.bind;
    d[b + 22] = !n.vis ? 0 : p.bind >= 0 ? 1 : n.op; // a face shade's opacity comes from the orientation
    d[b + 23] = p.rank;
    d[b + 24] = p.cull;
    d[b + 25] = n.back ? 1 : 0;
    d[b + 26] = n.size[0];
    d[b + 27] = n.size[1];
    d.set(p.n, b + 28);
    d[b + 31] = p.grad;
    d[b + 32] = p.angle || 0;
    d.set(clampR, b + 33);
  }
}
/* some planes' vertices, rewritten and uploaded (in runs of neighbouring slots) */
function glrUpdate(S, planes) {
  if (!planes.length) return;
  for (const p of planes) if (p.vi >= 0) glrWrite(S, p);
  glrUpload(S, planes);
}
function glrUpload(S, planes) {
  const gl = GLR.gl,
    G = S.gpu,
    vis = planes
      .map(p => p.vi)
      .filter(v => v >= 0)
      .sort((a, b) => a - b);
  if (!vis.length) return;
  gl.bindBuffer(gl.ARRAY_BUFFER, G.vb);
  const F = 4 * GLR_F;
  let a = vis[0],
    b = vis[0];
  const flush = () => gl.bufferSubData(gl.ARRAY_BUFFER, a * F * 4, G.data, a * F, (b - a + 1) * F);
  for (let i = 1; i < vis.length; i++) {
    if (vis[i] <= b + 8)
      b = Math.max(b, vis[i]); // small gaps are uploaded along
    else {
      flush();
      a = b = vis[i];
    }
  }
  flush();
}
/* a scene's GPU objects, once it is replaced */
function glrFree(S) {
  const gl = GLR.gl,
    G = S && S.gpu;
  if (!G) return;
  gl.deleteVertexArray(G.vao);
  [G.vb, G.ibO, G.ibT].forEach(b => gl.deleteBuffer(b));
  gl.deleteTexture(G.lut);
  S.atlas.pages.forEach(pg => pg.tex && gl.deleteTexture(pg.tex));
  S.gpu = null;
}

/* ---------------- drawing ---------------- */
/* u: { rot: Float32Array(16), light: (10), lum: (6), shade: (12), cull: (6), cam: [x, y] } */
function glrDraw(S, u) {
  const gl = GLR.gl,
    U = GLR.u,
    G = S.gpu;
  // transparent pass order: back to front (by farthest corner), overlapping coplanar planes together, in order
  const r = u.rot,
    r2 = r[2],
    r6 = r[6],
    r10 = r[10];
  for (const un of G.trans) {
    let m = Infinity;
    for (const p of un.planes) for (const c of p.c) m = Math.min(m, r2 * c[0] + r6 * c[1] + r10 * c[2]);
    un.z = m;
  }
  G.trans.sort((a, b) => a.z - b.z);
  let k = 0;
  const ix = GLR.ixT;
  for (const un of G.trans)
    for (const p of un.planes) {
      if (!glrMaybeClear(p)) continue;
      const i = 4 * p.vi;
      ix[k++] = i;
      ix[k++] = i + 1;
      ix[k++] = i + 2;
      ix[k++] = i;
      ix[k++] = i + 2;
      ix[k++] = i + 3;
    }
  gl.bindFramebuffer(gl.FRAMEBUFFER, GLR.fb);
  gl.viewport(0, 0, GLR.w, GLR.h);
  gl.clearColor(0, 0, 0, 0);
  gl.clearDepth(1);
  gl.depthMask(true);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  gl.useProgram(GLR.prog);
  gl.uniformMatrix4fv(U.u_rot, false, r);
  gl.uniform2f(U.u_cam, S.cam[0] + u.cam[0], S.cam[1] + u.cam[1]);
  gl.uniform4fv(U.u_view, GLR.view);
  gl.uniform1f(U.u_zr, G.zr);
  gl.uniform1f(U.u_bias, 0.02 / G.zr);
  gl.uniform2fv(U.u_light, u.light);
  gl.uniform1fv(U.u_lum, u.lum);
  gl.uniform1fv(U.u_shade, u.shade);
  gl.uniform1fv(U.u_cull, u.cull);
  gl.uniform1f(U.u_rows, G.rows);
  for (let i = 0; i < 4; i++) {
    gl.activeTexture(gl.TEXTURE0 + i);
    gl.bindTexture(gl.TEXTURE_2D, (S.atlas.pages[i] && S.atlas.pages[i].tex) || GLR.blank);
    gl.uniform1i(U["u_t" + i], i);
  }
  gl.activeTexture(gl.TEXTURE4);
  gl.bindTexture(gl.TEXTURE_2D, G.lut);
  gl.uniform1i(U.u_lut, 4);
  gl.bindVertexArray(G.vao);
  // 1) opaque pixels, depth tested and written
  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LESS);
  gl.disable(gl.BLEND);
  gl.uniform1i(U.u_pass, 0);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, G.ibO);
  gl.drawElements(gl.TRIANGLES, G.nO, gl.UNSIGNED_INT, 0);
  // 2) the rest, back to front, blended (premultiplied), depth tested only
  gl.depthFunc(gl.LEQUAL);
  gl.depthMask(false);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.uniform1i(U.u_pass, 1);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, G.ibT);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, ix.subarray(0, k), gl.STREAM_DRAW);
  gl.drawElements(gl.TRIANGLES, k, gl.UNSIGNED_INT, 0);
  gl.bindVertexArray(null);
  // resolve the samples into the canvas
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, GLR.fb);
  gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
  gl.blitFramebuffer(0, 0, GLR.w, GLR.h, 0, 0, GLR.w, GLR.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
}
