import { CelestialBody } from '../types';
import { getPlanetRadiusM, PLANETARY_LANDMARKS } from './PlanetaryData';

export interface NearbyLandmark {
  pageId: number;
  title: string;
  lat: number;
  lon: number;
  distM: number;
  bearingDeg: number;
  cardinal: string;
  summary?: string;
  description?: string;
  url?: string;
  thumbnailUrl?: string;
}

export interface WhereAmIResult {
  lat: number;
  lon: number;
  shortPlace: string;
  cityOrRegion: string;
  country: string;
  spokenSummary: string;
  landmarks: NearbyLandmark[];
}

export interface PlaceFactsResult {
  lat: number;
  lon: number;
  areaName: string;
  landmarks: NearbyLandmark[];
}

interface NominatimAddress {
  attraction?: string;
  tourism?: string;
  neighbourhood?: string;
  suburb?: string;
  quarter?: string;
  city_district?: string;
  borough?: string;
  city?: string;
  town?: string;
  village?: string;
  municipality?: string;
  county?: string;
  state?: string;
  region?: string;
  country?: string;
}

interface GeosearchEntry {
  pageid: number;
  title: string;
  lat: number;
  lon: number;
  dist: number;
}

const DRY_PAGE_REGEX =
  /^(List of|Index of|\d{4}\s|Electoral district|Division of|City of .* election|Murder of|Killing of|Death of|Disappearance of|Category:|Template:|Timeline of)/i;

const CACHE_TTL_MS = 3 * 60 * 1000;
const FETCH_TIMEOUT_MS = 5000;
const THREE_RAD = (d: number) => (d * Math.PI) / 180;

export function formatDistance(distM: number): string {
  if (!Number.isFinite(distM) || distM < 0) return '';
  if (distM < 1000) return `${Math.round(distM / 10) * 10} m`;
  return `${(distM / 1000).toFixed(distM < 10000 ? 1 : 0)} km`;
}

export function formatSpokenDistance(distM: number): string {
  if (!Number.isFinite(distM) || distM < 0) return 'nearby';
  if (distM < 40) return 'right below you';
  if (distM < 1000) return `${Math.round(distM / 10) * 10} meters`;
  const km = distM / 1000;
  return km < 10 ? `${km.toFixed(1)} kilometers` : `${Math.round(km)} kilometers`;
}

function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const toRad = Math.PI / 180;
  const dLat = (lat2 - lat1) * toRad;
  const dLon = (lon2 - lon1) * toRad;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function initialBearingDeg(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = Math.PI / 180;
  const phi1 = lat1 * toRad;
  const phi2 = lat2 * toRad;
  const dLon = (lon2 - lon1) * toRad;
  const y = Math.sin(dLon) * Math.cos(phi2);
  const x = Math.cos(phi1) * Math.sin(phi2) - Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLon);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

export function bearingToCardinal(deg: number): string {
  const dirs = [
    'north',
    'northeast',
    'east',
    'southeast',
    'south',
    'southwest',
    'west',
    'northwest'
  ];
  const idx = Math.round((((deg % 360) + 360) % 360) / 45) % 8;
  return dirs[idx];
}

