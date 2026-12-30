import * as THREE from 'three';
import { LOCATION_PRESETS } from '../aircraft/aircraftConfigs';
import { CelestialBody } from '../types';
import { getMetersPerDegLat, getPlanetRadiusM, PLANETARY_LANDMARKS } from './PlanetaryData';

export type PlaceTier = 'continent' | 'country' | 'region' | 'city' | 'local';

interface PlaceLabelEntry {
  name: string;
  lat: number;
  lon: number;
  tier: PlaceTier;
  priority: number;
  cachedGroundY?: number | null;
  cachedGroundAt?: number;
}

const EARTH_RADIUS_M = 6371000;
const MAX_ACTIVE_SPRITES = 32;

const TIER_BANDS: Record<PlaceTier, { minAltM: number; maxAltM: number; angularHeight: number }> = {
  continent: { minAltM: 150000, maxAltM: 25000000, angularHeight: 0.044 },
  country: { minAltM: 28000, maxAltM: 6000000, angularHeight: 0.040 },
  region: { minAltM: 6000, maxAltM: 420000, angularHeight: 0.034 },
  city: { minAltM: 800, maxAltM: 160000, angularHeight: 0.031 },
  local: { minAltM: 0, maxAltM: 14000, angularHeight: 0.027 }
};

// Rich global gazetteer (~215 entries) covering Continents/Oceans, Countries, States/Islands, Major Cities & Iconic Local Landmarks
const BASE_GAZETTEER: PlaceLabelEntry[] = [
  // ---- CONTINENTS & OCEANS ----
  { name: 'PACIFIC OCEAN', lat: 0.0, lon: -160.0, tier: 'continent', priority: 10 },
  { name: 'INDIAN OCEAN', lat: -22.0, lon: 80.0, tier: 'continent', priority: 10 },
  { name: 'ATLANTIC OCEAN', lat: 24.0, lon: -42.0, tier: 'continent', priority: 10 },
  { name: 'TASMAN SEA', lat: -36.5, lon: 160.5, tier: 'continent', priority: 9 },
  { name: 'CORAL SEA', lat: -17.5, lon: 155.5, tier: 'continent', priority: 9 },
  { name: 'SOUTHERN OCEAN', lat: -56.0, lon: 135.0, tier: 'continent', priority: 9 },
  { name: 'EUROPE', lat: 51.0, lon: 14.0, tier: 'continent', priority: 10 },
  { name: 'ASIA', lat: 42.0, lon: 96.0, tier: 'continent', priority: 10 },
  { name: 'AFRICA', lat: 4.0, lon: 22.0, tier: 'continent', priority: 10 },
  { name: 'NORTH AMERICA', lat: 46.0, lon: -102.0, tier: 'continent', priority: 10 },
  { name: 'SOUTH AMERICA', lat: -14.0, lon: -59.0, tier: 'continent', priority: 10 },
  { name: 'ANTARCTICA', lat: -78.0, lon: 20.0, tier: 'continent', priority: 10 },

  // ---- COUNTRIES (Australia clearly shown at 100 km!) ----
  { name: 'Australia', lat: -25.3, lon: 133.8, tier: 'country', priority: 10 },
  { name: 'New Zealand', lat: -41.3, lon: 172.8, tier: 'country', priority: 9 },
  { name: 'Japan', lat: 36.2, lon: 138.3, tier: 'country', priority: 10 },
  { name: 'Indonesia', lat: -2.2, lon: 117.5, tier: 'country', priority: 9 },
  { name: 'Papua New Guinea', lat: -6.3, lon: 144.0, tier: 'country', priority: 8 },
  { name: 'Philippines', lat: 12.8, lon: 121.8, tier: 'country', priority: 8 },
  { name: 'China', lat: 35.8, lon: 104.2, tier: 'country', priority: 10 },
  { name: 'South Korea', lat: 36.5, lon: 127.8, tier: 'country', priority: 8 },
  { name: 'Taiwan', lat: 23.7, lon: 121.0, tier: 'country', priority: 7 },
  { name: 'Vietnam', lat: 15.8, lon: 107.8, tier: 'country', priority: 8 },
  { name: 'Thailand', lat: 15.5, lon: 101.0, tier: 'country', priority: 8 },
  { name: 'Malaysia', lat: 4.2, lon: 102.3, tier: 'country', priority: 8 },
  { name: 'Singapore', lat: 1.35, lon: 103.82, tier: 'country', priority: 7 },
  { name: 'India', lat: 21.8, lon: 78.9, tier: 'country', priority: 10 },
  { name: 'Nepal', lat: 28.4, lon: 84.1, tier: 'country', priority: 7 },
  { name: 'Sri Lanka', lat: 7.9, lon: 80.7, tier: 'country', priority: 7 },
  { name: 'United Arab Emirates', lat: 23.4, lon: 53.8, tier: 'country', priority: 7 },
  { name: 'Saudi Arabia', lat: 23.9, lon: 45.1, tier: 'country', priority: 8 },
  { name: 'Egypt', lat: 26.8, lon: 30.8, tier: 'country', priority: 9 },
  { name: 'South Africa', lat: -30.5, lon: 22.9, tier: 'country', priority: 9 },
  { name: 'Kenya', lat: 0.0, lon: 37.9, tier: 'country', priority: 8 },
  { name: 'Morocco', lat: 31.8, lon: -7.1, tier: 'country', priority: 8 },
  { name: 'Turkey', lat: 39.0, lon: 35.2, tier: 'country', priority: 9 },
  { name: 'Greece', lat: 39.1, lon: 21.8, tier: 'country', priority: 8 },
  { name: 'Italy', lat: 42.5, lon: 12.6, tier: 'country', priority: 9 },
  { name: 'Switzerland', lat: 46.8, lon: 8.2, tier: 'country', priority: 8 },
  { name: 'Austria', lat: 47.5, lon: 14.5, tier: 'country', priority: 8 },
  { name: 'Germany', lat: 51.2, lon: 10.4, tier: 'country', priority: 9 },
  { name: 'Netherlands', lat: 52.1, lon: 5.3, tier: 'country', priority: 8 },
  { name: 'Belgium', lat: 50.5, lon: 4.5, tier: 'country', priority: 7 },
  { name: 'France', lat: 46.6, lon: 2.2, tier: 'country', priority: 10 },
  { name: 'Spain', lat: 40.4, lon: -3.7, tier: 'country', priority: 9 },
  { name: 'Portugal', lat: 39.4, lon: -8.2, tier: 'country', priority: 8 },
  { name: 'United Kingdom', lat: 54.0, lon: -2.0, tier: 'country', priority: 10 },
  { name: 'Ireland', lat: 53.4, lon: -8.2, tier: 'country', priority: 8 },
  { name: 'Norway', lat: 60.5, lon: 8.5, tier: 'country', priority: 8 },
  { name: 'Sweden', lat: 60.1, lon: 18.6, tier: 'country', priority: 8 },
  { name: 'Finland', lat: 61.9, lon: 25.7, tier: 'country', priority: 8 },
  { name: 'Denmark', lat: 56.2, lon: 9.5, tier: 'country', priority: 7 },
  { name: 'Poland', lat: 51.9, lon: 19.1, tier: 'country', priority: 8 },
  { name: 'Czechia', lat: 49.8, lon: 15.5, tier: 'country', priority: 7 },
  { name: 'Croatia', lat: 45.1, lon: 15.2, tier: 'country', priority: 7 },
  { name: 'Iceland', lat: 64.9, lon: -19.0, tier: 'country', priority: 8 },
  { name: 'United States', lat: 39.8, lon: -98.6, tier: 'country', priority: 10 },
  { name: 'Canada', lat: 56.1, lon: -106.3, tier: 'country', priority: 10 },
  { name: 'Mexico', lat: 23.6, lon: -102.5, tier: 'country', priority: 9 },
  { name: 'Brazil', lat: -14.2, lon: -51.9, tier: 'country', priority: 10 },
  { name: 'Argentina', lat: -38.4, lon: -63.6, tier: 'country', priority: 9 },
  { name: 'Chile', lat: -35.7, lon: -71.5, tier: 'country', priority: 8 },
  { name: 'Peru', lat: -9.2, lon: -75.0, tier: 'country', priority: 8 },
  { name: 'Colombia', lat: 4.6, lon: -74.3, tier: 'country', priority: 8 },
  { name: 'Fiji', lat: -17.7, lon: 178.1, tier: 'country', priority: 7 },
  { name: 'Russia', lat: 61.5, lon: 105.3, tier: 'country', priority: 10 },
  { name: 'Mongolia', lat: 46.8, lon: 103.8, tier: 'country', priority: 7 },
  { name: 'Pakistan', lat: 30.4, lon: 69.3, tier: 'country', priority: 8 },
  { name: 'Madagascar', lat: -18.8, lon: 46.9, tier: 'country', priority: 8 },
  { name: 'Greenland', lat: 71.7, lon: -42.6, tier: 'country', priority: 9 },
  { name: 'Cuba', lat: 21.5, lon: -77.8, tier: 'country', priority: 7 },

  // ---- STATES, REGIONS & MAJOR ISLANDS ----
  { name: 'New South Wales', lat: -32.2, lon: 147.0, tier: 'region', priority: 9 },
  { name: 'Victoria', lat: -36.8, lon: 144.3, tier: 'region', priority: 9 },
  { name: 'Queensland', lat: -22.5, lon: 144.5, tier: 'region', priority: 9 },
  { name: 'Western Australia', lat: -25.0, lon: 122.0, tier: 'region', priority: 9 },
  { name: 'South Australia', lat: -30.0, lon: 135.5, tier: 'region', priority: 8 },
  { name: 'Tasmania', lat: -42.0, lon: 146.6, tier: 'region', priority: 9 },
  { name: 'Northern Territory', lat: -19.5, lon: 133.5, tier: 'region', priority: 8 },
  { name: 'ACT', lat: -35.48, lon: 149.0, tier: 'region', priority: 7 },
  { name: 'Blue Mountains', lat: -33.65, lon: 150.3, tier: 'region', priority: 7 },
  { name: 'Hunter Valley', lat: -32.75, lon: 151.3, tier: 'region', priority: 6 },
  { name: 'England', lat: 52.35, lon: -1.17, tier: 'region', priority: 9 },
  { name: 'Scotland', lat: 56.49, lon: -4.2, tier: 'region', priority: 9 },
  { name: 'Wales', lat: 52.13, lon: -3.78, tier: 'region', priority: 8 },
  { name: 'Northern Ireland', lat: 54.78, lon: -6.49, tier: 'region', priority: 8 },
  { name: 'Kent', lat: 51.27, lon: 0.52, tier: 'region', priority: 6 },
  { name: 'Cornwall', lat: 50.27, lon: -5.05, tier: 'region', priority: 7 },
  { name: 'Yakushima', lat: 30.35, lon: 130.52, tier: 'region', priority: 9 },
  { name: 'Kyushu', lat: 32.7, lon: 130.9, tier: 'region', priority: 8 },
  { name: 'Honshu', lat: 36.2, lon: 138.8, tier: 'region', priority: 9 },
  { name: 'Hokkaido', lat: 43.2, lon: 142.8, tier: 'region', priority: 9 },
  { name: 'Shikoku', lat: 33.7, lon: 133.5, tier: 'region', priority: 8 },
  { name: 'Okinawa', lat: 26.5, lon: 127.9, tier: 'region', priority: 8 },
  { name: 'Oahu', lat: 21.45, lon: -158.0, tier: 'region', priority: 8 },
  { name: 'Maui', lat: 20.8, lon: -156.33, tier: 'region', priority: 8 },
  { name: 'Kauai', lat: 22.09, lon: -159.52, tier: 'region', priority: 8 },
  { name: 'Hawaii Island', lat: 19.6, lon: -155.5, tier: 'region', priority: 8 },
  { name: 'Hawaii', lat: 20.7, lon: -157.0, tier: 'region', priority: 9 },
  { name: 'California', lat: 36.77, lon: -119.42, tier: 'region', priority: 9 },
  { name: 'New York State', lat: 43.0, lon: -75.5, tier: 'region', priority: 8 },
  { name: 'Florida', lat: 28.0, lon: -81.7, tier: 'region', priority: 8 },
  { name: 'Texas', lat: 31.2, lon: -99.3, tier: 'region', priority: 9 },
  { name: 'Alaska', lat: 64.2, lon: -150.0, tier: 'region', priority: 9 },
  { name: 'North Island', lat: -38.8, lon: 175.8, tier: 'region', priority: 8 },
  { name: 'South Island', lat: -43.5, lon: 170.5, tier: 'region', priority: 8 },
  { name: 'Bali', lat: -8.35, lon: 115.1, tier: 'region', priority: 8 },
  { name: 'Java', lat: -7.25, lon: 110.0, tier: 'region', priority: 8 },
  { name: 'Sumatra', lat: 0.0, lon: 101.5, tier: 'region', priority: 8 },
  { name: 'Borneo', lat: 0.9, lon: 114.6, tier: 'region', priority: 8 },
  { name: 'Sicily', lat: 37.6, lon: 14.0, tier: 'region', priority: 8 },
  { name: 'Sardinia', lat: 40.1, lon: 9.0, tier: 'region', priority: 8 },
  { name: 'Crete', lat: 35.24, lon: 24.8, tier: 'region', priority: 8 },
  { name: 'Corsica', lat: 42.15, lon: 9.05, tier: 'region', priority: 7 },
  { name: 'Swiss Alps', lat: 46.55, lon: 8.5, tier: 'region', priority: 8 },

  // ---- MAJOR CITIES ----
  { name: 'Sydney', lat: -33.8688, lon: 151.2093, tier: 'city', priority: 10 },
  { name: 'Melbourne', lat: -37.8136, lon: 144.9631, tier: 'city', priority: 10 },
  { name: 'Brisbane', lat: -27.4698, lon: 153.0251, tier: 'city', priority: 9 },
  { name: 'Perth', lat: -31.9505, lon: 115.8605, tier: 'city', priority: 9 },
  { name: 'Adelaide', lat: -34.9285, lon: 138.6007, tier: 'city', priority: 8 },
  { name: 'Canberra', lat: -35.2809, lon: 149.13, tier: 'city', priority: 9 },
  { name: 'Hobart', lat: -42.8821, lon: 147.3272, tier: 'city', priority: 8 },
  { name: 'Darwin', lat: -12.4634, lon: 130.8456, tier: 'city', priority: 8 },
  { name: 'Newcastle', lat: -32.9283, lon: 151.7817, tier: 'city', priority: 7 },
  { name: 'Wollongong', lat: -34.4278, lon: 150.8931, tier: 'city', priority: 7 },
  { name: 'Gold Coast', lat: -28.0167, lon: 153.4, tier: 'city', priority: 8 },
  { name: 'Cairns', lat: -16.9186, lon: 145.7781, tier: 'city', priority: 7 },
  { name: 'Alice Springs', lat: -23.698, lon: 133.8807, tier: 'city', priority: 7 },
  { name: 'Auckland', lat: -36.8485, lon: 174.7633, tier: 'city', priority: 9 },
  { name: 'Wellington', lat: -41.2865, lon: 174.7762, tier: 'city', priority: 8 },
  { name: 'Queenstown', lat: -45.0312, lon: 168.6626, tier: 'city', priority: 7 },
  { name: 'Christchurch', lat: -43.5321, lon: 172.6362, tier: 'city', priority: 8 },
  { name: 'London', lat: 51.5074, lon: -0.1278, tier: 'city', priority: 10 },
  { name: 'Edinburgh', lat: 55.9533, lon: -3.1883, tier: 'city', priority: 8 },
  { name: 'Manchester', lat: 53.4808, lon: -2.2426, tier: 'city', priority: 8 },
  { name: 'Brighton', lat: 50.8225, lon: -0.1372, tier: 'city', priority: 7 },
  { name: 'Oxford', lat: 51.752, lon: -1.2577, tier: 'city', priority: 7 },
  { name: 'Bath', lat: 51.3758, lon: -2.3599, tier: 'city', priority: 7 },
  { name: 'Dublin', lat: 53.3498, lon: -6.2603, tier: 'city', priority: 8 },
  { name: 'Paris', lat: 48.8566, lon: 2.3522, tier: 'city', priority: 10 },
  { name: 'Rome', lat: 41.9028, lon: 12.4964, tier: 'city', priority: 9 },
  { name: 'Venice', lat: 45.4408, lon: 12.3155, tier: 'city', priority: 8 },
  { name: 'Madrid', lat: 40.4168, lon: -3.7038, tier: 'city', priority: 9 },
  { name: 'Barcelona', lat: 41.3874, lon: 2.1686, tier: 'city', priority: 9 },
  { name: 'Lisbon', lat: 38.7223, lon: -9.1393, tier: 'city', priority: 8 },
  { name: 'Berlin', lat: 52.52, lon: 13.405, tier: 'city', priority: 9 },
  { name: 'Munich', lat: 48.1351, lon: 11.582, tier: 'city', priority: 8 },
  { name: 'Amsterdam', lat: 52.3676, lon: 4.9041, tier: 'city', priority: 9 },
  { name: 'Zurich', lat: 47.3769, lon: 8.5417, tier: 'city', priority: 8 },
  { name: 'Athens', lat: 37.9838, lon: 23.7275, tier: 'city', priority: 8 },
  { name: 'Istanbul', lat: 41.0082, lon: 28.9784, tier: 'city', priority: 9 },
  { name: 'Cairo', lat: 30.0444, lon: 31.2357, tier: 'city', priority: 9 },
  { name: 'Dubai', lat: 25.2048, lon: 55.2708, tier: 'city', priority: 9 },
  { name: 'Mumbai', lat: 19.076, lon: 72.8777, tier: 'city', priority: 9 },
  { name: 'Delhi', lat: 28.6139, lon: 77.209, tier: 'city', priority: 9 },
  { name: 'Bangkok', lat: 13.7563, lon: 100.5018, tier: 'city', priority: 9 },
  { name: 'Kuala Lumpur', lat: 3.139, lon: 101.6869, tier: 'city', priority: 8 },
  { name: 'Jakarta', lat: -6.2088, lon: 106.8456, tier: 'city', priority: 9 },
  { name: 'Hong Kong', lat: 22.3193, lon: 114.1694, tier: 'city', priority: 9 },
  { name: 'Beijing', lat: 39.9042, lon: 116.4074, tier: 'city', priority: 10 },
  { name: 'Shanghai', lat: 31.2304, lon: 121.4737, tier: 'city', priority: 10 },
  { name: 'Seoul', lat: 37.5665, lon: 126.978, tier: 'city', priority: 9 },
  { name: 'Tokyo', lat: 35.6762, lon: 139.6503, tier: 'city', priority: 10 },
  { name: 'Osaka', lat: 34.6937, lon: 135.5023, tier: 'city', priority: 9 },
  { name: 'Fukuoka', lat: 33.5902, lon: 130.4017, tier: 'city', priority: 8 },
  { name: 'Kagoshima', lat: 31.5966, lon: 130.5571, tier: 'city', priority: 8 },
  { name: 'New York', lat: 40.7128, lon: -74.006, tier: 'city', priority: 10 },
  { name: 'San Francisco', lat: 37.7749, lon: -122.4194, tier: 'city', priority: 9 },
  { name: 'Los Angeles', lat: 34.0522, lon: -118.2437, tier: 'city', priority: 10 },
  { name: 'Chicago', lat: 41.8781, lon: -87.6298, tier: 'city', priority: 9 },
  { name: 'Miami', lat: 25.7617, lon: -80.1918, tier: 'city', priority: 9 },
  { name: 'Honolulu', lat: 21.3069, lon: -157.8583, tier: 'city', priority: 9 },
  { name: 'Toronto', lat: 43.6532, lon: -79.3832, tier: 'city', priority: 9 },
  { name: 'Vancouver', lat: 49.2827, lon: -123.1207, tier: 'city', priority: 9 },
  { name: 'Rio de Janeiro', lat: -22.9068, lon: -43.1729, tier: 'city', priority: 9 },
  { name: 'Buenos Aires', lat: -34.6037, lon: -58.3816, tier: 'city', priority: 9 },
  { name: 'Cape Town', lat: -33.9249, lon: 18.4241, tier: 'city', priority: 9 },

  // ---- LOCAL SUBURBS & ICONIC LANDMARKS ----
  { name: 'Sydney Opera House', lat: -33.8568, lon: 151.2153, tier: 'local', priority: 10 },
  { name: 'Harbour Bridge', lat: -33.8523, lon: 151.2108, tier: 'local', priority: 10 },
  { name: 'Circular Quay', lat: -33.8615, lon: 151.2109, tier: 'local', priority: 8 },
  { name: 'Kirribilli', lat: -33.8495, lon: 151.2162, tier: 'local', priority: 8 },
  { name: 'North Sydney', lat: -33.839, lon: 151.2072, tier: 'local', priority: 8 },
  { name: 'Barangaroo', lat: -33.86, lon: 151.2015, tier: 'local', priority: 8 },
  { name: 'Sydney CBD', lat: -33.8695, lon: 151.207, tier: 'local', priority: 9 },
  { name: 'Darling Harbour', lat: -33.8736, lon: 151.1986, tier: 'local', priority: 8 },
  { name: 'Royal Botanic Garden', lat: -33.8642, lon: 151.2166, tier: 'local', priority: 7 },
  { name: 'Taronga Zoo', lat: -33.8435, lon: 151.2414, tier: 'local', priority: 8 },
  { name: 'Bondi Beach', lat: -33.8915, lon: 151.2767, tier: 'local', priority: 9 },
  { name: 'Manly', lat: -33.7971, lon: 151.2882, tier: 'local', priority: 8 },
  { name: 'Parramatta', lat: -33.815, lon: 151.0011, tier: 'local', priority: 8 },
  { name: 'Balmain', lat: -33.8565, lon: 151.179, tier: 'local', priority: 7 },
  { name: 'Botany Bay', lat: -33.98, lon: 151.18, tier: 'local', priority: 7 },
  { name: 'Katoomba', lat: -33.712, lon: 150.3119, tier: 'local', priority: 8 },
  { name: 'Three Sisters', lat: -33.732, lon: 150.3122, tier: 'local', priority: 9 },
  { name: 'Mt Miyanoura (1,936m)', lat: 30.336, lon: 130.504, tier: 'local', priority: 10 },
  { name: 'Miyanoura', lat: 30.422, lon: 130.576, tier: 'local', priority: 8 },
  { name: 'Anbo', lat: 30.315, lon: 130.654, tier: 'local', priority: 8 },
  { name: 'Shiratani Unsuikyo', lat: 30.379, lon: 130.577, tier: 'local', priority: 8 },
  { name: 'Mt Fuji', lat: 35.3606, lon: 138.7274, tier: 'local', priority: 10 },
  { name: 'Big Ben', lat: 51.5007, lon: -0.1246, tier: 'local', priority: 9 },
  { name: 'Tower Bridge', lat: 51.5055, lon: -0.0754, tier: 'local', priority: 9 },
  { name: 'Hyde Park', lat: 51.5073, lon: -0.1657, tier: 'local', priority: 8 },
  { name: 'Canary Wharf', lat: 51.5054, lon: -0.0235, tier: 'local', priority: 8 },
  { name: 'London Eye', lat: 51.5033, lon: -0.1196, tier: 'local', priority: 8 },
  { name: 'Eiffel Tower', lat: 48.8584, lon: 2.2945, tier: 'local', priority: 10 },
  { name: 'Golden Gate Bridge', lat: 37.8199, lon: -122.4783, tier: 'local', priority: 10 },
  { name: 'Waikiki', lat: 21.2766, lon: -157.8278, tier: 'local', priority: 8 },
  { name: 'Diamond Head', lat: 21.2614, lon: -157.8055, tier: 'local', priority: 9 }
];

