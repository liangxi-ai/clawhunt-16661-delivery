import { COMPOSITE, DOWNSAMPLE, OCEAN, OCEAN_VERTEX, SCREEN_VERTEX, SKY, UPSAMPLE } from './shaders.mjs';
import { GLOW, GLOW_VERTEX, OBJECT, OBJECT_VERTEX, WORLD, WORLD_VERTEX } from './surfaces.mjs';
import { STRIDE, models } from './meshes3d.mjs';
import { WORLD_STRIDE, bake, visible } from './world3d.mjs';
import { dot, perspective } from './spline3d.mjs';

const NEAR = .3, FAR = 12000;
const BLOOM_LEVELS = 6;
export const GLOW_STRIDE = 9;

function program(gl, vertex, fragment) {
  const id = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(id, shader);
  }
  gl.linkProgram(id);
  if (!gl.getProgramParameter(id, gl.LINK_STATUS) && !gl.isContextLost()) {
    throw Error(gl.getProgramInfoLog(id) + gl.getAttachedShaders(id).map(s => gl.getShaderInfoLog(s)).join('\n'));
  }
  const at = {};
  for (let i = 0; i < gl.getProgramParameter(id, gl.ACTIVE_UNIFORMS); i++) {
    const name = gl.getActiveUniform(id, i).name.replace('[0]', '');
    at[name] = gl.getUniformLocation(id, name);
  }
  return { id, at };
}

function mesh(gl, vertices, indices, stride, sizes, usage = gl.STATIC_DRAW) {
  const array = gl.createVertexArray(), buffer = gl.createBuffer();
  gl.bindVertexArray(array);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, vertices, usage);
  let offset = 0;
  sizes.forEach((size, i) => {
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i, size, gl.FLOAT, false, stride * 4, offset * 4);
    offset += size;
  });
  if (indices) {
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
  }
  gl.bindVertexArray(null);
  return { array, buffer, count: indices ? indices.length : vertices.length / stride };
}

function viewProjection({ eye, right, up, forward, fov, shift }, aspect) {
  const p = perspective(fov, aspect, NEAR, FAR), back = forward.map(n => -n);
  p[8] = -shift[0]; p[9] = -shift[1];
  const v = [];
  for (let i = 0; i < 3; i++) v.push(right[i], up[i], back[i], 0);
  v.push(-dot(right, eye), -dot(up, eye), -dot(back, eye), 1);
  const out = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) out[c * 4 + r] += p[k * 4 + r] * v[c * 4 + k];
  return out;
}