function trimToSentences(text: string, maxSentences = 2, maxChars = 340): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  const sentences = clean.match(/[^.!?]+[.!?]+(?:\s+|$)|[^.!?]+$/g) || [clean];
  let out = '';
  let count = 0;
  for (const s of sentences) {
    const piece = s.trim();
    if (!piece) continue;
    if (count > 0 && out.length + piece.length + 1 > maxChars) break;
    out = out ? `${out} ${piece}` : piece;
    count++;
    if (count >= maxSentences) break;
  }
  if (out.length > maxChars + 40) {
    const cut = out.lastIndexOf(' ', maxChars);
    out = `${out.slice(0, cut > 80 ? cut : maxChars).replace(/[.,;:]+$/, '')}…`;
  }
  return out;
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = FETCH_TIMEOUT_MS): Promise<T | null> {
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: { Accept: 'application/json' }
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

interface CacheEntry<T> {
  timestamp: number;
  data: T;
}

export class PlaceGuideService {
  private geoCache = new Map<string, CacheEntry<{ shortPlace: string; cityOrRegion: string; country: string }>>();
  private wikiNearCache = new Map<string, CacheEntry<NearbyLandmark[]>>();
  private summaryCache = new Map<string, CacheEntry<Partial<NearbyLandmark> | null>>();

  private gridKey(lat: number, lon: number): string {
    // ~150 m grid cache
    return `${(Math.round(lat * 700) / 700).toFixed(4)},${(Math.round(lon * 700) / 700).toFixed(4)}`;
  }

  private async reverseGeocode(
    lat: number,
    lon: number
  ): Promise<{ shortPlace: string; cityOrRegion: string; country: string }> {
    const key = this.gridKey(lat, lon);
    const cached = this.geoCache.get(key);
    if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
      return cached.data;
    }

    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat.toFixed(
      6
    )}&lon=${lon.toFixed(6)}&zoom=15&accept-language=en`;
    const json = await fetchJsonWithTimeout<{ name?: string; display_name?: string; address?: NominatimAddress }>(url);

    let shortPlace = '';
    let cityOrRegion = '';
    let country = '';

    if (json && json.address) {
      const a = json.address;
      const localParts = [
        a.attraction || a.tourism || json.name,
        a.neighbourhood || a.suburb || a.quarter || a.city_district || a.borough
      ].filter((p): p is string => Boolean(p && p.trim()));
      const city = a.city || a.town || a.village || a.municipality || a.county || '';
      const state = a.state || a.region || '';
      country = (a.country || '').trim();

      const seen = new Set<string>();
      const pushUnique = (arr: string[], val: string) => {
        const clean = val.trim();
        if (!clean) return;
        const low = clean.toLowerCase();
        if (seen.has(low)) return;
        seen.add(low);
        arr.push(clean);
      };

      const shortArr: string[] = [];
      for (const lp of localParts) pushUnique(shortArr, lp);
      const regionArr: string[] = [];
      if (city) pushUnique(regionArr, city);
      if (state) pushUnique(regionArr, state);

      shortPlace = shortArr.join(', ');
      cityOrRegion = regionArr.join(', ');
    }

    if (!shortPlace && !cityOrRegion && !country) {
      shortPlace = 'Open water or remote terrain';
      cityOrRegion = `${Math.abs(lat).toFixed(2)}°${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lon).toFixed(2)}°${
        lon >= 0 ? 'E' : 'W'
      }`;
    }

    const result = { shortPlace, cityOrRegion, country };
    this.geoCache.set(key, { timestamp: Date.now(), data: result });
    return result;
  }

  private async runGeosearch(lat: number, lon: number, radiusM: number): Promise<NearbyLandmark[]> {
    const url = `https://en.wikipedia.org/w/api.php?action=query&list=geosearch&gscoord=${lat.toFixed(
      5
    )}|${lon.toFixed(5)}&gsradius=${radiusM}&gslimit=18&format=json&origin=*`;
    const json = await fetchJsonWithTimeout<{ query?: { geosearch?: GeosearchEntry[] } }>(url);
    const items = json?.query?.geosearch ?? [];
    const seen = new Set<string>();
    const out: NearbyLandmark[] = [];

    for (const item of items) {
      const title = (item.title || '').trim();
      if (!title || DRY_PAGE_REGEX.test(title)) continue;
      const low = title.toLowerCase();
      if (seen.has(low)) continue;
      seen.add(low);

      const distM = haversineMeters(lat, lon, item.lat, item.lon);
      const bearingDeg = initialBearingDeg(lat, lon, item.lat, item.lon);
      out.push({
        pageId: item.pageid,
        title,
        lat: item.lat,
        lon: item.lon,
        distM,
        bearingDeg,
        cardinal: bearingToCardinal(bearingDeg)
      });
    }

    out.sort((a, b) => a.distM - b.distM);
    return out;
  }

  private async fetchNearbyWikipedia(lat: number, lon: number): Promise<NearbyLandmark[]> {
    const key = this.gridKey(lat, lon);
    const cached = this.wikiNearCache.get(key);
    if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
      return cached.data.map((lm) => {
        const distM = haversineMeters(lat, lon, lm.lat, lm.lon);
        const bearingDeg = initialBearingDeg(lat, lon, lm.lat, lm.lon);
        return { ...lm, distM, bearingDeg, cardinal: bearingToCardinal(bearingDeg) };
      });
    }

    let list = await this.runGeosearch(lat, lon, 3500);
    if (list.length < 3) {
      list = await this.runGeosearch(lat, lon, 10000);
    }

    this.wikiNearCache.set(key, { timestamp: Date.now(), data: list });
    return list;
  }

  private async fetchWikipediaSummary(title: string): Promise<Partial<NearbyLandmark> | null> {
    const key = title.trim().toLowerCase();
    const cached = this.summaryCache.get(key);
    if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
      return cached.data;
    }

    const encoded = encodeURIComponent(title.trim().replace(/ /g, '_'));
    const url = `https://en.wikipedia.org/api/rest_v1/page/summary/${encoded}`;
    const json = await fetchJsonWithTimeout<{
      type?: string;
      extract?: string;
      description?: string;
      content_urls?: { desktop?: { page?: string } };
      thumbnail?: { source?: string };
    }>(url);

    if (!json || json.type === 'disambiguation' || !json.extract) {
      this.summaryCache.set(key, { timestamp: Date.now(), data: null });
      return null;
    }

    const summary = trimToSentences(json.extract, 3, 360);
    if (!summary) {
      this.summaryCache.set(key, { timestamp: Date.now(), data: null });
      return null;
    }

    const result: Partial<NearbyLandmark> = {
      summary,
      description: json.description?.trim(),
      url: json.content_urls?.desktop?.page,
      thumbnailUrl: json.thumbnail?.source
    };
    this.summaryCache.set(key, { timestamp: Date.now(), data: result });
    return result;
  }

  public async whereAmI(
    lat: number,
    lon: number,
    altitudeM: number,
    headingDeg: number,
    celestialBody: CelestialBody = 'earth'
  ): Promise<WhereAmIResult> {
    if (celestialBody !== 'earth') {
      const nearest = this.getPlanetaryNearby(celestialBody, lat, lon).slice(0, 5);
      const top = nearest[0];
      const worldLabel = celestialBody === 'moon' ? 'the Moon' : 'Mars';
      const altM = Math.max(0, Math.round(altitudeM));
      const facing = bearingToCardinal(headingDeg);
      const spokenSummary = top
        ? `You're above ${top.title} on ${worldLabel} — ${altM} meters up, facing ${facing}. ${formatSpokenDistance(top.distM)} from the site center.`
        : `You're exploring ${worldLabel} — ${altM} meters up, facing ${facing}.`;
      return {
        lat,
        lon,
        shortPlace: top ? top.title : worldLabel,
        cityOrRegion: celestialBody === 'moon' ? 'Luna' : 'Red Planet',
        country: celestialBody === 'moon' ? 'Moon' : 'Mars',
        spokenSummary,
        landmarks: nearest
      };
    }

    const [geo, nearby] = await Promise.all([
      this.reverseGeocode(lat, lon),
      this.fetchNearbyWikipedia(lat, lon)
    ]);

    const placeParts = [geo.shortPlace, geo.cityOrRegion, geo.country].filter(Boolean);
    const placeLine = placeParts.join(', ') || 'an unmapped area';
    const altM = Math.max(0, Math.round(altitudeM));
    const facing = bearingToCardinal(headingDeg);

    let landmarkClause = '';
    const topPins = nearby.slice(0, 5);
    if (topPins.length >= 2) {
      landmarkClause = `, ${formatSpokenDistance(topPins[0].distM)} ${
        topPins[0].distM < 40 ? '' : 'from '
      }${topPins[0].title} and near ${topPins[1].title}`;
    } else if (topPins.length === 1) {
      landmarkClause = `, ${formatSpokenDistance(topPins[0].distM)} ${
        topPins[0].distM < 40 ? '' : 'from '
      }${topPins[0].title}`;
    }

    const spokenSummary = `You're over ${placeLine} — about ${altM} meters up, facing ${facing}${landmarkClause}.`;

    return {
      lat,
      lon,
      shortPlace: geo.shortPlace || geo.cityOrRegion || 'Unknown Location',
      cityOrRegion: geo.cityOrRegion,
      country: geo.country,
      spokenSummary,
      landmarks: topPins
    };
  }

  public async ensureLandmarkSummary(lm: NearbyLandmark): Promise<NearbyLandmark> {
    if (lm.summary) return lm;
    const s = await this.fetchWikipediaSummary(lm.title);
    return s ? { ...lm, ...s } : lm;
  }

  private getPlanetaryNearby(body: 'moon' | 'mars', lat: number, lon: number): NearbyLandmark[] {
    const radiusM = getPlanetRadiusM(body);
    return PLANETARY_LANDMARKS[body]
      .map((lm, idx) => {
        const dLat = THREE_RAD(lm.lat - lat);
        const dLon = THREE_RAD(lm.lon - lon);
        const p1 = THREE_RAD(lat);
        const p2 = THREE_RAD(lm.lat);
        const a =
          Math.sin(dLat / 2) * Math.sin(dLat / 2) +
          Math.cos(p1) * Math.cos(p2) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
        const distM = 2 * radiusM * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
        const brg = initialBearingDeg(lat, lon, lm.lat, lm.lon);
        return {
          pageId: 90000 + idx,
          title: lm.name,
          lat: lm.lat,
          lon: lm.lon,
          distM,
          bearingDeg: brg,
          cardinal: bearingToCardinal(brg),
          summary: lm.summary,
          description: lm.mission ? `${lm.mission}${lm.year ? ` (${lm.year})` : ''}` : lm.category
        };
      })
      .sort((a, b) => a.distM - b.distM);
  }

  public async getInterestingFacts(
    lat: number,
    lon: number,
    celestialBody: CelestialBody = 'earth'
  ): Promise<PlaceFactsResult> {
    if (celestialBody !== 'earth') {
      const landmarks = this.getPlanetaryNearby(celestialBody, lat, lon).slice(0, 6);
      return {
        lat,
        lon,
        areaName: celestialBody === 'moon' ? 'Moon (Luna) — Historic Sites & Craters' : 'Mars — Canyons, Volcanoes & Rovers',
        landmarks
      };
    }

    const [geo, nearby] = await Promise.all([
      this.reverseGeocode(lat, lon),
      this.fetchNearbyWikipedia(lat, lon)
    ]);

    const areaName =
      [geo.shortPlace, geo.cityOrRegion, geo.country].filter(Boolean).join(', ') || 'this area';

    const candidates = nearby.slice(0, 8);
    const summaries = await Promise.all(
      candidates.map((lm) => this.fetchWikipediaSummary(lm.title))
    );

    const enriched: NearbyLandmark[] = [];
    for (let i = 0; i < candidates.length; i++) {
      const s = summaries[i];
      if (!s || !s.summary) continue;
      enriched.push({ ...candidates[i], ...s });
      if (enriched.length >= 6) break;
    }

    // Fallback for remote areas with no geosearch landmarks: summarize the city/region or country!
    if (enriched.length === 0) {
      const fallbackTitles = [
        geo.cityOrRegion.split(',')[0]?.trim(),
        geo.shortPlace.split(',')[0]?.trim(),
        geo.country.trim()
      ].filter((t): t is string => Boolean(t && t.length > 2 && !t.includes('Open water')));

      for (const title of fallbackTitles) {
        const s = await this.fetchWikipediaSummary(title);
        if (s && s.summary) {
          enriched.push({
            pageId: 0,
            title,
            lat,
            lon,
            distM: 0,
            bearingDeg: 0,
            cardinal: 'below',
            ...s
          });
          break;
        }
      }
    }

    return {
      lat,
      lon,
      areaName,
      landmarks: enriched
    };
  }
}
