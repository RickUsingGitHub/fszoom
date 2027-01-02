import { CelestialBody, LightingMode, WeatherMode } from '../types';
import { PLANETARY_PATHWAYS } from './PlanetaryData';

export interface PathwayWaypoint {
  lat: number;
  lon: number;
  elevM: number;
  label?: string;
  /** Optional per-waypoint target height above ground (AGL, meters). Omit to inherit route defaultAglM. */
  aglM?: number;
}

function sanitizeWaypointAgl(v: unknown): number | undefined {
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n) || n <= 0) return undefined;
  return Math.min(5000, Math.max(20, Math.round(n)));
}

export type PathwayGroup =
  | 'My Saved Pathways'
  | 'Australia & NZ'
  | 'Asia & Silk Road'
  | 'Europe'
  | 'Americas & Africa'
  | 'Solar System';

export interface FamousPathway {
  id: string;
  name: string;
  country: string;
  group: PathwayGroup;
  body?: CelestialBody;
  description: string;
  defaultSpeedKmh: number;
  defaultAglM: number;
  baseElevationM: number;
  waypoints: PathwayWaypoint[];
  isCustom?: boolean;
  recommendedWeather?: WeatherMode;
  recommendedLighting?: LightingMode;
  recommendedHour?: number;
  atmosphereTag?: string;
}

export const CUSTOM_PATHWAYS_STORAGE_KEY = 'fszoom_custom_pathways_v1';

export const PATHWAY_GROUPS: PathwayGroup[] = [
  'Australia & NZ',
  'Asia & Silk Road',
  'Europe',
  'Americas & Africa',
  'Solar System'
];

/**
 * 21 curated real-world scenic flight pathways with authentic GPS coordinates & ground elevations.
 */
