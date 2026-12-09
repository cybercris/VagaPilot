/**
 * Monthly salary bands shared by the autofill salary estimator and the post salary alert.
 * Single source of truth: change the market calibration here only.
 */
export type SeniorityLevel = 'junior' | 'mid' | 'senior' | 'lead';
export type Band = [min: number, max: number];

/** Brazil, BRL per month. PJ bands are higher because PJ pays its own 13th, vacation, FGTS and benefits. */
export const BRL_MONTHLY_BANDS: Record<'PJ' | 'CLT', Record<SeniorityLevel, Band>> = {
  PJ: { junior: [7000, 9500], mid: [12000, 16500], senior: [18500, 24500], lead: [23000, 29500] },
  CLT: { junior: [5500, 7500], mid: [9500, 13000], senior: [14500, 19500], lead: [18500, 24500] },
};

/** International remote, USD per month (base). */
export const USD_MONTHLY_BANDS: Record<'nearshore' | 'direct', Record<SeniorityLevel, Band>> = {
  nearshore: { junior: [2200, 3200], mid: [3500, 4800], senior: [5000, 6600], lead: [6000, 7600] },
  direct: { junior: [2800, 4000], mid: [4500, 6200], senior: [6500, 8800], lead: [7800, 10200] },
};
