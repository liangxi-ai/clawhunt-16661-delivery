import { HEAD, ATMOSPHERE } from './shaders.mjs';
import { LANE_WIDTH, LENGTH } from './spline3d.mjs';

const float = n => n.toFixed(5);

export const WORLD_VERTEX = HEAD + `
layout(location = 0) in vec3 aPosition;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec3 aSurface;
uniform mat4 uView;
uniform float uShift;
out vec3 vWorld, vNormal;
out vec2 vRoad;
flat out int vKind;
void main() {
  vWorld = aPosition + vec3(0, 0, uShift);
  vNormal = aNormal;
  vRoad = aSurface.xy;
  vKind = int(aSurface.z + 0.5);
  gl_Position = uView * vec4(vWorld, 1.0);
}`;

export const KIND = { land: 0, road: 1, rail: 2, concrete: 3, lamp: 4, leaf: 5, bark: 6 };

export const WORLD = HEAD + ATMOSPHERE + `
uniform vec3 uEye;
uniform float uTime;
uniform vec2 uSize;
uniform sampler2D uMirror;
uniform vec4 uCraft[2];   // contact point, hover height
uniform vec4 uAxis[2];    // ground forward xz, presence, overdrive
in vec3 vWorld, vNormal;
in vec2 vRoad;
flat in int vKind;
out vec4 color;

vec3 ambient(vec3 n) {
  return mix(vec3(0.085, 0.072, 0.064), vec3(0.34, 0.33, 0.36), n.y * 0.5 + 0.5) + vec3(0.42, 0.23, 0.12) * max(0.0, n.x * 0.42 - n.z * 0.6 + 0.18);
}
float line(float d, float half_, float w) { return 1.0 - smoothstep(half_ - w, half_ + w, abs(d)); }

vec3 road(vec3 v, vec3 up) {
  float d = vRoad.x, s = vRoad.y;
  float wd = max(fwidth(d), 0.002), ws = max(fwidth(s), 0.002);
  float dist = length(uEye - vWorld);
  float detail = exp(-dist * 0.035);
  float grit = noise(vec2(d, s) * 34.0) * 0.6 + noise(vec2(d, s) * 13.0) * 0.4;
  float worn = fbm(vec2(d * 0.9, s * 0.05));
  float wheel = exp(-pow((abs(fract(d / ${float(LANE_WIDTH)} + 0.5) - 0.5) * ${float(LANE_WIDTH)} - 0.95) * 1.9, 2.0));
  float wet = smoothstep(0.32, 0.68, fbm(vec2(d * 0.17, s * 0.045) + 4.0) + 0.10 * wheel);
  vec3 albedo = vec3(0.030, 0.033, 0.037) * (0.75 + 0.55 * worn) * mix(1.0, 0.55 + 0.9 * grit, detail);
  albedo *= 1.0 - 0.18 * wheel;

  // Paint: solid edges, dashed dividers, reflector studs between the dashes.
  float dashes = ${float(Math.round(LENGTH / 12))}, along = fract(s / ${float(LENGTH)} * dashes);
  float inner = step(abs(d), ${float(LANE_WIDTH * 2)});
  float gap = abs(fract(d / ${float(LANE_WIDTH)}) - 0.5) * ${float(LANE_WIDTH)};
  float dash = smoothstep(0.0, ws / 12.0 + 0.004, along) * (1.0 - smoothstep(0.34, 0.344 + ws / 12.0, along));
  float cover = min(1.0, 0.07 / wd);
  float mark = line(gap, 0.065, wd) * dash * inner * cover;
  float edge = line(abs(d) - ${float(LANE_WIDTH * 2.5)}, 0.10, wd) * min(1.0, 0.1 / wd);
  float chipped = 0.62 + 0.38 * smoothstep(0.28, 0.5, noise(vec2(d * 8.0, s * 2.2)) * 0.6 + worn * 0.6);
  albedo = mix(albedo, vec3(0.62, 0.59, 0.53), max(mark, edge) * chipped);

  // Tyre-free surface, so the wet film stays smooth and mirrors the sky.
  float rough = mix(0.40, 0.13, wet);
  vec2 bump = (vec2(noise(vec2(d, s) * 27.0), noise(vec2(d, s) * 27.0 + 31.0)) - 0.5) * mix(0.12, 0.022, wet) * detail;
  vec2 ripple = (vec2(noise(vec2(d * 1.4, s * 0.8)), noise(vec2(d * 1.4, s * 0.8) + 9.0)) - 0.5) * 0.018;
  bump += ripple;
  vec3 n = normalize(up + vec3(bump.x, 0.0, bump.y));
  float nv = max(dot(n, v), 0.0);
  float fresnel = 0.035 + 0.80 * pow(1.0 - nv, 5.0);
  fresnel *= mix(0.42, 1.0, wet);
  vec3 r = reflect(-v, n);
  vec3 sky = air(normalize(vec3(r.x, abs(r.y) + rough * 0.16, r.z)));

  // Contact occlusion: a tight ellipse below each hull plus the soft sun shadow.
  float ao = 1.0, sun = 1.0;
  vec3 glow = vec3(0.0);
  for (int i = 0; i < 2; i++) {
    if (uAxis[i].z < 0.5) continue;
    vec2 f = uAxis[i].xy, q = vWorld.xz - uCraft[i].xz;
    vec2 local = vec2(q.x * -f.y + q.y * f.x, dot(q, f));
    float body = length(local / vec2(1.62, 2.95));
    ao *= 1.0 - 0.90 * (1.0 - smoothstep(0.38, 1.2, body)) * (1.0 - 0.5 * uCraft[i].w);
    vec2 shaded = q + SUN.xz * (uCraft[i].w + 0.9) * 2.1;
    vec2 away = vec2(shaded.x * -f.y + shaded.y * f.x, dot(shaded, f));
    sun *= 1.0 - 0.92 * (1.0 - smoothstep(0.45, 1.35, length(away / vec2(2.1, 3.6))));
    // The tail light spills onto the asphalt behind the car.
    vec2 back = (local + vec2(0.0, 4.0)) / vec2(1.8, 2.1);
    glow += mix(vec3(0.46, 0.055, 0.014), vec3(0.95, 0.50, 0.22), uAxis[i].w) * exp(-dot(back, back) * 1.6) * (0.35 + 0.9 * uAxis[i].w);
  }

  float facing = max(dot(n, SUN), 0.0);
  vec3 c = albedo * (ambient(n) * ao * 1.5 + SUNLIGHT * facing * sun * 1.1);
  // Jittered taps blur the planar image vertically, the way a rough wet film does.
  vec2 screen = gl_FragCoord.xy / uSize + ripple * vec2(0.18, 0.4);
  float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  vec4 mirror = vec4(0.0);
  for (int i = 0; i < 12; i++) {
    float k = (float(i) + grain) / 12.0 * 2.0 - 1.0;
    mirror += texture(uMirror, screen + vec2(fract(k * 7.31) * 0.006 - 0.003, k * 0.026)) * (1.0 - abs(k)) / 6.0;
  }
  vec3 reflected = sky * (0.35 + 0.65 * ao) * (1.0 - min(1.0, mirror.a)) + mirror.rgb;
  c += reflected * fresnel;
  c += mirror.rgb * 0.13 * wet;
  c += SUNLIGHT * min(ggx(n, v, SUN, rough + 0.10), 12.0) * 0.16 * sun * mix(0.35, 1.0, wet) * (0.7 + 0.6 * grit);
  c += glow * (albedo * 5.0 + 0.055);

  float stud = length(vec2((gap) / 0.075, (fract(s / ${float(LENGTH)} * dashes + 0.33) - 0.5) * 12.0 / 0.13));
  float side = length(vec2((abs(d) - ${float(LANE_WIDTH * 2.5 + .42)}) / 0.085, (along - 0.5) * 12.0 / 0.15));
  float spread = max(wd / 0.1, 0.25);
  float lit = (1.0 - smoothstep(1.0, 1.0 + spread * 1.4, stud)) * inner * 0.45 + (1.0 - smoothstep(1.0, 1.0 + spread * 1.4, side));
  c += vec3(1.0, 0.42, 0.13) * lit * 3.4 * min(1.0, 0.16 / wd);
  return c;
}

vec3 land(vec3 v, vec3 n) {
  vec2 q = vec2(vWorld.z, vWorld.y * 1.3 - vWorld.x);
  float broad = fbm(q * 0.021), fine = fbm(q * 0.24);
  float steep = 1.0 - n.y, dist = length(uEye - vWorld);
  float close = exp(-dist * 0.012);
  vec3 grass = mix(vec3(0.098, 0.076, 0.040), vec3(0.042, 0.050, 0.027), smoothstep(0.35, 0.62, broad));
  fine = mix(0.5, fine, 0.30 + 0.70 * close);
  grass *= 0.62 + 0.8 * fine;
  vec3 rock = mix(vec3(0.085, 0.074, 0.064), vec3(0.17, 0.145, 0.118), fbm(vec2(vWorld.y * 0.45, dot(vWorld.xz, vec2(0.05)))));
  rock *= 0.7 + 0.6 * fine;
  vec3 albedo = mix(grass, rock, smoothstep(0.16, 0.42, steep + (fine - 0.5) * 0.22));
  // Tide line: wet dark rock and breaking foam.
  float tide = smoothstep(5.0, 0.8, vWorld.y);
  albedo *= 1.0 - 0.6 * tide;
  vec2 step_ = vec2(1.6, 0.0), qm = q * 0.07;
  float relief = fbm(qm);
  vec3 bent = n + vec3(relief - fbm(qm + step_.yx * 0.2), 0.0, relief - fbm(qm + step_ * 0.2)) * mix(1.2, 2.4, close);
  bent = normalize(bent + (vec3(noise(q * 0.8), 0.5, noise(q * 0.8 + 17.0)) - 0.5) * mix(0.08, 0.9, close));
  float wrapLit = max(0.0, (dot(bent, SUN) + 0.16) / 1.16);
  vec3 c = albedo * (ambient(bent) * 1.25 + SUNLIGHT * wrapLit * 1.05);
  c += SUNLIGHT * albedo * pow(max(dot(-v, SUN), 0.0), 4.0) * 0.22 * (1.0 - steep);
  float foam = smoothstep(1.5, 0.25, vWorld.y + sin(uTime * 0.9 + vWorld.z * 0.12) * 0.35) * smoothstep(0.38, 0.62, noise(vWorld.xz * 0.5 + uTime * 0.12));
  return mix(c, vec3(0.62, 0.54, 0.47), foam * 0.75);
}

void main() {
  vec3 v = normalize(uEye - vWorld), n = normalize(vNormal), c;
  if (vKind != ${KIND.road} && vKind != ${KIND.land} && dot(n, v) < 0.0) n = -n;
  if (vKind == ${KIND.road}) c = road(v, n);
  else if (vKind == ${KIND.land}) c = land(v, n);
  else if (vKind == ${KIND.rail}) {
    vec3 r = reflect(-v, n);
    vec3 env = mix(vec3(0.045, 0.042, 0.042), air(vec3(r.x, abs(r.y) * 0.9 + 0.04, r.z)), smoothstep(-0.25, 0.2, r.y));
    float brushed = 0.86 + 0.14 * noise(vec2(vRoad.y * 1.5, vWorld.y * 90.0));
    c = env * vec3(0.66, 0.67, 0.69) * brushed + vec3(0.02) * ambient(n);
    c += SUNLIGHT * min(ggx(n, v, SUN, 0.38), 3.0) * 0.30;
  } else if (vKind == ${KIND.lamp}) c = vec3(1.0, 0.72, 0.42) * 3.2;
  else {
    vec3 albedo = vKind == ${KIND.concrete} ? vec3(0.23, 0.215, 0.20) * (0.72 + 0.4 * fbm(vWorld.xy * vec2(0.8, 0.35) + vWorld.z * 0.5))
      : vKind == ${KIND.leaf} ? mix(vec3(0.018, 0.027, 0.015), vec3(0.046, 0.050, 0.024), noise(vWorld.xz * 1.3 + vWorld.y)) : vec3(0.052, 0.036, 0.026);
    float lit = max(0.0, dot(n, SUN) * 0.9 + 0.1);
    c = albedo * (ambient(n) * 1.3 * (vKind == ${KIND.leaf} ? 0.35 + 0.65 * vRoad.x : 1.0) + SUNLIGHT * lit);
    if (vKind == ${KIND.leaf}) c += SUNLIGHT * vec3(0.026, 0.021, 0.008) * pow(max(dot(-v, SUN), 0.0), 5.0) * (1.0 - max(dot(n, v), 0.0));
  }
  color = vec4(haze(c, vWorld, uEye), 1.0);
}`;

