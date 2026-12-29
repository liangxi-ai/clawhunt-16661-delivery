export const HEAD = `#version 300 es
precision highp float;
precision highp int;
`;

// One analytic atmosphere drives the sky, the haze, the sea and every reflection,
// so distant geometry always dissolves into exactly the colour behind it.
export const ATMOSPHERE = `
const vec3 SUN = vec3(0.4910, 0.0850, -0.8670);
const vec3 SUNLIGHT = vec3(1.0, 0.58, 0.29) * 5.2;
const vec3 RAYLEIGH = vec3(0.0058, 0.0135, 0.0331);
const float MIE = 0.0062;
vec3 air(vec3 d) {
  float h = max(d.y, 0.0), mu = dot(d, SUN);
  float mass = 1.0 / (h * 0.92 + 0.05 * exp(-h * 5.0) + 0.012);
  vec3 r = RAYLEIGH * mass * 1.35;
  float m = MIE * mass * 1.25;
  float g = 0.76, phaseM = 0.119 * (1.0 - g * g) * (1.0 + mu * mu) / ((2.0 + g * g) * pow(1.0 + g * g - 2.0 * g * mu, 1.5));
  float phaseR = 0.0597 * (1.0 + mu * mu);
  vec3 lit = r * phaseR * vec3(0.74, 0.86, 0.80) + m * (phaseM + 0.018) * vec3(1.0, 0.60, 0.29);
  vec3 fan = lit / (r + m) * (1.0 - exp(-(r + m)));
  vec3 dusk = mix(vec3(0.046, 0.064, 0.072), vec3(0.014, 0.033, 0.050), smoothstep(0.0, 0.62, h));
  return fan * 7.6 + dusk * 1.5 + vec3(0.15, 0.064, 0.022) * exp(-h * 9.0) * (0.55 + 0.45 * mu);
}
vec3 haze(vec3 color, vec3 world, vec3 eye) {
  vec3 d = world - eye;
  float dist = length(d);
  d /= dist;
  float low = exp(-max(world.y, 0.0) * 0.0042);
  float amount = 1.0 - exp(-dist * 0.00052 * mix(0.45, 1.0, low) - pow(dist * 0.00016, 2.0));
  return mix(color, air(vec3(d.x, max(d.y, 0.012), d.z)), amount);
}
float hash(vec2 p) {
  p = fract(p * vec2(0.1031, 0.1030));
  p += dot(p, p.yx + 33.33);
  return fract((p.x + p.y) * p.x);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.0), f.x), f.y);
}
float fbm(vec2 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { s += a * noise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 7.3; a *= 0.5; }
  return s;
}
float ggx(vec3 n, vec3 v, vec3 l, float rough) {
  vec3 h = normalize(v + l);
  float a = rough * rough, a2 = a * a, nh = max(dot(n, h), 0.0);
  float q = nh * nh * (a2 - 1.0) + 1.0;
  float nl = max(dot(n, l), 0.0), nv = max(dot(n, v), 0.02), k = a * 0.5;
  return a2 / (3.1416 * q * q) * 0.25 / ((nl * (1.0 - k) + k) * (nv * (1.0 - k) + k)) * nl;
}
`;

export const SCREEN_VERTEX = HEAD + `
out vec2 vUv;
void main() {
  vUv = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(vUv * 2.0 - 1.0, 0.99999, 1.0);
}`;