export const FAMOUS_PATHWAYS: FamousPathway[] = [
  // ==================== AUSTRALIA & NEW ZEALAND ====================
  {
    id: 'great_ocean_road',
    name: 'Great Ocean Road (Torquay → Allansford)',
    country: 'VIC, Australia',
    group: 'Australia & NZ',
    description:
      'Low coastal tracking past Bells Beach, Lorne, Apollo Bay & the Twelve Apostles where the shoreline guides your wing.',
    defaultSpeedKmh: 220,
    defaultAglM: 180,
    baseElevationM: 25,
    recommendedWeather: 'partly_cloudy',
    recommendedLighting: 'golden',
    recommendedHour: 17.25,
    atmosphereTag: 'Golden Coastal Surf',
    waypoints: [
      { lat: -38.3320, lon: 144.3256, elevM: 20, label: 'Torquay' },
      { lat: -38.3688, lon: 144.2845, elevM: 32, label: 'Bells Beach' },
      { lat: -38.4090, lon: 144.1850, elevM: 28, label: 'Anglesea' },
      { lat: -38.4685, lon: 144.1045, elevM: 42, label: 'Aireys Inlet' },
      { lat: -38.5405, lon: 143.9785, elevM: 35, label: 'Lorne' },
      { lat: -38.6815, lon: 143.8220, elevM: 40, label: 'Wye River' },
      { lat: -38.7568, lon: 143.6710, elevM: 18, label: 'Apollo Bay' },
      { lat: -38.8560, lon: 143.5120, elevM: 88, label: 'Cape Otway' },
      { lat: -38.6650, lon: 143.1120, elevM: 46, label: 'Gibson Steps' },
      { lat: -38.6659, lon: 143.1049, elevM: 42, label: 'Twelve Apostles' },
      { lat: -38.6455, lon: 143.0685, elevM: 40, label: 'Loch Ard Gorge' },
      { lat: -38.6225, lon: 142.9310, elevM: 36, label: 'London Bridge' },
      { lat: -38.5810, lon: 142.8285, elevM: 34, label: 'Bay of Islands' },
      { lat: -38.3845, lon: 142.5920, elevM: 52, label: 'Allansford' }
    ]
  },
  {
    id: 'grose_valley',
    name: 'Grose Valley (Blue Mountains)',
    country: 'NSW, Australia',
    group: 'Australia & NZ',
    description:
      'Drop past the Three Sisters & hug the sandstone amphitheater cliffs above Blue Gum Forest.',
    defaultSpeedKmh: 165,
    defaultAglM: 200,
    baseElevationM: 920,
    recommendedWeather: 'partly_cloudy',
    recommendedLighting: 'custom',
    recommendedHour: 9.5,
    atmosphereTag: 'Blue Mountains Morning Mist',
    waypoints: [
      { lat: -33.7320, lon: 150.3120, elevM: 940, label: 'Three Sisters' },
      { lat: -33.7290, lon: 150.3010, elevM: 910, label: 'Katoomba Falls' },
      { lat: -33.6660, lon: 150.3130, elevM: 920, label: 'Govetts Leap' },
      { lat: -33.6190, lon: 150.3400, elevM: 880, label: "Perry's Lookdown" },
      { lat: -33.6145, lon: 150.3710, elevM: 320, label: 'Blue Gum Forest' },
      { lat: -33.5910, lon: 150.3835, elevM: 840, label: 'Mount Banks' },
      { lat: -33.5040, lon: 150.2890, elevM: 980, label: 'Bell Ridge' }
    ]
  },
  {
    id: 'sydney_harbour',
    name: 'Sydney Harbour & Heads',
    country: 'NSW, Australia',
    group: 'Australia & NZ',
    description:
      'A compact iconic hop linking the Harbour Bridge, Opera House & North Head cliffs out to the Tasman Sea.',
    defaultSpeedKmh: 165,
    defaultAglM: 170,
    baseElevationM: 12,
    recommendedWeather: 'clear',
    recommendedLighting: 'custom',
    recommendedHour: 16.0,
    atmosphereTag: 'Sparkling Harbour Afternoon',
    waypoints: [
      { lat: -33.8470, lon: 151.1715, elevM: 8, label: 'Cockatoo Island' },
      { lat: -33.8468, lon: 151.1956, elevM: 18, label: 'Balls Head' },
      { lat: -33.8523, lon: 151.2108, elevM: 12, label: 'Harbour Bridge' },
      { lat: -33.8568, lon: 151.2153, elevM: 10, label: 'Opera House' },
      { lat: -33.8510, lon: 151.2442, elevM: 22, label: 'Bradleys Head' },
      { lat: -33.8280, lon: 151.2625, elevM: 30, label: 'Middle Head' },
      { lat: -33.8330, lon: 151.2810, elevM: 58, label: 'South Head' },
      { lat: -33.8172, lon: 151.2940, elevM: 76, label: 'North Head' }
    ]
  },
  {
    id: 'overland_track',
    name: 'Overland Track',
    country: 'Tasmania, Australia',
    group: 'Australia & NZ',
    description:
      'Trace dolerite spires, alpine tarns, Cradle Mountain & Mount Ossa down to Lake St Clair.',
    defaultSpeedKmh: 175,
    defaultAglM: 220,
    baseElevationM: 940,
    recommendedWeather: 'partly_cloudy',
    recommendedLighting: 'custom',
    recommendedHour: 10.5,
    atmosphereTag: 'Crisp Alpine Peaks',
    waypoints: [
      { lat: -41.6535, lon: 145.9615, elevM: 934, label: 'Dove Lake' },
      { lat: -41.6845, lon: 145.9510, elevM: 1480, label: 'Cradle Mountain' },
      { lat: -41.7245, lon: 145.9220, elevM: 1490, label: 'Barn Bluff' },
      { lat: -41.8050, lon: 146.0110, elevM: 1050, label: 'Lake Will' },
      { lat: -41.8325, lon: 146.0385, elevM: 900, label: 'Pelion Plains' },
      { lat: -41.8710, lon: 146.0335, elevM: 1580, label: 'Mount Ossa' },
      { lat: -41.9885, lon: 146.0910, elevM: 790, label: 'Narcissus Valley' },
      { lat: -42.1165, lon: 146.1700, elevM: 737, label: 'Lake St Clair' }
    ]
  },
  {
    id: 'milford_track',
    name: 'Milford Track',
    country: 'Fiordland, New Zealand',
    group: 'Australia & NZ',
    description:
      'Carve between sheer glacial granite walls & hanging waterfalls all the way to Milford Sound.',
    defaultSpeedKmh: 175,
    defaultAglM: 220,
    baseElevationM: 280,
    recommendedWeather: 'partly_cloudy',
    recommendedLighting: 'custom',
    recommendedHour: 9.25,
    atmosphereTag: 'Fiordland Waterfall Light',
    waypoints: [
      { lat: -44.9185, lon: 167.9265, elevM: 205, label: 'Glade Wharf' },
      { lat: -44.8485, lon: 167.8685, elevM: 320, label: 'Clinton Canyon' },
      { lat: -44.8015, lon: 167.7720, elevM: 1154, label: 'Mackinnon Pass' },
      { lat: -44.7995, lon: 167.7310, elevM: 580, label: 'Sutherland Falls' },
      { lat: -44.7485, lon: 167.8320, elevM: 180, label: 'Arthur Valley' },
      { lat: -44.6720, lon: 167.9250, elevM: 15, label: 'Milford Sound' },
      { lat: -44.6330, lon: 167.8565, elevM: 10, label: 'Mitre Peak' }
    ]
  },
  {
    id: 'mount_cook',
    name: 'Aoraki / Mount Cook & Tasman Glacier',
    country: 'Canterbury, New Zealand',
    group: 'Australia & NZ',
    description:
      'Track up braided glacial rivers & the Tasman Glacier moraine corridor toward Aoraki.',
    defaultSpeedKmh: 190,
    defaultAglM: 260,
    baseElevationM: 760,
    recommendedWeather: 'clear',
    recommendedLighting: 'custom',
    recommendedHour: 10.0,
    atmosphereTag: 'Glacial Alpine Clear',
    waypoints: [
      { lat: -44.0885, lon: 170.1680, elevM: 520, label: 'Lake Pukaki' },
      { lat: -43.9080, lon: 170.1285, elevM: 560, label: 'Glentanner' },
      { lat: -43.7365, lon: 170.0970, elevM: 760, label: 'Mt Cook Village' },
      { lat: -43.7025, lon: 170.1455, elevM: 720, label: 'Tasman Lake' },
      { lat: -43.6215, lon: 170.2015, elevM: 1180, label: 'Tasman Glacier' },
      { lat: -43.5950, lon: 170.1420, elevM: 3200, label: 'Aoraki / Mt Cook' }
    ]
  },

  // ==================== ASIA, PACIFIC & SILK ROAD ====================
  {
    id: 'great_wall',
    name: 'Great Wall of China',
    country: 'Northern China',
    group: 'Asia & Silk Road',
    description:
      'Follow the stone ribbon & watchtowers snaking across jagged mountain ridges from Badaling to Simatai.',
    defaultSpeedKmh: 195,
    defaultAglM: 170,
    baseElevationM: 640,
    recommendedWeather: 'partly_cloudy',
    recommendedLighting: 'golden',
    recommendedHour: 17.0,
    atmosphereTag: 'Golden Ridge Watchtowers',
    waypoints: [
      { lat: 40.3540, lon: 116.0170, elevM: 640, label: 'Badaling' },
      { lat: 40.3885, lon: 116.2560, elevM: 560, label: 'Huanghuacheng' },
      { lat: 40.4319, lon: 116.5704, elevM: 540, label: 'Mutianyu' },
      { lat: 40.4515, lon: 116.5190, elevM: 720, label: 'Jiankou' },
      { lat: 40.6925, lon: 117.1635, elevM: 480, label: 'Gubeikou' },
      { lat: 40.6775, lon: 117.2430, elevM: 620, label: 'Jinshanling' },
      { lat: 40.6545, lon: 117.2775, elevM: 690, label: 'Simatai' }
    ]
  },
  {
    id: 'silk_road',
    name: 'The Silk Road (Hexi Corridor)',
    country: 'Gansu, China',
    group: 'Asia & Silk Road',
    description:
      'Ancient oasis caravan highway linking Mogao Caves, Dunhuang dunes, Yumen Pass & Jiayuguan Fort.',
    defaultSpeedKmh: 380,
    defaultAglM: 320,
    baseElevationM: 1140,
    recommendedWeather: 'clear',
    recommendedLighting: 'golden',
    recommendedHour: 17.5,
    atmosphereTag: 'Desert Oasis Sunset',
    waypoints: [
      { lat: 40.0359, lon: 94.8020, elevM: 1210, label: 'Mogao Caves' },
      { lat: 40.0885, lon: 94.6695, elevM: 1150, label: 'Crescent Lake' },
      { lat: 39.9465, lon: 94.0600, elevM: 1180, label: 'Yangguan Pass' },
      { lat: 40.3540, lon: 93.8610, elevM: 1120, label: 'Yumen Pass' },
      { lat: 40.2895, lon: 95.7785, elevM: 1280, label: 'Guazhou Oasis' },
      { lat: 40.0420, lon: 97.0435, elevM: 1450, label: 'Yumen City' },
      { lat: 39.8015, lon: 98.2170, elevM: 1710, label: 'Jiayuguan Fort' }
    ]
  },
  {
    id: 'kokoda',
    name: 'Kokoda Track',
    country: 'Papua New Guinea',
    group: 'Asia & Silk Road',
    description:
      'Tight roller-coaster jungle corridor threading the steep saddles of the Owen Stanley Range.',
    defaultSpeedKmh: 165,
    defaultAglM: 210,
    baseElevationM: 900,
    recommendedWeather: 'partly_cloudy',
    recommendedLighting: 'custom',
    recommendedHour: 8.25,
    atmosphereTag: 'Jungle Morning Deck',
    waypoints: [
      { lat: -9.3545, lon: 147.4660, elevM: 640, label: "Owers' Corner" },
      { lat: -9.3350, lon: 147.4980, elevM: 880, label: 'Ioribaiwa Ridge' },
      { lat: -9.2100, lon: 147.6285, elevM: 1320, label: 'Efogi' },
      { lat: -9.1765, lon: 147.6580, elevM: 1580, label: 'Brigade Hill' },
      { lat: -9.0620, lon: 147.7210, elevM: 2190, label: 'Mount Bellamy' },
      { lat: -8.9950, lon: 147.7420, elevM: 1260, label: 'Isurava' },
      { lat: -8.8765, lon: 147.7375, elevM: 380, label: 'Kokoda' }
    ]
  },
  {
    id: 'mount_fuji',
    name: 'Mount Fuji Circuit',
    country: 'Honshu, Japan',
    group: 'Asia & Silk Road',
    description:
      'Orbit from the Fuji Five Lakes past the volcanic summit silhouette & sweep out to Suruga Bay.',
    defaultSpeedKmh: 210,
    defaultAglM: 320,
    baseElevationM: 840,
    recommendedWeather: 'clear',
    recommendedLighting: 'sunrise',
    recommendedHour: 6.5,
    atmosphereTag: 'Crisp Morning Silhouette',
    waypoints: [
      { lat: 35.5171, lon: 138.7518, elevM: 830, label: 'Lake Kawaguchiko' },
      { lat: 35.4240, lon: 138.8745, elevM: 980, label: 'Lake Yamanaka' },
      { lat: 35.3606, lon: 138.8220, elevM: 1950, label: 'Subashiri Flank' },
      { lat: 35.3606, lon: 138.7274, elevM: 3776, label: 'Fuji Summit' },
      { lat: 35.4640, lon: 138.5840, elevM: 900, label: 'Lake Motosu' },
      { lat: 35.3125, lon: 138.5875, elevM: 480, label: 'Shiraito Falls' },
      { lat: 35.1460, lon: 138.6850, elevM: 15, label: 'Suruga Bay' }
    ]
  },
  {
    id: 'karakoram',
    name: 'Karakoram Highway',
    country: 'Pakistan / China',
    group: 'Asia & Silk Road',
    description:
      'Epic high-altitude canyon run past Rakaposhi, Hunza Valley, Attabad Lake & Khunjerab Pass.',
    defaultSpeedKmh: 240,
    defaultAglM: 320,
    baseElevationM: 1500,
    recommendedWeather: 'clear',
    recommendedLighting: 'custom',
    recommendedHour: 11.0,
    atmosphereTag: 'High Himalayan Clarity',
    waypoints: [
      { lat: 35.9208, lon: 74.3080, elevM: 1500, label: 'Gilgit' },
      { lat: 36.2240, lon: 74.5130, elevM: 2050, label: 'Rakaposhi View' },
      { lat: 36.3220, lon: 74.6510, elevM: 2440, label: 'Karimabad (Hunza)' },
      { lat: 36.3360, lon: 74.8280, elevM: 2560, label: 'Attabad Lake' },
      { lat: 36.4715, lon: 74.8920, elevM: 2510, label: 'Passu Cones' },
      { lat: 36.6880, lon: 74.8190, elevM: 2800, label: 'Sost' },
      { lat: 36.8505, lon: 75.4275, elevM: 4693, label: 'Khunjerab Pass' }
    ]
  },

  // ==================== EUROPE ====================
  {
    id: 'matterhorn',
    name: 'Matterhorn Alpine Saddle',
    country: 'Switzerland / Italy',
    group: 'Europe',
    description:
      'Thread the Zermatt-to-Breuil-Cervinia saddle past glacier bowls & the knife-edge Hörnli Ridge.',
    defaultSpeedKmh: 185,
    defaultAglM: 260,
    baseElevationM: 1620,
    recommendedWeather: 'clear',
    recommendedLighting: 'sunrise',
    recommendedHour: 7.5,
    atmosphereTag: 'Alpine Glacier Dawn',
    waypoints: [
      { lat: 46.0207, lon: 7.7491, elevM: 1620, label: 'Zermatt' },
      { lat: 45.9835, lon: 7.7850, elevM: 3090, label: 'Gornergrat' },
      { lat: 45.9912, lon: 7.7072, elevM: 2583, label: 'Schwarzsee' },
      { lat: 45.9766, lon: 7.6585, elevM: 4100, label: 'Hörnli Ridge' },
      { lat: 45.9430, lon: 7.7070, elevM: 3295, label: 'Theodul Pass' },
      { lat: 45.9336, lon: 7.6311, elevM: 2050, label: 'Breuil-Cervinia' }
    ]
  },
  {
    id: 'dolomites',
    name: 'Dolomites Alta Via 1',
    country: 'Northern Italy',
    group: 'Europe',
    description:
      'Pale limestone towers, spires & alpine passes surrounding Cortina d’Ampezzo.',
    defaultSpeedKmh: 185,
    defaultAglM: 250,
    baseElevationM: 1495,
    recommendedWeather: 'clear',
    recommendedLighting: 'golden',
    recommendedHour: 17.25,
    atmosphereTag: 'Alpenglow Limestone Spires',
    waypoints: [
      { lat: 46.6943, lon: 12.0854, elevM: 1496, label: 'Lago di Braies' },
      { lat: 46.6095, lon: 12.0490, elevM: 2060, label: 'Fanes Plateau' },
      { lat: 46.5280, lon: 12.0080, elevM: 2778, label: 'Lagazuoi' },
      { lat: 46.5085, lon: 12.0545, elevM: 2255, label: 'Cinque Torri' },
      { lat: 46.5405, lon: 12.1357, elevM: 1224, label: 'Cortina d’Ampezzo' },
      { lat: 46.4825, lon: 12.0535, elevM: 2236, label: 'Passo Giau' },
      { lat: 46.3800, lon: 12.0525, elevM: 2800, label: 'Monte Civetta' }
    ]
  },
  {
    id: 'amalfi_coast',
    name: 'Amalfi Coast',
    country: 'Campania, Italy',
    group: 'Europe',
    description:
      'Gentle coastal cruise past pastel cliffside towns stacked above tight Tyrrhenian coves.',
    defaultSpeedKmh: 135,
    defaultAglM: 150,
    baseElevationM: 20,
    recommendedWeather: 'clear',
    recommendedLighting: 'custom',
    recommendedHour: 16.25,
    atmosphereTag: 'Warm Tyrrhenian Sun',
    waypoints: [
      { lat: 40.6263, lon: 14.3758, elevM: 48, label: 'Sorrento' },
      { lat: 40.6281, lon: 14.4850, elevM: 35, label: 'Positano' },
      { lat: 40.6105, lon: 14.5320, elevM: 60, label: 'Praiano' },
      { lat: 40.6130, lon: 14.5540, elevM: 40, label: 'Furore Fjord' },
      { lat: 40.6340, lon: 14.6027, elevM: 22, label: 'Amalfi' },
      { lat: 40.6490, lon: 14.6115, elevM: 350, label: 'Ravello' },
      { lat: 40.6480, lon: 14.6400, elevM: 20, label: 'Maiori' },
      { lat: 40.6720, lon: 14.7250, elevM: 42, label: 'Vietri sul Mare' }
    ]
  },
  {
    id: 'west_highland',
    name: 'West Highland Way',
    country: 'Scotland, UK',
    group: 'Europe',
    description:
      'Skim along Loch Lomond & across Rannoch Moor into dramatic Glen Coe and Fort William.',
    defaultSpeedKmh: 210,
    defaultAglM: 200,
    baseElevationM: 20,
    recommendedWeather: 'overcast',
    recommendedLighting: 'custom',
    recommendedHour: 15.5,
    atmosphereTag: 'Moody Highland Mist',
    waypoints: [
      { lat: 56.0850, lon: -4.5380, elevM: 12, label: 'Loch Lomond' },
      { lat: 56.2490, lon: -4.6895, elevM: 18, label: 'Inversnaid' },
      { lat: 56.3920, lon: -4.6185, elevM: 165, label: 'Crianlarich' },
      { lat: 56.5160, lon: -4.7735, elevM: 190, label: 'Bridge of Orchy' },
      { lat: 56.6095, lon: -4.7910, elevM: 310, label: 'Rannoch Moor' },
      { lat: 56.6825, lon: -4.9885, elevM: 240, label: 'Glen Coe' },
      { lat: 56.7145, lon: -4.9615, elevM: 18, label: 'Kinlochleven' },
      { lat: 56.7969, lon: -5.0036, elevM: 1180, label: 'Ben Nevis / Ft William' }
    ]
  },
  {
    id: 'iceland_south',
    name: 'Iceland Ring Road — South Coast',
    country: 'Southern Iceland',
    group: 'Europe',
    description:
      'Chain Skógafoss, black-sand outwash plains, Skaftafell glaciers & Jökulsárlón iceberg lagoon.',
    defaultSpeedKmh: 240,
    defaultAglM: 200,
    baseElevationM: 35,
    recommendedWeather: 'overcast',
    recommendedLighting: 'custom',
    recommendedHour: 14.5,
    atmosphereTag: 'Nordic Glacial Light',
    waypoints: [
      { lat: 63.6156, lon: -19.9886, elevM: 60, label: 'Seljalandsfoss' },
      { lat: 63.5321, lon: -19.5114, elevM: 45, label: 'Skógafoss' },
      { lat: 63.4005, lon: -19.1260, elevM: 75, label: 'Dyrhólaey' },
      { lat: 63.4186, lon: -19.0060, elevM: 25, label: 'Reynisfjara / Vík' },
      { lat: 63.7712, lon: -18.1718, elevM: 95, label: 'Fjaðrárgljúfur' },
      { lat: 64.0155, lon: -16.9715, elevM: 110, label: 'Skaftafell' },
      { lat: 64.0784, lon: -16.2306, elevM: 8, label: 'Jökulsárlón Lagoon' }
    ]
  },

  // ==================== AMERICAS & AFRICA ====================
  {
    id: 'grand_canyon',
    name: 'Grand Canyon (Colorado River)',
    country: 'Arizona, USA',
    group: 'Americas & Africa',
    description:
      'Run the Colorado River trench for layered red-rock strata & dramatic shifting rim shadows.',
    defaultSpeedKmh: 200,
    defaultAglM: 230,
    baseElevationM: 1400,
    recommendedWeather: 'clear',
    recommendedLighting: 'golden',
    recommendedHour: 17.5,
    atmosphereTag: 'Golden Hour Rim Shadows',
    waypoints: [
      { lat: 36.0435, lon: -111.8260, elevM: 2150, label: 'Desert View' },
      { lat: 36.0055, lon: -111.9225, elevM: 1890, label: 'Moran Point' },
      { lat: 36.1069, lon: -112.1129, elevM: 760, label: 'Phantom Ranch' },
      { lat: 36.0815, lon: -112.1635, elevM: 1400, label: 'Powell Point' },
      { lat: 36.2240, lon: -112.6990, elevM: 980, label: 'Havasupai Rim' },
      { lat: 36.2115, lon: -113.0600, elevM: 1380, label: 'Toroweap Overlook' }
    ]
  },
  {
    id: 'inca_trail',
    name: 'Inca Trail to Machu Picchu',
    country: 'Cusco, Peru',
    group: 'Americas & Africa',
    description:
      'Follow the Urubamba gorge & cloud-forest passes up to Sun Gate and Machu Picchu.',
    defaultSpeedKmh: 165,
    defaultAglM: 230,
    baseElevationM: 2700,
    recommendedWeather: 'partly_cloudy',
    recommendedLighting: 'custom',
    recommendedHour: 8.5,
    atmosphereTag: 'Andean Cloud-Forest Morning',
    waypoints: [
      { lat: -13.2355, lon: -72.4265, elevM: 2720, label: 'Km 82 Piscacucho' },
      { lat: -13.2410, lon: -72.4785, elevM: 3000, label: 'Wayllabamba' },
      { lat: -13.2260, lon: -72.5125, elevM: 4215, label: "Dead Woman's Pass" },
      { lat: -13.2080, lon: -72.5210, elevM: 3800, label: 'Runkurakay' },
      { lat: -13.1920, lon: -72.5365, elevM: 3670, label: 'Phuyupatamarca' },
      { lat: -13.1680, lon: -72.5365, elevM: 2720, label: 'Inti Punku (Sun Gate)' },
      { lat: -13.1631, lon: -72.5450, elevM: 2430, label: 'Machu Picchu' }
    ]
  },
  {
    id: 'na_pali',
    name: 'Na Pali Coast',
    country: 'Kauai, Hawaii, USA',
    group: 'Americas & Africa',
    description:
      'Fluted emerald cathedral cliffs dropping straight into whitewater bays & Kalalau Valley.',
    defaultSpeedKmh: 160,
    defaultAglM: 170,
    baseElevationM: 40,
    recommendedWeather: 'partly_cloudy',
    recommendedLighting: 'custom',
    recommendedHour: 10.25,
    atmosphereTag: 'Emerald Trade-Wind Light',
    waypoints: [
      { lat: 22.2195, lon: -159.5835, elevM: 10, label: "Ke'e Beach" },
      { lat: 22.2095, lon: -159.6005, elevM: 65, label: 'Hanakapiai' },
      { lat: 22.1920, lon: -159.6225, elevM: 120, label: 'Hanakoa Cliffs' },
      { lat: 22.1775, lon: -159.6540, elevM: 90, label: 'Kalalau Valley' },
      { lat: 22.1640, lon: -159.6710, elevM: 80, label: 'Honopu Arch' },
      { lat: 22.1390, lon: -159.7115, elevM: 45, label: "Miloli'i" },
      { lat: 22.0840, lon: -159.7610, elevM: 15, label: 'Polihale Beach' }
    ]
  },
  {
    id: 'atacama',
    name: 'Atacama Salt Flats',
    country: 'Northern Chile',
    group: 'Americas & Africa',
    description:
      'Surreal geometric salt pans, flamingo lagoons & towering Andean volcano horizons.',
    defaultSpeedKmh: 260,
    defaultAglM: 240,
    baseElevationM: 2350,
    recommendedWeather: 'clear',
    recommendedLighting: 'golden',
    recommendedHour: 17.75,
    atmosphereTag: 'Salt Flat Sunset Geometry',
    waypoints: [
      { lat: -22.9087, lon: -68.1997, elevM: 2408, label: 'San Pedro de Atacama' },
      { lat: -22.9175, lon: -68.2950, elevM: 2480, label: 'Valle de la Luna' },
      { lat: -23.2855, lon: -68.1740, elevM: 2300, label: 'Chaxa Lagoon' },
      { lat: -23.5910, lon: -67.8875, elevM: 3250, label: 'Socaire' },
      { lat: -23.7320, lon: -67.7755, elevM: 4120, label: 'Miscanti Lagoon' },
      { lat: -22.8335, lon: -67.8830, elevM: 4600, label: 'Licancabur Rim' }
    ]
  },
  {
    id: 'drakensberg',
    name: 'Drakensberg Amphitheatre',
    country: 'South Africa / Lesotho',
    group: 'Americas & Africa',
    description:
      'Sweep the sheer basalt wall face of Royal Natal, Tugela Falls & Mont-aux-Sources.',
    defaultSpeedKmh: 190,
    defaultAglM: 240,
    baseElevationM: 1850,
    recommendedWeather: 'partly_cloudy',
    recommendedLighting: 'golden',
    recommendedHour: 16.75,
    atmosphereTag: 'Basalt Escarpment Glow',
    waypoints: [
      { lat: -28.6860, lon: 28.9475, elevM: 1480, label: 'Royal Natal Park' },
      { lat: -28.7385, lon: 28.9325, elevM: 1750, label: 'Tugela Gorge' },
      { lat: -28.7425, lon: 28.8875, elevM: 3165, label: 'Sentinel Peak' },
      { lat: -28.7525, lon: 28.8940, elevM: 3050, label: 'Tugela Falls' },
      { lat: -28.7685, lon: 28.8750, elevM: 3200, label: 'Amphitheatre Wall' },
      { lat: -28.7755, lon: 28.8675, elevM: 3282, label: 'Mont-aux-Sources' },
      { lat: -28.9470, lon: 29.1365, elevM: 2650, label: 'Cathedral Peak' }
    ]
  },

  ...PLANETARY_PATHWAYS
];

