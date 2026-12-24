export interface BushfireSite {
  name: string;
  lat: number;
  lon: number;
  note?: string;
}

export interface WaterRefillSite {
  name: string;
  lat: number;
  lon: number;
}

/**
 * Curated real-world green bushland, national park & historic Australian bushfire GPS sites.
 * Every coordinate is positioned over treed land / forest — never in open water or harbours.
 */
export const CURATED_BUSHFIRE_SITES: BushfireSite[] = [
  // ==================== GREATER SYDNEY BUSHLAND ====================
  { name: 'Bradleys Head Bush', lat: -33.8510, lon: 151.2442, note: 'Ashton Park Sydney Harbour NP' },
  { name: 'Balls Head Bushland', lat: -33.8468, lon: 151.1956, note: 'Waverton bushland headland' },
  { name: 'Middle Head Bush', lat: -33.8280, lon: 151.2625, note: 'Mosman coastal bushland' },
  { name: 'Dobroyd Head Bush', lat: -33.8118, lon: 151.2718, note: 'Grotto Point / Sydney Harbour NP' },
  { name: 'North Head Sanctuary', lat: -33.8172, lon: 151.2940, note: 'Manly banksia & eucalypt heath' },
  { name: 'Garigal National Park', lat: -33.7795, lon: 151.2265, note: 'Middle Harbour bushland ridge' },
  { name: 'Manly Dam Bushland', lat: -33.7785, lon: 151.2470, note: 'Northern Beaches eucalypt reserve' },
  { name: 'Lane Cove National Park', lat: -33.7885, lon: 151.1475, note: 'Upper Lane Cove River bush' },
  { name: 'Berowra Valley NP', lat: -33.6880, lon: 151.0950, note: 'Hornsby forested valley' },
  { name: 'Ku-ring-gai Chase NP', lat: -33.6550, lon: 151.2080, note: 'Hawkesbury sandstone bushland' },
  { name: 'Royal NP (Audley)', lat: -34.0920, lon: 151.0760, note: 'Historic forested river valley' },
  { name: 'Royal NP (Bundeena)', lat: -34.1045, lon: 151.1240, note: 'Coastal heath & eucalypt ridge' },
  { name: 'Royal NP (Waterfall)', lat: -34.1380, lon: 151.0150, note: 'Southern plateau bushland' },
  { name: 'Heathcote National Park', lat: -34.1220, lon: 150.9780, note: 'Woronora escarpment forest' },
  { name: 'Dharawal National Park', lat: -34.2345, lon: 150.8920, note: 'Illawarra plateau bushland' },

  // ==================== BLUE MOUNTAINS, WOLLEMI & HISTORIC NSW MEGA-FIRES ====================
  { name: 'Gospers Mountain 2019', lat: -33.0906, lon: 150.3703, note: 'Largest single-ignition forest fire in AU' },
  { name: 'Wollemi Wilderness Ridge', lat: -33.0580, lon: 150.4150, note: 'Wollemi National Park' },
  { name: 'Colo River Gorge Bush', lat: -33.1280, lon: 150.4550, note: 'Deep forested sandstone gorge' },
  { name: 'Wollemi Central', lat: -32.8738, lon: 150.4922, note: '2019–20 Black Summer epicentre' },
  { name: 'Putty Road Eucalypt Crest', lat: -32.9850, lon: 150.6480, note: 'Wollemi eastern ridge' },
  { name: 'Yengo National Park', lat: -33.0250, lon: 150.8550, note: 'Rugged Hawkesbury ranges' },
  { name: 'Jamison Valley Bush', lat: -33.7485, lon: 150.3125, note: 'Blue Mountains NP eucalypt floor' },
  { name: 'Narrow Neck Plateau', lat: -33.7580, lon: 150.2890, note: 'Blue Mountains fire-prone spine' },
  { name: 'Mount Solitary Ridge', lat: -33.7735, lon: 150.3360, note: 'Katoomba wilderness ridge' },
  { name: 'Wentworth Falls Bush', lat: -33.7315, lon: 150.3710, note: 'Upper Blue Mountains forest' },
  { name: 'Grose Valley Wilderness', lat: -33.6285, lon: 150.3420, note: 'Blackheath canyon forest' },
  { name: 'Winmalee / Yellow Rock', lat: -33.6725, lon: 150.6189, note: '2013 Linksview Rd fire zone' },
  { name: 'Mount Wilson Forest', lat: -33.5040, lon: 150.3760, note: 'Bells Line of Road bush' },
  { name: 'State Mine Gully 2013', lat: -33.4620, lon: 150.1720, note: 'Lithgow / Newnes Plateau' },
  { name: 'Green Wattle Creek 2019', lat: -34.0000, lon: 150.3500, note: 'Lake Burragorang bushland' },
  { name: 'Nattai National Park', lat: -34.0650, lon: 150.4511, note: 'Wollondilly eucalypt ranges' },

  // ==================== NSW SOUTH COAST, ILLAWARRA, HUNTER, NEWCASTLE, BYRON & SNOWY ====================
  { name: 'Currowan 2019 Fire', lat: -35.5699, lon: 150.0586, note: '499,000 ha South Coast mega-fire' },
  { name: 'Budawang Range', lat: -35.4650, lon: 150.1450, note: 'Morton / Budawang escarpment' },
  { name: 'Morton National Park', lat: -35.2450, lon: 150.2350, note: 'Shoalhaven wilderness forest' },
  { name: 'Conjola Forest', lat: -35.2580, lon: 150.4450, note: 'NSW South Coast timberland' },
  { name: 'Clyde Mountain Bush', lat: -35.5520, lon: 149.9550, note: 'Monga / Kings Hwy escarpment' },
  { name: 'Badja Forest 2019', lat: -36.1500, lon: 149.5000, note: 'Badja Forest Rd complex' },
  { name: 'Deua National Park', lat: -35.9150, lon: 149.7650, note: 'Eurobodalla hinterland bush' },
  { name: 'Mount Keira Escarpment', lat: -34.4025, lon: 150.8445, note: 'Illawarra escarpment forest' },
  { name: 'Stanwell Tops / Garawarra', lat: -34.2185, lon: 150.9890, note: 'Royal NP southern rim' },
  { name: 'Sublime Point Escarpment', lat: -34.2895, lon: 150.9235, note: 'Illawarra coastal range' },
  { name: 'Mount Kembla Bush', lat: -34.4420, lon: 150.8050, note: 'Wollongong western forest' },
  { name: 'Brokenback Range', lat: -32.8095, lon: 151.2585, note: 'Pokolbin western ridge' },
  { name: 'Werakata National Park', lat: -32.8165, lon: 151.4020, note: 'Hunter Valley spotted gum forest' },
  { name: 'Watagans National Park', lat: -33.0050, lon: 151.3950, note: 'Lake Macquarie mountain forest' },
  { name: 'Wollombi Forest', lat: -32.9480, lon: 151.1480, note: 'Lower Hunter eucalypt hills' },
  { name: 'Glenrock Reserve', lat: -32.9595, lon: 151.7245, note: 'Newcastle coastal bushland' },
  { name: 'Blackbutt Reserve Forest', lat: -32.9415, lon: 151.6960, note: 'Newcastle urban forest' },
  { name: 'Sugarloaf Range', lat: -32.8930, lon: 151.5400, note: 'Mount Sugarloaf state reserve' },
  { name: 'Barrington Tops', lat: -32.0250, lon: 151.4850, note: 'Gondwana rainforest & sub-alpine' },
  { name: 'Myall Lakes Bush', lat: -32.4950, lon: 152.3650, note: 'Mid North Coast banksia forest' },
  { name: 'Arakwal Bush', lat: -28.6625, lon: 153.6195, note: 'Byron Bay coastal reserve' },
  { name: 'Broken Head Reserve', lat: -28.7020, lon: 153.6120, note: 'Byron southern rainforest headland' },
  { name: 'Nightcap National Park', lat: -28.5445, lon: 153.2890, note: '2019–20 North Coast fire zone' },
  { name: 'Whian Whian / Minyon', lat: -28.6130, lon: 153.3840, note: 'Byron hinterland forest' },
  { name: 'Wollumbin Forest', lat: -28.3975, lon: 153.2710, note: 'Tweed Caldera bushland' },
  { name: 'Kosciuszko Alpine Bush', lat: -36.4559, lon: 148.2644, note: 'Snowy Mountains fire zone' },
  { name: 'Thredbo Valley Timber', lat: -36.4980, lon: 148.3150, note: 'Snow gum slopes' },
  { name: 'Perisher / Guthega Gums', lat: -36.3980, lon: 148.4050, note: 'High plains timberline' },
  { name: 'Crackenback Range', lat: -36.4580, lon: 148.4520, note: 'Alpine eastern flank' },
  { name: 'Dunns Road / Bago 2020', lat: -35.4000, lon: 148.2000, note: 'Snowy Valleys mega-fire' },
  { name: 'Warrumbungle NP 2013', lat: -31.2887, lon: 149.0100, note: 'Famous 2013 Wambelong fire' },
  { name: 'Pilliga Forest', lat: -30.7250, lon: 149.3550, note: 'Northwest NSW cypress forest' },

  // ==================== OTHER AUSTRALIAN STATES ====================
  { name: 'Dandenong Ranges', lat: -37.8480, lon: 145.3520, note: 'Mountain ash forest' },
  { name: 'Kinglake NP 2009', lat: -37.5320, lon: 145.3450, note: 'Historic Black Saturday region' },
  { name: 'Marysville / Yarra Ranges', lat: -37.5120, lon: 145.7480, note: 'Victorian alpine ash forest' },
  { name: 'Yarra Bend Park Bush', lat: -37.7980, lon: 145.0110, note: 'Melbourne native woodland' },
  { name: 'Studley Park Woods', lat: -37.8015, lon: 145.0045, note: 'Melbourne river bushland' },
  { name: 'Otway Ranges', lat: -38.7550, lon: 143.5550, note: 'Great Ocean Road hinterland' },
  { name: 'Wilsons Promontory Bush', lat: -39.0250, lon: 146.3750, note: 'Gippsland granite bushland' },
  { name: 'Namadgi National Park', lat: -35.5650, lon: 148.9250, note: '2020 Orroral Valley fire' },
  { name: 'Mount Stromlo Forest', lat: -35.3205, lon: 149.0065, note: '2003 Canberra fire pine ridges' },
  { name: 'Black Mountain Reserve', lat: -35.2725, lon: 149.0975, note: 'Canberra nature park bush' },
  { name: 'Tidbinbilla Reserve', lat: -35.4480, lon: 148.9220, note: 'ACT western forest valley' },
  { name: 'Mount Ainslie Bush', lat: -35.2685, lon: 149.1585, note: 'Canberra eucalypt woodland' },
  { name: "D'Aguilar National Park", lat: -27.4350, lon: 152.8750, note: 'Brisbane forested range' },
  { name: 'Lamington National Park', lat: -28.2250, lon: 153.1350, note: '2019 Binna Burra region' },
  { name: 'Springbrook Hinterland', lat: -28.2280, lon: 153.2710, note: 'Gold Coast mountain forest' },
  { name: 'Noosa National Park', lat: -26.3820, lon: 153.1120, note: 'Sunshine Coast headland bush' },
  { name: 'Cleland / Mt Lofty Bush', lat: -34.9740, lon: 138.7080, note: 'Adelaide Hills stringybark' },
  { name: 'Cudlee Creek Hills', lat: -34.8420, lon: 138.8240, note: '2019 Adelaide Hills fire' },
  { name: 'Kings Park Bushland', lat: -31.9615, lon: 115.8325, note: 'Perth native bushland' },
  { name: 'John Forrest NP', lat: -31.8860, lon: 116.0860, note: 'Perth Hills jarrah forest' },
  { name: 'Kunanyi / Mt Wellington', lat: -42.8960, lon: 147.2370, note: 'Hobart bushland mountain' },
  { name: 'Cradle Mountain Bush', lat: -41.6480, lon: 145.9480, note: 'Tasmanian alpine wilderness' },
  { name: 'Litchfield Forest', lat: -13.1450, lon: 130.7950, note: 'Top End savanna woodland' },

  // ==================== UK & INTERNATIONAL WOODED PARKS ====================
  { name: 'Hampstead Heath Woods', lat: 51.5608, lon: -0.1636, note: 'North London woodland' },
  { name: 'Greenwich Park Woods', lat: 51.4769, lon: -0.0005, note: 'Southeast London parkland' },
  { name: 'Richmond Park Woods', lat: 51.4428, lon: -0.2747, note: 'Ancient oak woodland' },
  { name: 'Epping Forest', lat: 51.6550, lon: 0.0450, note: 'East London ancient forest' },
  { name: 'Wimbledon Common Woods', lat: 51.4345, lon: -0.2360, note: 'Southwest London heath & woods' },
  { name: 'Stanmer Park Woods', lat: 50.8715, lon: -0.1025, note: 'Brighton beech woodland' },
  { name: 'Marin Headlands', lat: 37.8270, lon: -122.4995, note: 'Golden Gate coastal scrub' },
  { name: 'Presidio Cypress Forest', lat: 37.7989, lon: -122.4662, note: 'San Francisco urban forest' },
  { name: 'Golden Gate Park Woods', lat: 37.7694, lon: -122.4862, note: 'West SF eucalyptus grove' },
  { name: 'Angel Island Bush', lat: 37.8609, lon: -122.4326, note: 'SF Bay wooded slopes' },
  { name: 'Central Park North Woods', lat: 40.7968, lon: -73.9555, note: 'Manhattan woodland' },
  { name: 'Inwood Hill Forest', lat: 40.8677, lon: -73.9258, note: 'Upper Manhattan old growth' },
  { name: 'Palisades Forest', lat: 40.8555, lon: -73.9630, note: 'Hudson River wooded cliffs' },
  { name: 'Meiji Jingu Forest', lat: 35.6764, lon: 139.6993, note: 'Tokyo sacred evergreen forest' },
  { name: 'Mount Takao Forest', lat: 35.6251, lon: 139.2437, note: 'Western Tokyo cedar mountain' }
];

