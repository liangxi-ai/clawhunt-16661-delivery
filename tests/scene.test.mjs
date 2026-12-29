import test from 'node:test';
import assert from 'node:assert/strict';
import { LANE_WIDTH, LENGTH, PERIOD, cross, dot, frame, lateral, place, row, sub } from '../public/spline3d.mjs';
import { STRIDE, models } from '../public/meshes3d.mjs';
import { WORLD_STRIDE, bake, visible } from '../public/world3d.mjs';

const near = (a, b, tolerance, message) => assert.ok(Math.abs(a - b) <= tolerance, `${message}: ${a} vs ${b}`);

test('the spline highway is continuous, loops seamlessly and keeps five parallel lanes', () => {
  for (let s = -300; s < LENGTH + 300; s += 7) {
    const f = frame(s), step = Math.hypot(...sub(frame(s + 1).p, f.p));
    near(step, 1, .02, 'arc-length speed');
    near(dot(f.right, f.forward), 0, .02, 'orthogonal frame');
    assert.ok(dot(frame(s + 1).forward, f.forward) > .999, 'no kinks');
    assert.ok(cross(f.right, f.forward)[1] > .9, 'the road never turns over');
    for (const lane of [0, 4]) near(Math.hypot(...sub(place(s, lateral(lane)).p, f.p)), LANE_WIDTH * 2, .001, 'lane offset');
  }
  const start = frame(5).p, next = frame(LENGTH + 5).p;
  near(next[0], start[0], 1e-6, 'loop x'); near(next[1], start[1], 1e-6, 'loop y'); near(next[2], start[2] - PERIOD, 1e-6, 'loop z');
  const bends = Array.from({ length: 500 }, (_, i) => frame(i * LENGTH / 500));
  assert.ok(bends.some(f => f.bend > .002) && bends.some(f => f.bend < -.002), 'sweeps both ways');
  assert.ok(bends.some(f => f.forward[1] > .03) && bends.some(f => f.forward[1] < -.03), 'crests and dips');
});

test('baked road and moving cars agree on the same surface', () => {
  for (let Z = 0; Z < PERIOD; Z += 90) {
    const baked = row(Z), driven = frame(baked.s);
    near(Math.hypot(...sub(baked.p, driven.p)), 0, .05, `Z ${Z}`);
  }
});

function check(name, { vertices, indices }, stride) {
  const count = vertices.length / stride;
  assert.ok(indices.length % 3 === 0 && indices.length > 0, name);
  assert.ok(vertices.every(Number.isFinite), `${name} has finite attributes`);
  assert.ok(indices.every(i => i < count), `${name} indices stay in range`);
  for (let i = 0; i < count; i += 11) near(Math.hypot(...vertices.subarray(i * stride + 3, i * stride + 6)), 1, .001, `${name} normal`);
}

test('cars and track objects are solid, finite 3D meshes', () => {
  const shapes = models();
  assert.deepEqual(Object.keys(shapes).sort(), ['craft', 'crown', 'ring', 'star', 'storm']);
  for (const [name, shape] of Object.entries(shapes)) {
    check(name, shape, STRIDE);
    for (const axis of [0, 1, 2]) {
      const values = shape.vertices.filter((_, i) => i % STRIDE === axis);
      assert.ok(values.reduce((a, b) => Math.max(a, b)) - values.reduce((a, b) => Math.min(a, b)) > .25, `${name} has depth on axis ${axis}`);
    }
  }
  assert.ok(shapes.craft.indices.length / 3 > 20000, 'bodywork is finely subdivided');
});

test('Coast bakes into chunks and stays visible across the 3D loop seam', () => {
  const world = bake();
  check('coast', world, WORLD_STRIDE);
  assert.equal(world.chunks.reduce((n, c) => n + c.count, 0), world.indices.length);
  const { p, forward } = frame(LENGTH - 20);
  const shifts = new Set([...visible(world.chunks, p, forward)].map(o => o.shift));
  assert.deepEqual([...shifts], [0, -PERIOD]);
});
