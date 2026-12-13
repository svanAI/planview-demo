// Continuous solar position and lighting presets anchored to each project's
// verified north angle (17.4 N, 78.5 E — Hyderabad equinox/autumn path).

import { clamp } from './util.js';

const DEG2RAD = Math.PI / 180;
const SITE = { lat: 17.4, lon: 78.5, tz: 82.5, decl: -10.5, eotMin: 15.2 };
const COMPASS_16 = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];

export function compassLabel(azDeg) {
  return COMPASS_16[Math.round(((azDeg % 360) + 360) % 360 / 22.5) % 16];
}

export const SUN_MIN_MINUTES = 390; // 06:30
export const SUN_MAX_MINUTES = 1170; // 19:30
export const SUN_DAY_MINUTES = 600; // 10:00 AM
export const SUN_EVENING_MINUTES = 1050; // 05:30 PM

export function formatSolarTime(minutes) {
  const clamped = Math.round(clamp(minutes, 0, 1439));
  const h24 = Math.floor(clamped / 60);
  const min = clamped % 60;
  const period = h24 < 12 ? 'AM' : 'PM';
  const h12 = h24 % 12 || 12;
  return `${String(h12).padStart(2, '0')}:${String(min).padStart(2, '0')} ${period}`;
}

export function solarLabel(minutes) {
  const m = Math.round(minutes);
  if (Math.abs(m - SUN_DAY_MINUTES) <= 5) return 'Daylight';
  if (Math.abs(m - SUN_EVENING_MINUTES) <= 5) return 'Evening';
  if (m < 440) return 'Sunrise';
  if (m < 660) return 'Morning';
  if (m < 900) return 'Midday';
  if (m < 1030) return 'Afternoon';
  if (m < 1105) return 'Sunset';
  return 'Dusk';
}

/**
 * Geographic sun azimuth & altitude at `minutes` IST, plus Three.js directional
 * vector oriented relative to `northDeg` (plan north clockwise from screen -Z).
 */
export function solarPosition(minutes, northDeg = 0) {
  const hours = minutes / 60;
  const solarHourDeg = 15 * (hours + ((SITE.lon - SITE.tz) * 4 + SITE.eotMin) / 60 - 12);
  const h = solarHourDeg * DEG2RAD;
  const lat = SITE.lat * DEG2RAD;
  const dec = SITE.decl * DEG2RAD;

  const east = -Math.cos(dec) * Math.sin(h);
  const north = Math.sin(dec) * Math.cos(lat) - Math.cos(dec) * Math.cos(h) * Math.sin(lat);
  const up = Math.sin(dec) * Math.sin(lat) + Math.cos(dec) * Math.cos(h) * Math.cos(lat);

  const azDeg = ((Math.atan2(east, north) / DEG2RAD) + 360) % 360;
  const altDeg = Math.asin(clamp(up, -1, 1)) / DEG2RAD;
  const viewAngle = (azDeg - northDeg) * DEG2RAD;

  // Keep directional rays strictly above horizon slightly during dusk so warm
  // twilight grazing shadows linger instead of flipping upside down.
  const effAltRad = Math.max(4, altDeg) * DEG2RAD;
  const horiz = Math.cos(effAltRad);
  const dirX = Math.sin(viewAngle) * horiz;
  const dirY = Math.sin(effAltRad);
  const dirZ = -Math.cos(viewAngle) * horiz;

  return {
    minutes,
    azDeg,
    altDeg,
    viewAngle,
    dirX,
    dirY,
    dirZ,
    isDusk: altDeg < 4,
    isEvening: azDeg > 215 && altDeg < 32,
  };
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function mixHex(a, b, t) {
  const ar = (a >> 16) & 255;
  const ag = (a >> 8) & 255;
  const ab = a & 255;
  const br = (b >> 16) & 255;
  const bg = (b >> 8) & 255;
  const bb = b & 255;
  const r = Math.round(lerp(ar, br, t));
  const g = Math.round(lerp(ag, bg, t));
  const bl = Math.round(lerp(ab, bb, t));
  return (r << 16) | (g << 8) | bl;
}

export function solarEnvironment(minutes, northDeg = 0) {
  const pos = solarPosition(minutes, northDeg);
  const dayFactor = clamp((pos.altDeg + 2) / 38, 0, 1);
  const goldenFactor = clamp(1 - Math.abs(pos.altDeg - 11) / 16, 0, 1);
  const duskFactor = clamp((6 - pos.altDeg) / 14, 0, 1);

  const warmSun = 0xff9b55;
  const crispSun = 0xfff2dc;
  const duskSun = 0x9aa9d6;

  let sunColor = mixHex(warmSun, crispSun, clamp((pos.altDeg - 8) / 28, 0, 1));
  sunColor = mixHex(sunColor, duskSun, duskFactor * 0.72);

  const sunIntensity = lerp(0.55, 2.85, Math.pow(dayFactor, 0.7)) + goldenFactor * 0.35;
  const hemiSky = mixHex(0xd3dcec, 0xe8eff8, dayFactor);
  const hemiFinalSky = mixHex(hemiSky, 0x6f7c9e, duskFactor * 0.75);
  const hemiGround = mixHex(0xdcc3a6, 0xf2e6d1, dayFactor);
  const hemiIntensity = lerp(0.58, 1.18, dayFactor);
  const exposure = lerp(0.92, 1.07, dayFactor) + goldenFactor * 0.04;
  const lampStrength = clamp((10 - pos.altDeg) / 16, 0, 1);

  let skyTop = mixHex(0xf3dfd0, 0xdce6f0, clamp(dayFactor, 0, 1));
  let skyMid = mixHex(0xf7e7d3, 0xf4eee3, clamp(dayFactor, 0, 1));
  let skyLow = mixHex(0xf1dac2, 0xefe7d8, clamp(dayFactor, 0, 1));
  if (duskFactor > 0.05) {
    skyTop = mixHex(skyTop, 0x26314c, duskFactor * 0.85);
    skyMid = mixHex(skyMid, 0x635870, duskFactor * 0.7);
    skyLow = mixHex(skyLow, 0xc38866, duskFactor * 0.55);
  }

  return {
    ...pos,
    label: solarLabel(minutes),
    timeText: formatSolarTime(minutes),
    sunColor,
    sunIntensity,
    hemiSky: hemiFinalSky,
    hemiGround: mixHex(hemiGround, 0x615548, duskFactor * 0.55),
    hemiIntensity,
    exposure,
    lampStrength,
    duskFactor,
    skyCss: `linear-gradient(180deg, #${skyTop.toString(16).padStart(6, '0')} 0%, #${skyMid.toString(16).padStart(6, '0')} 58%, #${skyLow.toString(16).padStart(6, '0')} 100%)`,
  };
}