/**
 * Curated open-water scoop points placed deliberately IN water near popular locations.
 */
export const CURATED_WATER_REFILL_SITES: WaterRefillSite[] = [
  { name: 'Athol Bay Water Scoop', lat: -33.8545, lon: 151.2335 },
  { name: 'Manly Dam Scoop', lat: -33.7845, lon: 151.2465 },
  { name: 'Wentworth Falls Lake', lat: -33.7025, lon: 150.3715 },
  { name: 'Lake Burragorang', lat: -33.9450, lon: 150.4550 },
  { name: 'Lake Burley Griffin', lat: -35.2950, lon: 149.1200 },
  { name: 'Port Hacking Scoop', lat: -34.0750, lon: 151.1250 },
  { name: 'Clyde River Scoop', lat: -35.7100, lon: 150.1850 },
  { name: 'River Thames Scoop', lat: 51.5050, lon: -0.0950 },
  { name: 'SF Bay Water Scoop', lat: 37.8120, lon: -122.4550 }
];

const EARTH_RADIUS_KM = 6371;

export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const p1 = (lat1 * Math.PI) / 180;
  const p2 = (lat2 * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(p1) * Math.cos(p2) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * EARTH_RADIUS_KM * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
}

export function selectCuratedFireSites(
  originLat: number,
  originLon: number,
  waveNumber: number,
  count = 5,
  maxKm = 22
): BushfireSite[] {
  const nearby = CURATED_BUSHFIRE_SITES.map((site) => ({
    site,
    distKm: haversineKm(originLat, originLon, site.lat, site.lon)
  }))
    .filter((entry) => entry.distKm >= 0.45 && entry.distKm <= maxKm)
    .sort((a, b) => a.distKm - b.distKm);

  if (nearby.length === 0) return [];
  if (nearby.length <= count) return nearby.map((e) => e.site);

  // Rotate starting offset on Wave 2+ so fresh nearby parks/ridges ignite
  const maxStart = nearby.length - count;
  const startIdx = ((waveNumber - 1) * count) % (maxStart + 1);
  const picked: BushfireSite[] = [];
  for (let i = 0; i < count; i++) {
    picked.push(nearby[(startIdx + i) % nearby.length].site);
  }
  return picked;
}

