import * as THREE from 'three';
import { LightingMode, LiveWeatherState, WeatherMode } from '../types';

export interface SolarState {
  sunDir: THREE.Vector3;
  moonDir: THREE.Vector3;
  elevationDeg: number;
  azimuthDeg: number;
  localHour: number;       // 0..24 local solar hour at location
  timeLabel: string;       // e.g. "12:35"
  phaseLabel: string;      // "Daylight", "Golden Hour", "Night", etc.
  nightFactor: number;     // 0 = full day, 1 = full night
  sunsetFactor: number;    // 0..1 warm horizon peak around sunrise/sunset
  gmstRad: number;         // Greenwich Mean Sidereal Time (radians)
  observerLatDeg: number;  // Observer latitude (degrees)
  observerLonDeg: number;  // Observer longitude (degrees)
}

export function formatHourLabel(hour: number): string {
  const wrapped = ((hour % 24) + 24) % 24;
  const h = Math.floor(wrapped);
  const m = Math.floor((wrapped - h) * 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/**
 * Computes realistic astronomical sun & moon vectors for any latitude/longitude and
 * lighting mode (including true real-time solar position when lightingMode === 'live').
 * Scene coordinates match our compass: -Z = North, +X = East, +Y = Up.
 */
export function computeSolarState(
  latDeg: number,
  lonDeg: number,
  mode: LightingMode,
  customHour: number,
  now: Date = new Date()
): SolarState {
  // Day of year (1..365)
  const startOfYear = Date.UTC(now.getUTCFullYear(), 0, 0);
  const doy = Math.max(1, Math.min(365, Math.floor((now.getTime() - startOfYear) / 86400000)));

  // Solar declination angle (radians)
  const declRad = THREE.MathUtils.degToRad(23.44 * Math.sin(((2 * Math.PI) / 365) * (284 + doy)));
  const latRad = THREE.MathUtils.degToRad(THREE.MathUtils.clamp(latDeg, -85, 85));

  // Compute exact astronomical half-day length for this latitude & season so Sunrise / Golden Hour
  // ALWAYS place the sun right at the glowing horizon (even in Winter Solstice / Southern Hemisphere!)
  const cosH0 = THREE.MathUtils.clamp(-Math.tan(latRad) * Math.tan(declRad), -0.92, 0.92);
  const halfDayHours = THREE.MathUtils.radToDeg(Math.acos(cosH0)) / 15;
  const sunriseHour = 12 - halfDayHours;
  const sunsetHour = 12 + halfDayHours;

  // Local solar hour (0..24)
  let localHour: number;
  if (mode === 'live') {
    const utcHours =
      now.getUTCHours() + now.getUTCMinutes() / 60 + now.getUTCSeconds() / 3600;
    // Equation of time (minutes -> hours)
    const b = ((2 * Math.PI) / 365) * (doy - 81);
    const eqTimeHours = (9.87 * Math.sin(2 * b) - 7.53 * Math.cos(b) - 1.5 * Math.sin(b)) / 60;
    localHour = (((utcHours + lonDeg / 15 + eqTimeHours) % 24) + 24) % 24;
  } else if (mode === 'sunrise') {
    localHour = sunriseHour + 0.35;
  } else if (mode === 'day') {
    localHour = 12.6;
  } else if (mode === 'golden') {
    localHour = sunsetHour - 0.42;
  } else if (mode === 'night') {
    localHour = 22.5;
  } else {
    localHour = ((customHour % 24) + 24) % 24;
  }

  // Hour angle H: 0 at solar noon, negative in morning (East), positive in afternoon (West)
  const hourAngleRad = THREE.MathUtils.degToRad((localHour - 12) * 15);

  const sinElev =
    Math.sin(latRad) * Math.sin(declRad) +
    Math.cos(latRad) * Math.cos(declRad) * Math.cos(hourAngleRad);
  const elevRad = Math.asin(THREE.MathUtils.clamp(sinElev, -1, 1));
  const elevationDeg = THREE.MathUtils.radToDeg(elevRad);

  // Solar azimuth from North clockwise (0° = N, 90° = E, 180° = S, 270° = W)
  const cosElev = Math.max(0.0001, Math.cos(elevRad));
  const cosAz = THREE.MathUtils.clamp(
    (Math.sin(declRad) - Math.sin(elevRad) * Math.sin(latRad)) / (cosElev * Math.max(0.0001, Math.cos(latRad))),
    -1,
    1
  );
  let azRad = Math.acos(cosAz);
  if (Math.sin(hourAngleRad) > 0) {
    azRad = Math.PI * 2 - azRad;
  }
  const azimuthDeg = THREE.MathUtils.radToDeg(azRad);

  // Convert (elevation, azimuth from North) to Three.js world vector (-Z = North, +X = East, +Y = Up)
  const sunDir = new THREE.Vector3(
    Math.cos(elevRad) * Math.sin(azRad),
    Math.sin(elevRad),
    -Math.cos(elevRad) * Math.cos(azRad)
  ).normalize();

  // Moon rides cleanly opposite the sun, gently elevated so night scenes have natural moonlight!
  const moonElev = Math.max(0.32, Math.abs(Math.sin(elevRad)) * 0.72 + 0.18);
  const moonAz = azRad + Math.PI * 0.85;
  const moonDir = new THREE.Vector3(
    Math.cos(moonElev) * Math.sin(moonAz),
    Math.sin(moonElev),
    -Math.cos(moonElev) * Math.cos(moonAz)
  ).normalize();

  // Smooth lighting regime blend weights
  const nightFactor = 1 - THREE.MathUtils.smoothstep(elevationDeg, -10, 6);
  const sunsetFactor =
    THREE.MathUtils.smoothstep(elevationDeg, -8, 1.5) *
    (1 - THREE.MathUtils.smoothstep(elevationDeg, 4, 22));

  let phaseLabel: string;
  if (elevationDeg < -8) phaseLabel = 'Night';
  else if (elevationDeg < -1) phaseLabel = localHour < 12 ? 'Dawn' : 'Twilight';
  else if (elevationDeg < 10) phaseLabel = localHour < 12 ? 'Sunrise' : 'Golden Hour';
  else if (elevationDeg < 22 && (localHour < 10.5 || localHour > 15.5)) {
    phaseLabel = localHour < 12 ? 'Morning' : 'Late Afternoon';
  } else {
    phaseLabel = 'Daylight';
  }

  // Greenwich Mean Sidereal Time (GMST) for astronomically accurate star positions
  let effUtcMs: number;
  if (mode === 'live') {
    effUtcMs = now.getTime();
  } else {
    const utcDayStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    const effUtcHours = localHour - lonDeg / 15;
    effUtcMs = utcDayStart + effUtcHours * 3600000;
  }
  const jd = effUtcMs / 86400000 + 2440587.5;
  const d = jd - 2451545.0;
  const gmstDeg = ((280.46061837 + 360.98564736629 * d) % 360 + 360) % 360;
  const gmstRad = THREE.MathUtils.degToRad(gmstDeg);

  return {
    sunDir,
    moonDir,
    elevationDeg,
    azimuthDeg,
    localHour,
    timeLabel: formatHourLabel(localHour),
    phaseLabel,
    nightFactor,
    sunsetFactor,
    gmstRad,
    observerLatDeg: latDeg,
    observerLonDeg: lonDeg
  };
}

/**
 * Preset weather profiles for instant manual selection or fallback.
 */
export function getPresetWeather(mode: WeatherMode): LiveWeatherState {
  const condition: Exclude<WeatherMode, 'live'> = mode === 'live' ? 'partly_cloudy' : mode;
  switch (condition) {
    case 'clear':
      return {
        mode,
        condition: 'clear',
        label: 'Fine & Clear',
        cloudCover: 0.12,
        rainIntensity: 0,
        fogDensity: 0.0000035,
        windSpeedMps: 2.2,
        windDirDeg: 270,
        turbulence: 0.05,
        hasLightning: false,
        tempC: null,
        isLive: false
      };
    case 'partly_cloudy':
      return {
        mode,
        condition: 'partly_cloudy',
        label: 'Partly Cloudy',
        cloudCover: 0.48,
        rainIntensity: 0,
        fogDensity: 0.0000055,
        windSpeedMps: 4.5,
        windDirDeg: 245,
        turbulence: 0.16,
        hasLightning: false,
        tempC: null,
        isLive: false
      };
    case 'overcast':
      return {
        mode,
        condition: 'overcast',
        label: 'Overcast',
        cloudCover: 0.88,
        rainIntensity: 0,
        fogDensity: 0.000022,
        windSpeedMps: 7.5,
        windDirDeg: 220,
        turbulence: 0.34,
        hasLightning: false,
        tempC: null,
        isLive: false
      };
    case 'rain':
      return {
        mode,
        condition: 'rain',
        label: 'Rain Showers',
        cloudCover: 0.94,
        rainIntensity: 0.65,
        fogDensity: 0.000065,
        windSpeedMps: 9.5,
        windDirDeg: 210,
        turbulence: 0.52,
        hasLightning: false,
        tempC: null,
        isLive: false
      };
    case 'storm':
      return {
        mode,
        condition: 'storm',
        label: 'Thunderstorm',
        cloudCover: 1.0,
        rainIntensity: 1.0,
        fogDensity: 0.000105,
        windSpeedMps: 15.0,
        windDirDeg: 195,
        turbulence: 0.88,
        hasLightning: true,
        tempC: null,
        isLive: false
      };
  }
}

interface WeatherCacheEntry {
  fetchedAt: number;
  state: LiveWeatherState;
}
const weatherCache = new Map<string, WeatherCacheEntry>();

function decodeWmoCode(code: number): { condition: Exclude<WeatherMode, 'live'>; label: string } {
  if (code === 0) return { condition: 'clear', label: 'Clear Sky' };
  if (code === 1) return { condition: 'clear', label: 'Mostly Clear' };
  if (code === 2) return { condition: 'partly_cloudy', label: 'Partly Cloudy' };
  if (code === 3) return { condition: 'overcast', label: 'Overcast' };
  if (code === 45 || code === 48) return { condition: 'overcast', label: 'Foggy' };
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) {
    return { condition: 'rain', label: code >= 63 || code >= 81 ? 'Heavy Rain' : 'Light Rain' };
  }
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) {
    return { condition: 'rain', label: 'Snow Showers' };
  }
  if (code >= 95) return { condition: 'storm', label: 'Thunderstorm' };
  return { condition: 'partly_cloudy', label: 'Fair Weather' };
}

