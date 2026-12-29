export const LANES = 5;
export const DURATION = 60000;
export const LEAD = 2600;
export const COUNTDOWN = 3000;
export const BOOST = 3300;
export const CAPACITY = 3;
export const FLIGHT = 160;
export const CALLSIGNS = ['远岸', '暮潮', '银箭', '赤潮', '长风', '灯塔', '白浪', '海岬', '晴川', '归航', '北湾', '流金'];

export function position(pilot, time) {
  const t = Math.min(1, Math.max(0, (time - pilot.moved) / FLIGHT));
  return pilot.from + (pilot.target - pilot.from) * t;
}