export const OBJECT_VERTEX = HEAD + `
layout(location = 0) in vec3 aPosition;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aSurface;
uniform mat4 uView, uModel;
uniform vec3 uUp, uGround;
uniform float uFlip;
out vec3 vWorld, vNormal, vBody, vBodyNormal;
out float vOcclusion, vLift;
flat out int vMaterial;
void main() {
  vBody = aPosition;
  vBodyNormal = aNormal;
  vec4 world = uModel * vec4(aPosition, 1.0);
  vec3 n = mat3(uModel) * aNormal;
  vLift = dot(world.xyz - uGround, uUp);
  // The wet-road pass mirrors everything about the local road plane.
  world.xyz -= uUp * 2.0 * vLift * uFlip;
  vNormal = n - uUp * 2.0 * dot(n, uUp) * uFlip;
  vWorld = world.xyz;
  vOcclusion = aSurface.y;
  vMaterial = int(aSurface.x + 0.5);
  gl_Position = uView * world;
}`;

export const OBJECT = HEAD + ATMOSPHERE + `
uniform vec3 uEye, uBase, uStripe;
uniform vec4 uState;      // overdrive, hit, phase in seconds, metallic
uniform float uFlip;
in vec3 vWorld, vNormal, vBody, vBodyNormal;
in float vOcclusion, vLift;
flat in int vMaterial;
out vec4 color;

vec3 room(vec3 r, float rough) {
  vec3 sky = air(normalize(vec3(r.x, max(r.y, 0.0) + rough * 0.25 + 0.01, r.z)));
  // The hillside darkens reflections that look inland.
  float hill = smoothstep(0.05, -0.5, r.x) * (1.0 - smoothstep(0.10, 0.42 + rough * 0.3, r.y));
  sky = mix(sky, vec3(0.060, 0.056, 0.050), hill * 0.82);
  vec3 asphalt = vec3(0.034, 0.036, 0.040) + air(normalize(vec3(r.x, abs(r.y) + 0.06, r.z))) * 0.10;
  return mix(asphalt, sky, smoothstep(-0.10 - rough * 0.4, 0.06 + rough * 0.4, r.y));
}
vec3 fill(vec3 n) {
  return mix(vec3(0.080, 0.070, 0.064), vec3(0.66, 0.61, 0.57), smoothstep(-0.9, 0.9, n.y)) + vec3(0.34, 0.21, 0.13) * max(0.0, n.x * 0.5 + 0.3);
}
vec3 metal(vec3 n, vec3 v, vec3 tint, float rough) {
  return room(reflect(-v, n), rough) * tint * (1.0 + 0.4 * pow(1.0 - max(dot(n, v), 0.0), 5.0)) + SUNLIGHT * tint * min(ggx(n, v, SUN, max(rough, 0.16)), 14.0) * 0.42;
}
float seam(float d, float w) { float f = fwidth(d); return (1.0 - smoothstep(w, w + f * 1.5, abs(d))) * min(1.0, w * 2.5 / max(f, 0.0001)); }
float edge(float d) { float f = max(fwidth(d), 0.0001); return smoothstep(-f, f, d); }

vec3 body(vec3 n, vec3 v) {
  vec3 p = vBody;
  float m = abs(p.x), nv = max(dot(n, v), 0.0);
  // Teardrop glasshouse in plan view, cut by the shoulder line.
  float along = (p.z + 0.02) / (p.z < -0.02 ? 1.12 : 1.42);
  float halfWidth = 0.60 * sqrt(max(0.0, 1.0 - along * along)) * (p.z > 0.0 ? 1.0 - 0.22 * along : 1.0);
  float plan = halfWidth - m;
  float glass = edge(min(plan, p.y - 0.735 - 0.05 * p.z));
  float frameLine = seam(min(plan, p.y - 0.735 - 0.05 * p.z), 0.012) * step(0.04, halfWidth);

  float width = 0.27 + 0.075 * smoothstep(-2.6, -0.8, p.z) + 0.05 * smoothstep(0.8, 2.3, p.z);
  float top = step(0.0, vBodyNormal.y + 0.35);
  float stripe = edge(width - m) * top;
  float pin = seam(m - width - 0.055, 0.010) * top;
  float sill = edge(0.315 + 0.05 * sin(p.z * 1.1 + 0.6) - p.y);
  float tail = edge(p.z - 2.335) * edge(0.60 - m * 0.05 - p.y);
  float intake = edge(1.0 - length((p - vec3(sign(p.x) * 1.20, 0.42, 0.04)) / vec3(0.40, 0.088, 0.62)));
  float gaps = (seam(p.z - 1.62 + m * 0.12, 0.008) * edge(m - width) * top);

  vec3 base = mix(uBase, uStripe, max(max(stripe, pin), sill));
  float metallic = uState.w * (1.0 - max(max(stripe, pin), sill));
  float ao = vOcclusion * mix(0.42, 1.0, smoothstep(0.14, 0.55, p.y));
  vec3 r = reflect(-v, n);
  float coat = 0.045 + 0.955 * pow(1.0 - nv, 5.0);
  float sunlit = max(dot(n, SUN), 0.0);

  vec3 diffuse = base * (fill(n) * ao * 1.28 + SUNLIGHT * sunlit * 0.52);
  float flake = noise(p.xz * 210.0) * 0.12 + noise(p.zy * 170.0) * 0.12 + 0.88;
  vec3 brushed = base * (room(r, 0.42) * 0.95 + fill(n) * 0.42) * ao * flake + base * SUNLIGHT * (sunlit * 0.14 + min(ggx(n, v, SUN, 0.40), 6.0) * 0.34);
  vec3 c = mix(diffuse, brushed, metallic);
  c = mix(c, c * 0.12, max(gaps * 0.9, frameLine));
  c += room(r, 0.03) * coat * mix(0.4, 1.0, ao) * 0.92;
  c += SUNLIGHT * min(ggx(n, v, SUN, 0.14), 22.0) * 0.14;

  vec3 rear = vec3(0.012) + room(r, 0.35) * 0.05;
  float vents = step(0.45, fract(p.y * 26.0));
  c = mix(c, rear * (0.5 + 0.8 * vents), max(tail, intake));
  vec3 tint = vec3(0.006, 0.008, 0.010);
  vec3 window = tint + room(r, 0.015) * (0.055 + 0.9 * pow(1.0 - nv, 4.2)) + SUNLIGHT * min(ggx(n, v, SUN, 0.10), 30.0) * 0.12;
  // A hint of seat and headrest behind the smoked glass.
  window += vec3(0.020, 0.018, 0.017) * smoothstep(0.24, 0.12, length((p.xz - vec2(0.0, 0.45)) * vec2(1.0, 0.6))) * nv;
  return mix(c, window, glass);
}

void main() {
  if (uFlip > 0.5 && vLift < -0.02) discard;
  vec3 v = normalize(uEye - vWorld), n = normalize(vNormal), c;
  if (vMaterial != 0 && dot(n, v) < 0.0) n = -n;
  float drive = uState.x, hit = uState.y, phase = uState.z;
  if (vMaterial == 0) c = body(n, v);
  else if (vMaterial == 1) {
    vec2 q = vBody.xz * 46.0;
    float weave = 0.75 + 0.25 * step(0.5, fract((floor(q.x) + floor(q.y)) * 0.5));
    c = (vec3(0.014, 0.0145, 0.016) * weave + 0.004) * fill(n) * 2.0 * vOcclusion + room(reflect(-v, n), 0.22) * (0.045 + 0.55 * pow(1.0 - max(dot(n, v), 0.0), 5.0)) * vOcclusion;
    c += SUNLIGHT * min(ggx(n, v, SUN, 0.30), 8.0) * 0.045;
  } else if (vMaterial == 2) c = metal(n, v, vec3(0.50, 0.47, 0.44), 0.28) * vOcclusion;
  else if (vMaterial == 3) c = mix(vec3(3.4, 0.17, 0.035), vec3(6.0, 0.55, 0.13), drive) * (0.88 + 0.12 * smoothstep(1.25, 0.2, abs(vBody.x)));
  else if (vMaterial == 4) c = vec3(5.2, 4.7, 4.0);
  else if (vMaterial == 5) {
    float core = 1.0 - smoothstep(0.0, 0.14, length(vec2(abs(vBody.x) - 0.50, vBody.y - 0.44)));
    c = mix(vec3(1.5, 0.42, 0.10), vec3(5.0, 2.6, 1.2), core) * (1.0 + drive * 1.6);
  } else if (vMaterial == 6) {
    // Cut amber: facet reflection, a refracted sky and internal absorption.
    vec3 bent = refract(-v, n, 0.64), r = reflect(-v, n);
    float nv = max(dot(n, v), 0.0), f = 0.06 + 0.94 * pow(1.0 - nv, 4.0);
    float depth = 0.35 + 0.65 * nv;
    vec3 body_ = air(normalize(vec3(bent.x, abs(bent.y) + 0.05, bent.z))) * exp(-vec3(0.12, 1.25, 4.6) * depth * 1.25) * 1.2;
    float spark = pow(max(dot(normalize(bent + n * 0.4), SUN), 0.0), 10.0);
    c = body_ + vec3(0.86, 0.25, 0.022) * (0.42 + 0.35 * smoothstep(-1.0, 1.0, vBody.y)) + vec3(1.0, 0.60, 0.20) * spark * 3.2;
    c = mix(c, room(r, 0.02) * 1.4, f) + SUNLIGHT * min(ggx(n, v, SUN, 0.14), 16.0) * 0.30;
  } else if (vMaterial == 7) {
    c = metal(n, v, vec3(0.44, 0.44, 0.45), 0.32) + vec3(0.030) * fill(n);
  } else if (vMaterial == 8) c = vec3(2.5, 2.05, 1.5);
  else if (vMaterial == 9) {
    c = vec3(0.055, 0.053, 0.055) * fill(n) * 1.5 + metal(n, v, vec3(0.12, 0.118, 0.12), 0.38);
  } else if (vMaterial == 10) c = vec3(4.4, 0.16, 0.13) * (0.42 + 0.58 * pow(0.5 + 0.5 * sin(phase * 5.2), 2.0));
  else c = metal(n, v, vec3(1.05, 0.70, 0.30), 0.24) * 1.3 + vec3(0.62, 0.33, 0.085) * fill(n);
  c += vec3(1.6, 0.35, 0.22) * hit * (vMaterial < 3 ? 0.35 * pow(1.0 - max(dot(n, v), 0.0), 2.0) : 0.0);
  color = vec4(haze(c, vWorld, uEye), 1.0) * (uFlip > 0.5 ? exp(-max(vLift, 0.0) * 0.32) : 1.0);
}`;

// Additive heat, vapour, sparks and rings share one stream of coloured quads.
export const GLOW_VERTEX = HEAD + `
layout(location = 0) in vec3 aPosition;
layout(location = 1) in vec4 aColor;
layout(location = 2) in vec2 aUv;
uniform mat4 uView;
out vec4 vColor;
out vec2 vUv;
void main() { vColor = aColor; vUv = aUv; gl_Position = uView * vec4(aPosition, 1.0); }`;

export const GLOW = HEAD + `
in vec4 vColor;
in vec2 vUv;
out vec4 color;
void main() {
  float d = 1.0 - min(1.0, length(vUv));
  color = vec4(vColor.rgb * vColor.a * d * d * (3.0 - 2.0 * d), 0.0);
}`;
