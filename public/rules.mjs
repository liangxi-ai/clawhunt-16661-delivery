export const LANES = 5;
export const DURATION = 60000;
export const LEAD = 2600;
export const COUNTDOWN = 3000;
export const BOOST = 3300;
export const CAPACITY = 3;
export const FLIGHT = 160;
export const CALLSIGNS = ['风铃', '橘子', '汽水', '流星', '晴空', '白桃', '薄荷', '闪电', '琥珀', '云朵', '追风', '米粒'];

export function position(pilot, time) {
  const t = Math.min(1, Math.max(0, (time - pilot.moved) / FLIGHT));
  return pilot.from + (pilot.target - pilot.from) * t;
}