export const SKY = HEAD + ATMOSPHERE + `
uniform vec3 uRight, uUp, uForward;
uniform vec2 uLens, uShift;
uniform float uTime;
in vec2 vUv;
out vec4 color;
float ridge(float a, float seed, float scale) {
  float n = 0.0, w = 0.5;
  for (int i = 0; i < 5; i++) { n += w * (1.0 - abs(noise(vec2(a * scale, seed)) * 2.0 - 1.0)); scale *= 2.05; seed += 5.7; w *= 0.46; }
  return n;
}
void main() {
  vec2 p = (vUv * 2.0 - 1.0 - uShift) * uLens;
  vec3 d = normalize(uForward + uRight * p.x + uUp * p.y);
  vec3 c = air(d);
  float mu = dot(d, SUN);

  // Thin high cloud, stretched along the wind and lit from below by the sun.
  if (d.y > 0.0) {
    vec2 q = d.xz / (d.y + 0.11);
    float veil = fbm(q * vec2(0.55, 1.9) + vec2(uTime * 0.004, 3.0));
    float streak = smoothstep(0.46, 0.86, veil + 0.16 * noise(q * vec2(2.0, 9.0)));
    float warm = 0.35 + 1.6 * pow(max(mu, 0.0), 5.0);
    c = mix(c, c * 0.72 + vec3(0.60, 0.33, 0.17) * warm, streak * 0.55 * smoothstep(0.015, 0.16, d.y) * (1.0 - smoothstep(0.5, 0.95, d.y)));
  }
  float disc = smoothstep(0.99983, 0.99992, mu);
  c += vec3(1.0, 0.63, 0.32) * (disc * 30.0 + 0.45 * pow(max(mu, 0.0), 700.0));

  // Far headlands beyond the baked coast.
  float azimuth = atan(d.x, -d.z);
  for (int i = 0; i < 3; i++) {
    float k = float(i), reach = 0.02 - k * 0.20;
    float height = ridge(azimuth + 4.0, 3.0 + k * 9.1, 5.0 + k * 1.5) * (0.052 + k * 0.026) * smoothstep(reach, reach - 0.55, azimuth) * smoothstep(-2.9, -2.1, azimuth);
    float mask = smoothstep(-0.0008, 0.0008, height - d.y) * step(0.0004, height);
    vec3 far = air(vec3(d.x, 0.015, d.z));
    vec3 land = mix(far, vec3(0.05, 0.058, 0.066), 0.20 + 0.17 * k);
    c = mix(c, mix(land, far, 0.55 * exp(-max(d.y, 0.0) * 38.0)), mask);
  }
  color = vec4(c, 1.0);
}`;

export const OCEAN_VERTEX = HEAD + `
layout(location = 0) in vec2 aPosition;
uniform mat4 uView;
uniform vec3 uEye;
out vec3 vWorld;
void main() {
  vWorld = vec3(uEye.x + aPosition.x, 0.0, uEye.z + aPosition.y);
  gl_Position = uView * vec4(vWorld, 1.0);
}`;

export const OCEAN = HEAD + ATMOSPHERE + `
uniform vec3 uEye;
uniform float uTime;
in vec3 vWorld;
out vec4 color;
vec2 swell(vec2 p, vec2 dir, float k, float speed, float height) {
  return dir * cos(dot(p, dir) * k + uTime * speed) * k * height;
}
void main() {
  vec3 toEye = uEye - vWorld;
  float dist = length(toEye);
  vec3 v = toEye / dist;
  vec2 p = vWorld.xz;
  float near = exp(-dist * 0.0035), mid = exp(-dist * 0.0009);
  vec2 slope = swell(p, vec2(0.89, 0.45), 0.09, 0.9, 0.38) + swell(p, vec2(0.55, -0.83), 0.16, 1.2, 0.17) + swell(p, vec2(0.97, -0.22), 0.31, 1.7, 0.075) * mid;
  vec2 e = vec2(0.35, 0.0), q = p * 0.42 + vec2(uTime * 0.35, uTime * 0.21);
  float n = fbm(q);
  slope += vec2(fbm(q + e) - n, fbm(q + e.yx) - n) * 1.25 * mix(0.3, 1.0, near);
  vec2 q2 = p * 0.075 - vec2(uTime * 0.05, uTime * 0.09);
  float n2 = noise(q2);
  slope += vec2(noise(q2 + e) - n2, noise(q2 + e.yx) - n2) * 0.55 * mid;
  vec3 normal = normalize(vec3(-slope.x, 1.0, -slope.y));

  float fresnel = 0.02 + 0.98 * pow(1.0 - max(dot(normal, v), 0.0), 5.0) * 0.82;
  vec3 r = reflect(-v, normal);
  r.y = abs(r.y) + 0.03;
  vec3 deep = mix(vec3(0.010, 0.034, 0.044), vec3(0.022, 0.066, 0.072), n);
  vec3 c = mix(deep, air(normalize(r)), fresnel);

  // Unresolved waves widen the glitter path with distance.
  float rough = mix(0.15, 0.31, 1.0 - near);
  float glint = ggx(normalize(mix(normal, vec3(0, 1, 0), 0.35)), v, SUN, rough);
  c += SUNLIGHT * min(glint, 9.0) * 0.32 * (0.55 + 0.9 * smoothstep(0.35, 0.75, n));
  float foam = smoothstep(0.62, 0.80, fbm(p * vec2(0.03, 0.022) + uTime * 0.012) + 0.12 * n) * near;
  c += vec3(0.36, 0.30, 0.26) * foam * 0.25;
  color = vec4(haze(c, vWorld, uEye), 1.0);
}`;