export function stage(canvas) {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, powerPreference: 'high-performance' });
  if (!gl) return null;
  const meshes = models(), coast = bake();
  let kit, targets, width = 0, height = 0;

  function build() {
    // Either extension makes half-float targets renderable; without both the chain stays in 8 bits.
    const hdr = gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float');
    const format = hdr ? gl.RGBA16F : gl.RGBA8;
    kit = {
      format, type: hdr ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE,
      samples: Math.min(4, gl.getInternalformatParameter(gl.RENDERBUFFER, format, gl.SAMPLES)[0] ?? 0),
      sky: program(gl, SCREEN_VERTEX, SKY), ocean: program(gl, OCEAN_VERTEX, OCEAN), world: program(gl, WORLD_VERTEX, WORLD),
      object: program(gl, OBJECT_VERTEX, OBJECT), glow: program(gl, GLOW_VERTEX, GLOW),
      down: program(gl, SCREEN_VERTEX, DOWNSAMPLE), up: program(gl, SCREEN_VERTEX, UPSAMPLE), composite: program(gl, SCREEN_VERTEX, COMPOSITE),
      blank: gl.createVertexArray(),
      coast: mesh(gl, coast.vertices, coast.indices, WORLD_STRIDE, [3, 3, 3]),
      sea: mesh(gl, new Float32Array([-9000, 9000, 9000, 9000, -9000, -9000, 9000, -9000]), new Uint32Array([0, 1, 2, 1, 3, 2]), 2, [2]),
      glows: mesh(gl, new Float32Array(GLOW_STRIDE), null, GLOW_STRIDE, [3, 4, 2], gl.DYNAMIC_DRAW),
      models: Object.fromEntries(Object.entries(meshes).map(([name, { vertices, indices }]) => [name, mesh(gl, vertices, indices, STRIDE, [3, 3, 2])]))
    };
    targets = null;
  }

  function surface(w, h, depth) {
    const texture = gl.createTexture(), buffer = gl.createFramebuffer();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texStorage2D(gl.TEXTURE_2D, 1, kit.format, w, h);
    for (const [key, value] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, key, value);
    gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    const extra = depth ? [storage(gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT, w, h, 0)] : [];
    return { texture, buffer, w, h, extra };
  }

  function storage(format, attachment, w, h, samples) {
    const store = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, store);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, format, w, h);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, attachment, gl.RENDERBUFFER, store);
    return store;
  }

  function resize(w, h) {
    if (targets && w === width && h === height) return;
    if (targets) {
      for (const t of targets.all) {
        if (t.texture) gl.deleteTexture(t.texture);
        gl.deleteFramebuffer(t.buffer);
        t.extra.forEach(store => gl.deleteRenderbuffer(store));
      }
    }
    width = w; height = h;
    const buffer = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
    const scene = { buffer, w, h, extra: [storage(kit.format, gl.COLOR_ATTACHMENT0, w, h, kit.samples),
      storage(gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT, w, h, kit.samples)] };
    const resolved = surface(w, h), mirror = surface(Math.max(1, w >> 1), Math.max(1, h >> 1), true);
    const bloom = Array.from({ length: BLOOM_LEVELS }, (_, i) => surface(Math.max(1, w >> i + 1), Math.max(1, h >> i + 1)));
    targets = { scene, resolved, mirror, bloom, all: [scene, resolved, mirror, ...bloom] };
  }

  function use({ id, at }, uniforms) {
    gl.useProgram(id);
    for (const [name, value] of Object.entries(uniforms)) {
      const where = at[name];
      if (!where) continue;
      if (typeof value === 'number') gl.uniform1f(where, value);
      else if (value.length === 16) gl.uniformMatrix4fv(where, false, value);
      else gl[`uniform${value.length}fv`](where, value);
    }
  }
  function bind(unit, texture, where) {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    if (where) gl.uniform1i(where, unit);
  }
  function target({ buffer, w, h }) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
    gl.viewport(0, 0, w, h);
  }
  function screen() {
    gl.bindVertexArray(kit.blank);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  function draw({ array, count }) {
    gl.bindVertexArray(array);
    gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, 0);
  }

  function objects(scene, shared, flip) {
    use(kit.object, { ...shared, uFlip: flip });
    for (const o of scene.objects) {
      use(kit.object, { uModel: o.model, uUp: o.up, uGround: o.ground, uState: o.state, uBase: o.base ?? [0, 0, 0], uStripe: o.stripe ?? [0, 0, 0] });
      draw(kit.models[o.mesh]);
    }
  }

  function render(scene) {
    if (gl.isContextLost()) return;
    resize(canvas.width, canvas.height);
    const { camera, time, crafts } = scene, view = viewProjection(camera, width / height), tan = Math.tan(camera.fov / 2);
    const shared = { uView: view, uEye: camera.eye, uTime: time };
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.clearColor(0, 0, 0, 0);

    target(targets.mirror);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    objects(scene, shared, 1);

    target(targets.scene);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    objects(scene, shared, 0);

    use(kit.world, { ...shared, uSize: [width, height] });
    gl.uniform4fv(kit.world.at.uCraft, [0, 1].flatMap(i => crafts[i] ? [...crafts[i].contact, crafts[i].lift] : [0, 0, 0, 0]));
    gl.uniform4fv(kit.world.at.uAxis, [0, 1].flatMap(i => crafts[i] ? [crafts[i].forward[0], crafts[i].forward[2], 1, crafts[i].drive] : [0, 0, 0, 0]));
    bind(0, targets.mirror.texture, kit.world.at.uMirror);
    gl.bindVertexArray(kit.coast.array);
    for (const { chunk, shift } of visible(coast.chunks, camera.eye, camera.forward)) {
      gl.uniform1f(kit.world.at.uShift, shift);
      gl.drawElements(gl.TRIANGLES, chunk.count, gl.UNSIGNED_INT, chunk.first * 4);
    }

    use(kit.ocean, shared);
    draw(kit.sea);
    use(kit.sky, { uRight: camera.right, uUp: camera.up, uForward: camera.forward, uLens: [tan * width / height, tan], uShift: camera.shift, uTime: time });
    screen();

    gl.depthMask(false);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    if (scene.glows.length) {
      use(kit.glow, shared);
      gl.bindVertexArray(kit.glows.array);
      gl.bindBuffer(gl.ARRAY_BUFFER, kit.glows.buffer);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(scene.glows), gl.DYNAMIC_DRAW);
      gl.drawArrays(gl.TRIANGLES, 0, scene.glows.length / GLOW_STRIDE);
    }
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);

    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, targets.scene.buffer);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, targets.resolved.buffer);
    gl.blitFramebuffer(0, 0, width, height, 0, 0, width, height, gl.COLOR_BUFFER_BIT, gl.NEAREST);

    let source = targets.resolved;
    targets.bloom.forEach((level, i) => {
      target(level);
      use(kit.down, { uTexel: [1 / source.w, 1 / source.h], uFirst: i ? 0 : 1 });
      bind(0, source.texture, kit.down.at.uImage);
      screen();
      source = level;
    });
    gl.enable(gl.BLEND);
    for (let i = BLOOM_LEVELS - 1; i > 0; i--) {
      const from = targets.bloom[i];
      target(targets.bloom[i - 1]);
      use(kit.up, { uTexel: [1 / from.w, 1 / from.h] });
      bind(0, from.texture, kit.up.at.uImage);
      screen();
    }
    gl.disable(gl.BLEND);

    target({ buffer: null, w: width, h: height });
    use(kit.composite, { uTime: time, uRush: scene.rush });
    bind(0, targets.resolved.texture, kit.composite.at.uImage);
    bind(1, targets.bloom[0].texture, kit.composite.at.uBloom);
    screen();
  }

  build();
  canvas.addEventListener('webglcontextlost', event => event.preventDefault());
  canvas.addEventListener('webglcontextrestored', build);
  return { render, adaptive: true };
}
