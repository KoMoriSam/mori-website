// Exact China Standard Time (UTC+8) day-of-month offsets for 2000..2100,
// covering the 6 seasonal-logo solar terms: 小寒, 大寒, 立春, 立夏, 立秋, 立冬.
const TABLE_START_YEAR = 2000;
const TABLE_END_YEAR = 2100;
const TERM_SPECS = [
  { month: 1, baseDay: 4, radix: 3, lon: 285, approxDay: 5, variant: "iced" },
  { month: 1, baseDay: 19, radix: 3, lon: 300, approxDay: 20, variant: "iced" },
  { month: 2, baseDay: 3, radix: 2, lon: 315, approxDay: 4, variant: "spring" },
  { month: 5, baseDay: 4, radix: 3, lon: 45, approxDay: 5, variant: "summer" },
  { month: 8, baseDay: 6, radix: 3, lon: 135, approxDay: 7, variant: "autumn" },
  { month: 11, baseDay: 6, radix: 3, lon: 225, approxDay: 7, variant: "winter" },
];
const PACKED_2000_2100 =
  "6z6v8vde6z6v6vde6z6v6vde6z6v6vde6w6m6vdd6w6m6vdd6w6m6v8v6w6m6v8v6w6m6v6v" +
  "6w6m6v6v6w6m6v6v6w6m6v6v6w6j6m6v6v6j6m6v6v6j6m6v2d6j6m6v2d6j6m6v0d6j6m6v" +
  "0d6j6m6v0d6j6m6v0d6j6m6m0d6i6j6m0d6i6j6m0d206j6m0d0i6j6m6v";

const DEG = Math.PI / 180;

function apparentSolarLongitude(jd) {
  const T = (jd - 2451545.0) / 36525.0;
  const L0 =
    280.4664567 +
    T * (36000.76982779 + T * (0.0003032028 + T / 49931 - (T * T) / 15300));
  const M = (357.5291092 + T * (35999.0502909 - 0.0001536 * T)) * DEG;
  const C =
    (1.914602 - T * (0.004817 + 0.000014 * T)) * Math.sin(M) +
    (0.019993 - 0.000101 * T) * Math.sin(2 * M) +
    0.000289 * Math.sin(3 * M);
  const omega = (125.04452 - 1934.136261 * T) * DEG;
  const nutation =
    (-17.2 * Math.sin(omega) - 1.32 * Math.sin(2 * L0 * DEG)) / 3600;
  const lambda = L0 + C + nutation - 20.4898 / 3600;
  return ((lambda % 360) + 360) % 360;
}

function ymdToJd(year, month, day) {
  let y = year;
  let m = month;
  if (m <= 2) {
    y -= 1;
    m += 12;
  }
  const A = Math.floor(y / 100);
  const B = 2 - A + Math.floor(A / 4);
  return (
    Math.floor(365.25 * (y + 4716)) +
    Math.floor(30.6001 * (m + 1)) +
    day +
    B -
    1524.5
  );
}

function jdToMonthDayCST(jdUT) {
  const Z = Math.floor(jdUT + 8 / 24 + 0.5);
  const alpha = Math.floor((Z - 1867216.25) / 36524.25);
  const A = Z + 1 + alpha - Math.floor(alpha / 4);
  const B = A + 1524;
  const C = Math.floor((B - 122.1) / 365.25);
  const D = Math.floor(365.25 * C);
  const E = Math.floor((B - D) / 30.6001);
  const day = B - D - Math.floor(30.6001 * E);
  const month = E < 14 ? E - 1 : E - 13;
  return month * 100 + day;
}

function computeSolarTermMonthDay(year, spec) {
  let jd = ymdToJd(year, spec.month, spec.approxDay);
  for (let i = 0; i < 6; i++) {
    const lon = apparentSolarLongitude(jd);
    const diff = ((spec.lon - lon + 540) % 360) - 180;
    jd += (diff / 360) * 365.2422;
  }
  const u = (year - 2000) / 100;
  const deltaTDays = (64 + 32 * u * u) / 86400;
  return jdToMonthDayCST(jd - deltaTDays);
}

function getYearTermDays(year) {
  if (year >= TABLE_START_YEAR && year <= TABLE_END_YEAR) {
    const offset = (year - TABLE_START_YEAR) * 2;
    let code = Number.parseInt(PACKED_2000_2100.slice(offset, offset + 2), 36);
    return TERM_SPECS.map((spec) => {
      const dayOffset = code % spec.radix;
      code = Math.floor(code / spec.radix);
      return {
        day: spec.month * 100 + spec.baseDay + dayOffset,
        variant: spec.variant,
      };
    });
  }
  return TERM_SPECS.map((spec) => ({
    day: computeSolarTermMonthDay(year, spec),
    variant: spec.variant,
  }));
}

let cachedYear;
let termDays;

export function getSeasonalLogoVariant(date) {
  const year = date.getFullYear();
  if (cachedYear !== year) {
    termDays = getYearTermDays(year);
    cachedYear = year;
  }

  // Use the variant only on the term's Chinese-calendar date.
  const today = (date.getMonth() + 1) * 100 + date.getDate();
  return termDays.find(({ day }) => today === day)?.variant;
}