export const DOWNSAMPLE = HEAD + `
uniform sampler2D uImage;
uniform vec2 uTexel;
uniform float uFirst;
in vec2 vUv;
out vec4 color;
vec3 tap(vec2 o) {
  vec3 c = min(texture(uImage, vUv + o * uTexel).rgb, vec3(24.0));
  // The first level suppresses single bright pixels before they can flicker.
  return uFirst > 0.5 ? c / (1.0 + dot(c, vec3(0.2126, 0.7152, 0.0722)) * 0.35) : c;
}
void main() {
  vec3 c = tap(vec2(0)) * 0.25 + (tap(vec2(-1, -1)) + tap(vec2(1, -1)) + tap(vec2(-1, 1)) + tap(vec2(1, 1))) * 0.125
    + (tap(vec2(-2, 0)) + tap(vec2(2, 0)) + tap(vec2(0, -2)) + tap(vec2(0, 2))) * 0.0625;
  if (uFirst > 0.5) {
    float l = max(max(c.r, c.g), c.b);
    c *= smoothstep(0.75, 1.9, l);
  }
  color = vec4(c, 1.0);
}`;

export const UPSAMPLE = HEAD + `
uniform sampler2D uImage;
uniform vec2 uTexel;
in vec2 vUv;
out vec4 color;
void main() {
  vec3 c = texture(uImage, vUv).rgb * 4.0;
  for (int i = 0; i < 4; i++) {
    float a = float(i) * 1.5708;
    vec2 d = vec2(cos(a), sin(a));
    c += texture(uImage, vUv + d * uTexel).rgb * 2.0 + texture(uImage, vUv + (d + vec2(-d.y, d.x)) * uTexel).rgb;
  }
  color = vec4(c / 16.0, 1.0);
}`;

export const COMPOSITE = HEAD + `
uniform sampler2D uImage, uBloom;
uniform float uTime, uRush;
in vec2 vUv;
out vec4 color;
// ACES filmic fit by Stephen Hill (RRT + ODT).
vec3 aces(vec3 c) {
  c = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777) * c;
  c = (c * (c + 0.0245786) - 0.000090537) / (c * (0.983729 * c + 0.4329510) + 0.238081);
  return clamp(mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602) * c, 0.0, 1.0);
}
void main() {
  vec2 p = vUv - 0.5;
  vec3 c = texture(uImage, vUv).rgb;
  if (uRush > 0.01) {
    // Overdrive smears only the periphery, never the racing line.
    vec2 pull = p * smoothstep(0.03, 0.5, dot(p, p)) * uRush * 0.075;
    float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    for (int i = 0; i < 9; i++) c += texture(uImage, vUv - pull * (float(i) + jitter) / 9.0).rgb;
    c *= 0.1;
  }
  c += texture(uBloom, vUv).rgb * 0.085;
  c *= 1.0 - 0.46 * smoothstep(0.18, 0.82, dot(p, p) * 1.55);
  c = aces(c * 1.22);
  c = mix(c * 12.92, 1.055 * pow(max(c, 0.0031308), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
  float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy + fract(uTime) * 61.0, vec2(0.06711056, 0.00583715)))) - 0.5;
  color = vec4(c + grain * 0.012, 1.0);
}`;