function haversineKmPath(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const p1 = (lat1 * Math.PI) / 180;
  const p2 = (lat2 * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(p1) * Math.cos(p2) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * 6371 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
}

export function computePathwayDistanceKm(waypoints: PathwayWaypoint[]): number {
  let km = 0;
  for (let i = 1; i < waypoints.length; i++) {
    km += haversineKmPath(
      waypoints[i - 1].lat,
      waypoints[i - 1].lon,
      waypoints[i].lat,
      waypoints[i].lon
    );
  }
  return Math.round(km * 10) / 10;
}

export function loadCustomPathways(): FamousPathway[] {
  try {
    const raw = localStorage.getItem(CUSTOM_PATHWAYS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const valid: FamousPathway[] = [];
    for (const item of parsed) {
      if (!item || typeof item.id !== 'string' || typeof item.name !== 'string') continue;
      if (!Array.isArray(item.waypoints) || item.waypoints.length < 2) continue;
      const wps: PathwayWaypoint[] = [];
      for (const wp of item.waypoints) {
        const lat = Number(wp?.lat);
        const lon = Number(wp?.lon);
        const elevM = Number(wp?.elevM ?? 0);
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
        if (Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;
        const aglM = sanitizeWaypointAgl(wp?.aglM);
        wps.push({
          lat,
          lon,
          elevM: Number.isFinite(elevM) ? Math.max(0, Math.round(elevM)) : 0,
          label: typeof wp?.label === 'string' && wp.label.trim() ? wp.label.trim() : undefined,
          ...(aglM !== undefined ? { aglM } : {})
        });
      }
      if (wps.length < 2) continue;
      const speed = Math.min(1200, Math.max(50, Math.round(Number(item.defaultSpeedKmh) || 180)));
      const agl = Math.min(1500, Math.max(40, Math.round(Number(item.defaultAglM) || 180)));
      const km = computePathwayDistanceKm(wps);
      const startLbl = wps[0].label || 'Start';
      const endLbl = wps[wps.length - 1].label || 'End';
      valid.push({
        id: item.id,
        name: item.name.trim() || `${startLbl} → ${endLbl}`,
        country: 'Saved Locally',
        group: 'My Saved Pathways',
        description:
          typeof item.description === 'string' && item.description.trim()
            ? item.description.trim()
            : `${startLbl} → ${endLbl} (${wps.length} stops · ${km} km)`,
        defaultSpeedKmh: speed,
        defaultAglM: agl,
        baseElevationM: wps[0].elevM,
        waypoints: wps,
        isCustom: true
      });
    }
    return valid;
  } catch {
    return [];
  }
}

export function saveCustomPathway(input: {
  id?: string | null;
  name: string;
  defaultSpeedKmh: number;
  defaultAglM: number;
  waypoints: PathwayWaypoint[];
}): FamousPathway {
  const existing = loadCustomPathways();
  const cleanWps = input.waypoints.map((wp, idx) => {
    const aglM = sanitizeWaypointAgl(wp.aglM);
    return {
      lat: Math.round(wp.lat * 100000) / 100000,
      lon: Math.round(wp.lon * 100000) / 100000,
      elevM: Math.max(0, Math.round(wp.elevM || 0)),
      label:
        (wp.label || '').trim() ||
        (idx === 0 ? 'Start' : idx === input.waypoints.length - 1 ? 'End' : `WP ${idx + 1}`),
      ...(aglM !== undefined ? { aglM } : {})
    };
  });
  const startLbl = cleanWps[0].label || 'Start';
  const endLbl = cleanWps[cleanWps.length - 1].label || 'End';
  const km = computePathwayDistanceKm(cleanWps);
  const id = input.id && input.id.startsWith('custom_') ? input.id : `custom_${Date.now()}`;
  const saved: FamousPathway = {
    id,
    name: input.name.trim() || `${startLbl} → ${endLbl}`,
    country: 'Saved Locally',
    group: 'My Saved Pathways',
    description: `${startLbl} → ${endLbl} (${cleanWps.length} stops · ${km} km)`,
    defaultSpeedKmh: Math.min(1200, Math.max(50, Math.round(input.defaultSpeedKmh || 180))),
    defaultAglM: Math.min(1500, Math.max(40, Math.round(input.defaultAglM || 180))),
    baseElevationM: cleanWps[0].elevM,
    waypoints: cleanWps,
    isCustom: true
  };

  const idx = existing.findIndex((p) => p.id === id);
  if (idx >= 0) existing[idx] = saved;
  else existing.unshift(saved);

  try {
    localStorage.setItem(CUSTOM_PATHWAYS_STORAGE_KEY, JSON.stringify(existing));
  } catch {
    // ignore storage quota errors
  }
  return saved;
}

export function deleteCustomPathway(id: string): boolean {
  const existing = loadCustomPathways();
  const next = existing.filter((p) => p.id !== id);
  if (next.length === existing.length) return false;
  try {
    localStorage.setItem(CUSTOM_PATHWAYS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
  return true;
}

export function getAllPathways(): FamousPathway[] {
  return [...loadCustomPathways(), ...FAMOUS_PATHWAYS];
}

export function getPathwayById(id: string): FamousPathway {
  return getAllPathways().find((p) => p.id === id) || FAMOUS_PATHWAYS[0];
}

export function matchPathwayByQuery(rawQuery: string): FamousPathway | null {
  const q = rawQuery.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!q) return null;

  // Check user-saved custom pathways first so personal routes always take priority
  const customMatch = loadCustomPathways().find((p) => {
    const n = p.name.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
    return n === q || n.includes(q) || (n.length >= 4 && q.includes(n));
  });
  if (customMatch) return customMatch;

  const aliases: Record<string, string> = {
    'great wall': 'great_wall',
    'great wall of china': 'great_wall',
    'silk road': 'silk_road',
    'hexi corridor': 'silk_road',
    'kokoda': 'kokoda',
    'kokoda trail': 'kokoda',
    'kokoda track': 'kokoda',
    'great ocean road': 'great_ocean_road',
    'twelve apostles': 'great_ocean_road',
    'grose valley': 'grose_valley',
    'blue mountains': 'grose_valley',
    'milford': 'milford_track',
    'milford track': 'milford_track',
    'milford sound': 'milford_track',
    'grand canyon': 'grand_canyon',
    'fuji': 'mount_fuji',
    'mount fuji': 'mount_fuji',
    'mt fuji': 'mount_fuji',
    'overland': 'overland_track',
    'overland track': 'overland_track',
    'matterhorn': 'matterhorn',
    'inca': 'inca_trail',
    'inca trail': 'inca_trail',
    'machu picchu': 'inca_trail',
    'sydney harbour': 'sydney_harbour',
    'sydney harbor': 'sydney_harbour',
    'na pali': 'na_pali',
    'napali': 'na_pali',
    'west highland': 'west_highland',
    'west highland way': 'west_highland',
    'glen coe': 'west_highland',
    'atacama': 'atacama',
    'salt flats': 'atacama',
    'dolomites': 'dolomites',
    'alta via': 'dolomites',
    'iceland': 'iceland_south',
    'ring road': 'iceland_south',
    'karakoram': 'karakoram',
    'drakensberg': 'drakensberg',
    'amphitheatre': 'drakensberg',
    'mount cook': 'mount_cook',
    'mt cook': 'mount_cook',
    'aoraki': 'mount_cook',
    'amalfi': 'amalfi_coast',
    'amalfi coast': 'amalfi_coast',
    'valles marineris': 'valles_marineris_run',
    'olympus mons': 'olympus_mons_rim',
    'jezero': 'jezero_delta_survey',
    'jezero crater': 'jezero_delta_survey',
    'hadley rille': 'hadley_rille_apollo15',
    'apollo 15': 'hadley_rille_apollo15',
    'tycho': 'tycho_crater_sweep',
    'tycho crater': 'tycho_crater_sweep',
    'apollo 11': 'apollo_11_approach',
    'tranquility base': 'apollo_11_approach',
    'titan': 'titan_huygens_drift',
    'huygens': 'titan_huygens_drift',
    'enceladus': 'enceladus_tiger_stripes',
    'tiger stripes': 'enceladus_tiger_stripes',
    'europa': 'europa_conamara_rift',
    'conamara': 'europa_conamara_rift'
  };

  if (aliases[q]) return getPathwayById(aliases[q]);
  for (const [key, id] of Object.entries(aliases)) {
    if (q.includes(key)) return getPathwayById(id);
  }
  return (
    FAMOUS_PATHWAYS.find(
      (p) => p.id.replace(/_/g, ' ') === q || p.name.toLowerCase().includes(q)
    ) || null
  );
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(b64: string): Uint8Array {
  const std = b64.replace(/-/g, '+').replace(/_/g, '/');
  const padded = std + '='.repeat((4 - (std.length % 4)) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function encodePathwayToShareUrl(pw: {
  name: string;
  defaultSpeedKmh: number;
  defaultAglM: number;
  waypoints: PathwayWaypoint[];
}): string {
  const payload = {
    n: pw.name.trim().slice(0, 64) || 'Shared Route',
    s: Math.min(1200, Math.max(50, Math.round(pw.defaultSpeedKmh || 180))),
    a: Math.min(1500, Math.max(40, Math.round(pw.defaultAglM || 180))),
    w: pw.waypoints.slice(0, 40).map((wp) => {
      const lat = Math.round(wp.lat * 100000) / 100000;
      const lon = Math.round(wp.lon * 100000) / 100000;
      const elev = Math.max(0, Math.round(wp.elevM || 0));
      const aglM = sanitizeWaypointAgl(wp.aglM);
      const label = wp.label ? wp.label.trim().slice(0, 36) : '';
      if (aglM !== undefined) return [lat, lon, elev, label, aglM];
      return label ? [lat, lon, elev, label] : [lat, lon, elev];
    })
  };
  const json = JSON.stringify(payload);
  const bytes = new TextEncoder().encode(json);
  const encoded = bytesToBase64Url(bytes);
  return `${window.location.origin}${window.location.pathname}#route=${encoded}`;
}

export function decodePathwayFromHash(hash: string): {
  name: string;
  defaultSpeedKmh: number;
  defaultAglM: number;
  waypoints: PathwayWaypoint[];
} | null {
  if (!hash || !hash.includes('route=')) return null;
  const match = hash.match(/(?:^|[#&])route=([A-Za-z0-9\-_]+)/);
  if (!match) return null;
  try {
    const bytes = base64UrlToBytes(match[1]);
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as {
      n?: unknown;
      s?: unknown;
      a?: unknown;
      w?: unknown;
    };
    if (!Array.isArray(parsed.w) || parsed.w.length < 2 || parsed.w.length > 40) return null;
    const waypoints: PathwayWaypoint[] = [];
    for (const row of parsed.w) {
      if (!Array.isArray(row) || row.length < 2) return null;
      const lat = Number(row[0]);
      const lon = Number(row[1]);
      const elevM = Number(row[2] ?? 0);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
      if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
      const aglM = row.length >= 5 ? sanitizeWaypointAgl(row[4]) : undefined;
      waypoints.push({
        lat: Math.round(lat * 100000) / 100000,
        lon: Math.round(lon * 100000) / 100000,
        elevM: Number.isFinite(elevM) ? Math.max(0, Math.round(elevM)) : 0,
        label: typeof row[3] === 'string' && row[3].trim() ? row[3].trim().slice(0, 36) : undefined,
        ...(aglM !== undefined ? { aglM } : {})
      });
    }
    if (waypoints.length < 2) return null;
    const name = typeof parsed.n === 'string' && parsed.n.trim() ? parsed.n.trim().slice(0, 64) : 'Shared Route';
    const defaultSpeedKmh = Math.min(1200, Math.max(50, Math.round(Number(parsed.s) || 180)));
    const defaultAglM = Math.min(1500, Math.max(40, Math.round(Number(parsed.a) || 180)));
    return { name, defaultSpeedKmh, defaultAglM, waypoints };
  } catch {
    return null;
  }
}