/**
 * Fetches live real-time weather at (lat, lon) via the free, keyless Open-Meteo API.
 * Cached for 10 minutes per rounded coordinate; cleanly falls back on offline/timeout.
 */
export async function fetchLiveWeather(lat: number, lon: number): Promise<LiveWeatherState> {
  const key = `${lat.toFixed(2)},${lon.toFixed(2)}`;
  const cached = weatherCache.get(key);
  if (cached && Date.now() - cached.fetchedAt < 10 * 60 * 1000) {
    return cached.state;
  }

  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 4500);
  try {
    const url =
      `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}` +
      `&current=temperature_2m,weather_code,cloud_cover,precipitation,wind_speed_10m,wind_direction_10m&wind_speed_unit=ms`;
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = (await res.json()) as {
      current?: {
        temperature_2m?: number;
        weather_code?: number;
        cloud_cover?: number;
        precipitation?: number;
        wind_speed_10m?: number;
        wind_direction_10m?: number;
      };
    };
    const cur = json.current;
    if (!cur) throw new Error('Missing current weather payload');

    const wmo = cur.weather_code ?? 2;
    const decoded = decodeWmoCode(wmo);
    const base = getPresetWeather(decoded.condition);
    const precipMm = cur.precipitation ?? 0;
    const rawCloud =
      typeof cur.cloud_cover === 'number'
        ? THREE.MathUtils.clamp(cur.cloud_cover / 100, 0.08, 1.0)
        : base.cloudCover;
    // Open-Meteo often reports drizzle/rain codes with low % cloud_cover; keep rainy skies authentically overcast!
    const cloudCover =
      decoded.condition === 'storm'
        ? Math.max(rawCloud, 0.96)
        : decoded.condition === 'rain' || precipMm > 0
        ? Math.max(rawCloud, 0.86)
        : decoded.condition === 'overcast'
        ? Math.max(rawCloud, 0.82)
        : rawCloud;
    const rainIntensity =
      decoded.condition === 'storm'
        ? 1.0
        : decoded.condition === 'rain'
        ? THREE.MathUtils.clamp(0.45 + precipMm * 0.14, 0.45, 1.0)
        : precipMm > 0.1
        ? THREE.MathUtils.clamp(precipMm * 0.25, 0.2, 0.8)
        : 0;
    const windSpeedMps = THREE.MathUtils.clamp(cur.wind_speed_10m ?? base.windSpeedMps, 0, 26);
    const windDirDeg = cur.wind_direction_10m ?? base.windDirDeg;
    const isFoggy = wmo === 45 || wmo === 48;

    const liveState: LiveWeatherState = {
      mode: 'live',
      condition: decoded.condition,
      label: decoded.label,
      cloudCover,
      rainIntensity,
      fogDensity: isFoggy
        ? 0.00014
        : THREE.MathUtils.lerp(base.fogDensity * 0.85, base.fogDensity * 1.15, cloudCover),
      windSpeedMps,
      windDirDeg,
      turbulence: THREE.MathUtils.clamp(
        base.turbulence + Math.max(0, (windSpeedMps - 6) * 0.03),
        0.04,
        0.95
      ),
      hasLightning: decoded.condition === 'storm',
      tempC: typeof cur.temperature_2m === 'number' ? Math.round(cur.temperature_2m) : null,
      isLive: true
    };
    weatherCache.set(key, { fetchedAt: Date.now(), state: liveState });
    return liveState;
  } catch {
    return {
      ...getPresetWeather('partly_cloudy'),
      mode: 'live',
      label: 'Partly Cloudy (Offline Fallback)',
      isLive: false
    };
  } finally {
    window.clearTimeout(timeout);
  }
}