export function pickNearestRefillSite(
  originLat: number,
  originLon: number,
  maxKm = 18
): WaterRefillSite | null {
  let best: WaterRefillSite | null = null;
  let bestDist = maxKm;
  for (const s of CURATED_WATER_REFILL_SITES) {
    const d = haversineKm(originLat, originLon, s.lat, s.lon);
    if (d < bestDist) {
      bestDist = d;
      best = s;
    }
  }
  return best;
}

interface OverpassElement {
  tags?: { name?: string };
  center?: { lat?: number; lon?: number };
  lat?: number;
  lon?: number;
}

/**
 * Live OpenStreetMap Overpass lookup for real forested areas, woods, heath & nature reserves
 * anywhere on Earth — ensures Bushfire Season stays on green treed land even in random towns!
 */
export async function fetchNearbyForestSites(
  originLat: number,
  originLon: number,
  limit = 10
): Promise<BushfireSite[]> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 5000);
  try {
    const query = `[out:json][timeout:4];(
way["natural"="wood"](around:9500,${originLat.toFixed(4)},${originLon.toFixed(4)});
way["landuse"="forest"](around:9500,${originLat.toFixed(4)},${originLon.toFixed(4)});
way["leisure"="nature_reserve"](around:9500,${originLat.toFixed(4)},${originLon.toFixed(4)});
way["natural"="heath"](around:9500,${originLat.toFixed(4)},${originLon.toFixed(4)});
);out center 24;`;

    const res = await fetch('https://overpass-api.de/api/interpreter', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `data=${encodeURIComponent(query)}`,
      signal: controller.signal
    });
    if (!res.ok) return [];
    const json = (await res.json()) as { elements?: OverpassElement[] };
    const elems = Array.isArray(json.elements) ? json.elements : [];

    const seenNames = new Set<string>();
    const results: Array<{ site: BushfireSite; distKm: number }> = [];
    for (const el of elems) {
      const lat = el.center?.lat ?? el.lat;
      const lon = el.center?.lon ?? el.lon;
      if (typeof lat !== 'number' || typeof lon !== 'number') continue;
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      const distKm = haversineKm(originLat, originLon, lat, lon);
      if (distKm < 0.45 || distKm > 12) continue;

      const rawName = (el.tags?.name || '').trim();
      const name = rawName || `Bushland Sector ${results.length + 1}`;
      const key = rawName.toLowerCase();
      if (rawName && seenNames.has(key)) continue;
      if (rawName) seenNames.add(key);

      // Avoid clustering two fires right on top of each other (< 450 m apart)
      const tooClose = results.some((r) => haversineKm(r.site.lat, r.site.lon, lat, lon) < 0.45);
      if (tooClose) continue;

      results.push({ site: { name, lat, lon }, distKm });
    }

    // Prefer named reserves/forests, then closest distance
    results.sort((a, b) => {
      const aNamed = a.site.name.startsWith('Bushland Sector') ? 1 : 0;
      const bNamed = b.site.name.startsWith('Bushland Sector') ? 1 : 0;
      if (aNamed !== bNamed) return aNamed - bNamed;
      return a.distKm - b.distKm;
    });
    return results.slice(0, limit).map((r) => r.site);
  } catch {
    return [];
  } finally {
    window.clearTimeout(timeout);
  }
}
