export const LANES = 5;
export const DURATION = 60000;
export const LEAD = 2600;
export const COUNTDOWN = 3000;
export const BOOST = 3300;
export const CAPACITY = 3;
export const FLIGHT = 160;
export const CALLSIGNS = ['夜航', '零号', '霓影', '脉冲', '流星', '疾电', '暗潮', '星轨', '幻影', '银翼', '追风', '量子'];

export function position(pilot, time) {
  const t = Math.min(1, Math.max(0, (time - pilot.moved) / FLIGHT));
  return pilot.from + (pilot.target - pilot.from) * t;
}