function createLabelTexture(name: string, tier: PlaceTier): { tex: THREE.CanvasTexture; aspect: number } {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;

  const isContinent = tier === 'continent';
  const isCountry = tier === 'country';
  const isRegion = tier === 'region';
  const isCity = tier === 'city';
  const display = isContinent || isCountry || isRegion ? name.toUpperCase() : name;

  const fontSize = isContinent ? 34 : isCountry ? 38 : isRegion ? 30 : isCity ? 28 : 24;
  const letterPad = isCity ? 26 : 0;
  ctx.font = `${isCountry || isRegion || isCity ? '700' : '600'} ${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
  const textW = Math.ceil(ctx.measureText(display).width);
  const w = Math.min(1024, Math.max(128, textW + 44 + letterPad));
  const h = isCountry ? 68 : 56;
  canvas.width = w;
  canvas.height = h;

  ctx.clearRect(0, 0, w, h);
  ctx.font = `${isCountry || isRegion || isCity ? '700' : '600'} ${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
  ctx.textBaseline = 'middle';

  if (tier === 'local') {
    // Subtle dark Google-style pill behind local landmarks/suburbs for crisp contrast on busy streets
    ctx.fillStyle = 'rgba(7, 17, 30, 0.72)';
    const r = h * 0.42;
    ctx.beginPath();
    ctx.roundRect(6, 6, w - 12, h - 12, r);
    ctx.fill();
    ctx.strokeStyle = 'rgba(186, 230, 253, 0.48)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#e0f2fe';
    ctx.fillText(display, w / 2, h / 2 + 1);
  } else if (isCity) {
    // Classic Google dot + bold white label with dark halo
    ctx.beginPath();
    ctx.arc(24, h / 2, 7, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = 'rgba(7, 17, 30, 0.9)';
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.lineWidth = 6;
    ctx.strokeStyle = 'rgba(7, 17, 30, 0.88)';
    ctx.strokeText(display, 40, h / 2 + 1);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(display, 40, h / 2 + 1);
  } else {
    // Countries, Regions & Continents: clean Google Earth outlined cartographic lettering
    ctx.textAlign = 'center';
    ctx.lineWidth = isCountry ? 7 : 5;
    ctx.strokeStyle = 'rgba(7, 17, 30, 0.88)';
    ctx.strokeText(display, w / 2, h / 2 + 1);
    ctx.fillStyle = isContinent
      ? 'rgba(186, 230, 253, 0.90)'
      : isCountry
      ? '#fef08a'
      : 'rgba(226, 232, 240, 0.96)';
    ctx.fillText(display, w / 2, h / 2 + 1);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return { tex, aspect: w / h };
}

export class PlaceLabelsManager {
  public readonly root = new THREE.Group();
  private enabled = false;
  private celestialBody: CelestialBody = 'earth';
  private entries: PlaceLabelEntry[] = [];
  private customSceneLabels: Array<{ name: string; x: number; y: number; z: number }> | null = null;
  private seenKeys = new Set<string>();
  private spritePool: THREE.Sprite[] = [];
  private texCache = new Map<string, { tex: THREE.CanvasTexture; aspect: number }>();

  private lastFetchTime = 0;
  private lastFetchLat = 999;
  private lastFetchLon = 999;
  private fetchedCells = new Set<string>();
  private lastOriginSig = '';
  private updateAccum = 0;

  private readonly _toLabel = new THREE.Vector3();
  private readonly _camWorldPos = new THREE.Vector3();
  private readonly _camForward = new THREE.Vector3();
  private readonly _acceptedDirs: THREE.Vector3[] = [];

  constructor() {
    this.root.name = 'place_labels_overlay';
    this.root.visible = false;

    this.populateEntriesForBody('earth');

    for (let i = 0; i < MAX_ACTIVE_SPRITES; i++) {
      const mat = new THREE.SpriteMaterial({
        transparent: true,
        opacity: 1,
        depthTest: true,
        depthWrite: false,
        fog: false
      });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      sprite.renderOrder = 5;
      sprite.frustumCulled = false;
      this.spritePool.push(sprite);
      this.root.add(sprite);
    }
  }

  public setCustomSceneLabels(labels: Array<{ name: string; x: number; y: number; z: number }> | null): void {
    this.customSceneLabels = labels;
    this.updateAccum = 1;
    if (labels && labels.length === 0) {
      for (const s of this.spritePool) s.visible = false;
    }
  }

  public setCelestialBody(body: CelestialBody): void {
    if (this.celestialBody === body) return;
    this.celestialBody = body;
    this.populateEntriesForBody(body);
    this.lastOriginSig = '';
    this.updateAccum = 1;
  }

  private populateEntriesForBody(body: CelestialBody): void {
    this.entries.length = 0;
    this.seenKeys.clear();
    if (body === 'earth') {
      for (const e of BASE_GAZETTEER) {
        this.addEntry(e);
      }
      for (const p of Object.values(LOCATION_PRESETS)) {
        if ((p.body ?? 'earth') !== 'earth') continue;
        this.addEntry({
          name: p.name,
          lat: p.lat,
          lon: p.lon,
          tier: 'local',
          priority: 8
        });
      }
      return;
    }

    const list = PLANETARY_LANDMARKS[body];
    for (const lm of list) {
      this.addEntry({
        name: lm.shortLabel,
        lat: lm.lat,
        lon: lm.lon,
        tier: lm.category === 'mare' || lm.category === 'basin' || lm.category === 'canyon' ? 'region' : 'local',
        priority: lm.category === 'landing_site' ? 10 : 8
      });
    }
  }

  private addEntry(entry: PlaceLabelEntry): void {
    const key = `${entry.tier}:${entry.name.toLowerCase()}`;
    if (this.seenKeys.has(key)) return;
    this.seenKeys.add(key);
    this.entries.push(entry);
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.root.visible = enabled;
    if (!enabled) {
      for (const s of this.spritePool) s.visible = false;
    } else {
      this.updateAccum = 1;
    }
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  private maybeFetchLocalWikiPlaces(lat: number, lon: number, altM: number): void {
    if (!this.enabled || altM > 15000) return;
    const now = performance.now();
    if (now - this.lastFetchTime < 5000) return;
    const movedDeg = Math.hypot(lat - this.lastFetchLat, lon - this.lastFetchLon);
    if (movedDeg < 0.04) return;
    const cellKey = `${Math.round(lat * 20)}:${Math.round(lon * 20)}`;
    if (this.fetchedCells.has(cellKey)) return;

    this.fetchedCells.add(cellKey);
    this.lastFetchTime = now;
    this.lastFetchLat = lat;
    this.lastFetchLon = lon;

    const url =
      `https://en.wikipedia.org/w/api.php?action=query&list=geosearch` +
      `&gscoord=${lat.toFixed(4)}|${lon.toFixed(4)}&gsradius=10000&gslimit=16&format=json&origin=*`;

    fetch(url)
      .then((res) => (res.ok ? res.json() : null))
      .then((json: { query?: { geosearch?: Array<{ title?: string; lat?: number; lon?: number }> } } | null) => {
        const list = json?.query?.geosearch;
        if (!Array.isArray(list)) return;
        for (const item of list) {
          if (!item.title || !Number.isFinite(item.lat) || !Number.isFinite(item.lon)) continue;
          const cleanName = item.title.replace(/\s*\([^)]*\)\s*$/, '').trim();
          if (cleanName.length < 2 || cleanName.length > 36) continue;
          this.addEntry({
            name: cleanName,
            lat: item.lat!,
            lon: item.lon!,
            tier: 'local',
            priority: 5
          });
        }
      })
      .catch(() => {
        // Silent fallback on offline / CORS / rate limit
      });
  }

  private getTexture(name: string, tier: PlaceTier): { tex: THREE.CanvasTexture; aspect: number } {
    const key = `${tier}:${name}`;
    let cached = this.texCache.get(key);
    if (!cached) {
      cached = createLabelTexture(name, tier);
      this.texCache.set(key, cached);
    }
    return cached;
  }

  private tierAlphaForAlt(tier: PlaceTier, altM: number): number {
    const band = TIER_BANDS[tier];
    if (altM < band.minAltM * 0.55 || altM > band.maxAltM * 1.45) return 0;
    const fadeIn =
      band.minAltM <= 0
        ? 1
        : THREE.MathUtils.smoothstep(altM, band.minAltM * 0.55, band.minAltM * 1.25);
    const fadeOut = 1 - THREE.MathUtils.smoothstep(altM, band.maxAltM * 0.78, band.maxAltM * 1.45);
    return fadeIn * fadeOut;
  }

  public update(
    dt: number,
    camera: THREE.Camera,
    origin: { lat: number; lon: number; baseElevationM: number },
    aircraftPos: THREE.Vector3,
    sampleSurfaceY?: (x: number, z: number) => number | null
  ): void {
    if (!this.enabled) return;

    this.updateAccum += dt;
    if (this.updateAccum < 0.08) return;
    this.updateAccum = 0;

    camera.getWorldPosition(this._camWorldPos);
    camera.getWorldDirection(this._camForward);

    // When flying in a procedural world (Built-in Coastal Bay or Random Magrathea),
    // show ONLY its matching scene labels — never leak Sydney/London/etc. onto fictional terrain!
    if (this.customSceneLabels !== null) {
      let usedCustom = 0;
      for (let i = 0; i < this.customSceneLabels.length && usedCustom < MAX_ACTIVE_SPRITES; i++) {
        const lbl = this.customSceneLabels[i];
        this._toLabel.set(lbl.x - this._camWorldPos.x, lbl.y - this._camWorldPos.y, lbl.z - this._camWorldPos.z);
        const dist = this._toLabel.length();
        if (dist < 40 || dist > 28000) continue;
        const invD = 1 / dist;
        const dirX = this._toLabel.x * invD;
        const dirY = this._toLabel.y * invD;
        const dirZ = this._toLabel.z * invD;
        if (dirX * this._camForward.x + dirY * this._camForward.y + dirZ * this._camForward.z < 0.14) continue;
        const sprite = this.spritePool[usedCustom++];
        const { tex, aspect } = this.getTexture(lbl.name, 'city');
        const mat = sprite.material as THREE.SpriteMaterial;
        if (mat.map !== tex) {
          mat.map = tex;
          mat.needsUpdate = true;
        }
        mat.opacity = 0.94;
        const renderDist = Math.max(80, dist - Math.min(dist * 0.04, Math.max(0, dist - 80)));
        sprite.position.set(
          this._camWorldPos.x + dirX * renderDist,
          this._camWorldPos.y + dirY * renderDist,
          this._camWorldPos.z + dirZ * renderDist
        );
        const hWorld = renderDist * 0.032;
        sprite.scale.set(hWorld * aspect, hWorld, 1);
        sprite.visible = true;
      }
      for (let i = usedCustom; i < MAX_ACTIVE_SPRITES; i++) {
        this.spritePool[i].visible = false;
      }
      return;
    }

    const originSig = `${origin.lat.toFixed(4)}|${origin.lon.toFixed(4)}|${origin.baseElevationM.toFixed(0)}`;
    if (originSig !== this.lastOriginSig) {
      this.lastOriginSig = originSig;
      for (let i = 0; i < this.entries.length; i++) {
        this.entries[i].cachedGroundY = undefined;
        this.entries[i].cachedGroundAt = 0;
      }
    }

    const nowMs = performance.now();
    let sampleBudget = 8;

    const altM = Math.max(0, aircraftPos.y);
    const activeRadiusM = getPlanetRadiusM(this.celestialBody);
    const mPerLat = getMetersPerDegLat(this.celestialBody);
    const originCosLat = Math.max(0.1, Math.cos(THREE.MathUtils.degToRad(origin.lat)));
    const curLat = origin.lat - aircraftPos.z / mPerLat;
    const curLon = origin.lon + aircraftPos.x / (mPerLat * originCosLat);
    if (this.celestialBody === 'earth') {
      this.maybeFetchLocalWikiPlaces(curLat, curLon, altM);
    }

    const horizonDist = Math.sqrt(altM * altM + 2 * activeRadiusM * altM);
    const maxDist = Math.max(80000, horizonDist * 1.15);

    const candidates: Array<{
      entry: PlaceLabelEntry;
      wx: number;
      wy: number;
      wz: number;
      dist: number;
      alpha: number;
      score: number;
      dirX: number;
      dirY: number;
      dirZ: number;
    }> = [];

    for (let i = 0; i < this.entries.length; i++) {
      const e = this.entries[i];
      const alpha = this.tierAlphaForAlt(e.tier, altM);
      if (alpha < 0.04) continue;

      const dLatRad = THREE.MathUtils.degToRad(e.lat - origin.lat);
      let dLonDeg = e.lon - origin.lon;
      if (dLonDeg > 180) dLonDeg -= 360;
      else if (dLonDeg < -180) dLonDeg += 360;
      const dLonRad = THREE.MathUtils.degToRad(dLonDeg);

      const dEast = dLonRad * activeRadiusM * originCosLat;
      const dNorth = dLatRad * activeRadiusM;
      const wx = dEast;
      const wz = -dNorth;

      const horizSq = wx * wx + wz * wz;
      if (horizSq > maxDist * maxDist) continue;

      const sphereDrop =
        horizSq < activeRadiusM * activeRadiusM * 0.9
          ? activeRadiusM - Math.sqrt(activeRadiusM * activeRadiusM - horizSq)
          : activeRadiusM * 0.68;

      let sampledGroundY: number | null = e.cachedGroundY ?? null;
      if (
        sampleSurfaceY &&
        horizSq <= 28000 * 28000 &&
        sampleBudget > 0 &&
        (e.cachedGroundY === undefined || nowMs - (e.cachedGroundAt ?? 0) > 2500)
      ) {
        sampledGroundY = sampleSurfaceY(wx, wz);
        e.cachedGroundY = sampledGroundY;
        e.cachedGroundAt = nowMs;
        sampleBudget--;
      }

      const wy =
        sampledGroundY !== null
          ? sampledGroundY + (e.tier === 'local' ? 75 : e.tier === 'city' ? 240 : 520)
          : (e.tier === 'local' ? 90 : e.tier === 'city' ? 280 : 650) - sphereDrop;

      this._toLabel.set(wx - this._camWorldPos.x, wy - this._camWorldPos.y, wz - this._camWorldPos.z);
      const dist = this._toLabel.length();
      if (dist < 150 || dist > maxDist) continue;

      const invD = 1 / dist;
      const dirX = this._toLabel.x * invD;
      const dirY = this._toLabel.y * invD;
      const dirZ = this._toLabel.z * invD;
      const dot = dirX * this._camForward.x + dirY * this._camForward.y + dirZ * this._camForward.z;
      if (dot < 0.18) continue;

      const tierBoost =
        e.tier === 'country' ? 30 : e.tier === 'continent' ? 26 : e.tier === 'region' ? 20 : e.tier === 'city' ? 14 : 6;
      const score = tierBoost + e.priority - dist / Math.max(10000, maxDist * 0.5);
      candidates.push({ entry: e, wx, wy, wz, dist, alpha, score, dirX, dirY, dirZ });
    }

    candidates.sort((a, b) => b.score - a.score);

    this._acceptedDirs.length = 0;
    let used = 0;

    for (let i = 0; i < candidates.length && used < MAX_ACTIVE_SPRITES; i++) {
      const c = candidates[i];
      // Angular de-clutter check so nearby labels never pile into unreadable soup
      let overlaps = false;
      for (let j = 0; j < this._acceptedDirs.length; j++) {
        const a = this._acceptedDirs[j];
        if (a.x * c.dirX + a.y * c.dirY + a.z * c.dirZ > 0.9965) {
          overlaps = true;
          break;
        }
      }
      if (overlaps) continue;
      this._acceptedDirs.push(new THREE.Vector3(c.dirX, c.dirY, c.dirZ));

      const sprite = this.spritePool[used++];
      const { tex, aspect } = this.getTexture(c.entry.name, c.entry.tier);
      const mat = sprite.material as THREE.SpriteMaterial;
      if (mat.map !== tex) {
        mat.map = tex;
        mat.needsUpdate = true;
      }
      mat.opacity = c.alpha * 0.94;
      // Pull slightly toward camera (staying >=80m away!) so labels sit cleanly above terrain slopes
      // while hardware depthTest keeps them 100% behind the cockpit, panel, wings, and cowling!
      const pullDist = Math.min(c.dist * 0.04, Math.max(0, c.dist - 80));
      const renderDist = Math.max(80, c.dist - pullDist);
      sprite.position.set(
        this._camWorldPos.x + c.dirX * renderDist,
        this._camWorldPos.y + c.dirY * renderDist,
        this._camWorldPos.z + c.dirZ * renderDist
      );

      // Constant crisp angular height on screen regardless of distance or altitude!
      const hWorld = renderDist * TIER_BANDS[c.entry.tier].angularHeight;
      sprite.scale.set(hWorld * aspect, hWorld, 1);
      sprite.visible = true;
    }

    for (let i = used; i < MAX_ACTIVE_SPRITES; i++) {
      this.spritePool[i].visible = false;
    }
  }

  public dispose(): void {
    for (const c of this.texCache.values()) {
      c.tex.dispose();
    }
    this.texCache.clear();
    for (const s of this.spritePool) {
      (s.material as THREE.SpriteMaterial).dispose();
    }
  }
}
