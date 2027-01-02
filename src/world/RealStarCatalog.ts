import * as THREE from 'three';

/**
 * Curated J2000 bright-star catalog [raHours, decDeg, vMag, bvColor].
 * Covers major Southern & Northern constellations accurately so real patterns
 * (Crux/Southern Cross, Centaurus, Orion, Scorpius, Big Dipper, Cassiopeia,
 * Pleiades, Sagittarius Teapot, Polaris at True North, etc.) sit at their true
 * astronomical sky positions for any observer latitude, longitude, and time.
 */
const BRIGHT_STARS: ReadonlyArray<[number, number, number, number]> = [
  // ---- Canis Major & Canis Minor ----
  [6.7525, -16.7161, -1.46, 0.00], // Sirius
  [6.9771, -28.9721, 1.50, -0.21], // Adhara
  [7.1399, -26.3932, 1.84, 0.68],  // Wezen
  [6.3783, -17.9559, 1.98, -0.24], // Mirzam
  [7.4016, -29.3031, 2.45, -0.09], // Aludra
  [6.3383, -30.0634, 3.02, -0.18], // Furud
  [7.6550, 5.2250, 0.34, 0.42],    // Procyon
  [7.4526, 8.2893, 2.90, -0.09],   // Gomeisa

  // ---- Carina, Vela, Puppis ----
  [6.3992, -52.6957, -0.74, 0.15], // Canopus
  [9.2200, -69.7172, 1.69, 0.00],  // Miaplacidus
  [8.3752, -59.5095, 1.86, 1.28],  // Avior
  [9.2848, -59.2752, 2.25, 0.18],  // Aspidiske
  [8.1589, -47.3366, 1.83, -0.22], // Regor (Gamma Vel)
  [9.1333, -43.4326, 2.21, 1.66],  // Suhail
  [8.7450, -54.7088, 1.96, 0.04],  // Alsephina (Delta Vel)
  [8.0598, -40.0031, 2.25, -0.26], // Naos
  [8.1257, -24.3043, 2.81, 0.46],  // Tureis

  // ---- Centaurus & Crux (Southern Cross + Pointers) ----
  [14.6601, -60.8340, -0.01, 0.71], // Rigil Kentaurus (Alpha Cen)
  [14.0637, -60.3730, 0.61, -0.23], // Hadar (Beta Cen)
  [14.1114, -36.3700, 2.06, 1.01],  // Menkent (Theta Cen)
  [12.6920, -48.9599, 2.17, -0.02], // Muhlifain (Gamma Cen)
  [13.6648, -53.4664, 2.30, -0.22], // Epsilon Cen
  [13.9257, -47.2884, 2.55, -0.22], // Zeta Cen
  [14.5917, -42.1578, 2.31, -0.19], // Eta Cen
  [12.1394, -50.7224, 2.52, -0.12], // Delta Cen
  [13.3435, -36.7123, 2.75, 0.04],  // Iota Cen
  [14.6967, -34.9765, 3.13, -0.18], // b Cen
  [11.5947, -63.0198, 3.14, 0.25],  // Lambda Cen
  [12.4433, -63.0991, 0.77, -0.24], // Acrux (Alpha Cru)
  [12.7953, -59.6888, 1.25, -0.23], // Mimosa (Beta Cru)
  [12.5194, -57.1132, 1.63, 1.59],  // Gacrux (Gamma Cru)
  [12.2525, -58.7489, 2.80, -0.18], // Imai (Delta Cru)
  [12.2974, -60.4012, 3.59, 1.00],  // Ginan (Epsilon Cru)

  // ---- Eridanus, Grus, Pavo, Triangulum Australe, Phoenix, Piscis Austrinus ----
  [1.6286, -57.2367, 0.46, -0.16],  // Achernar
  [2.9710, -40.3047, 2.88, 0.13],   // Acamar
  [5.1308, -5.0864, 2.79, 0.13],    // Cursa
  [3.9672, -13.5085, 2.95, 1.59],   // Zaurak
  [22.1372, -46.9610, 1.74, -0.13], // Alnair
  [22.7112, -46.8846, 2.11, 1.61],  // Tiaki (Beta Gru)
  [22.4875, -43.4964, 3.01, -0.09], // Aldhanab
  [20.4275, -56.7351, 1.94, -0.20], // Peacock
  [16.8111, -69.0277, 1.92, 1.44],  // Atria
  [15.3156, -68.6795, 2.85, 0.30],  // Beta TrA
  [15.8602, -63.4307, 2.89, 0.00],  // Gamma TrA
  [0.4381, -42.3060, 2.38, 1.09],   // Ankaa
  [22.9608, -29.6222, 1.16, 0.09],  // Fomalhaut

  // ---- Tucana, Dorado, Hydrus, Musca, Ara, Lupus ----
  [22.3084, -60.2597, 2.86, 1.39],  // Alpha Tuc
  [4.5665, -55.0450, 3.27, -0.10],  // Alpha Dor
  [1.9792, -61.5699, 2.80, 0.28],   // Alpha Hyi
  [0.4295, -77.2542, 2.80, 0.62],   // Beta Hyi
  [12.6194, -69.1356, 2.69, -0.18], // Alpha Mus
  [12.7712, -68.1081, 3.05, -0.18], // Beta Mus
  [17.4221, -55.5299, 2.85, 1.46],  // Beta Ara
  [17.5308, -49.8761, 2.95, -0.17], // Alpha Ara
  [14.6989, -47.3882, 2.30, -0.20], // Alpha Lup
  [14.9756, -43.1339, 2.68, -0.22], // Beta Lup
  [15.5856, -41.1668, 2.78, -0.20], // Gamma Lup

  // ---- Scorpius ----
  [16.4901, -26.4320, 0.96, 1.83],  // Antares
  [17.5601, -37.1038, 1.63, -0.22], // Shaula
  [17.6220, -42.9978, 1.87, 0.40],  // Sargas
  [16.0056, -22.6217, 2.32, -0.12], // Dschubba
  [16.0906, -19.8055, 2.62, -0.07], // Graffias
  [17.5127, -37.2958, 2.69, -0.22], // Lesath
  [16.8361, -34.2932, 2.29, 1.15],  // Larawag (Epsilon Sco)
  [16.8648, -38.0474, 3.00, -0.17], // Mu1 Sco
  [17.2027, -43.2392, 3.33, -0.21], // Eta Sco
  [17.7082, -40.1269, 3.03, 0.14],  // Iota1 Sco
  [17.7931, -39.0299, 2.41, -0.22], // Girtab (Kappa Sco)
  [16.8147, -34.2933, 2.70, 1.41],  // Wei (Zeta2 Sco proxy)
  [15.9810, -26.1141, 2.89, -0.19], // Fang (Pi Sco)
  [16.3532, -25.5928, 2.89, -0.13], // Alniyat (Sigma Sco)
  [16.5980, -28.2160, 2.82, -0.25], // Tau Sco

  // ---- Sagittarius (The Teapot) ----
  [18.4029, -34.3846, 1.85, -0.03], // Kaus Australis
  [18.9211, -26.2967, 2.02, -0.22], // Nunki
  [19.0435, -29.8801, 2.59, 0.08],  // Ascella
  [18.3499, -29.8281, 2.70, 1.38],  // Kaus Media
  [18.4660, -25.4217, 2.81, 1.04],  // Kaus Borealis
  [19.1628, -21.0236, 2.89, 0.37],  // Albaldah (Pi Sgr)
  [18.0968, -30.4241, 2.99, 1.00],  // Alnasl
  [18.9600, -21.1067, 3.33, -0.12], // Omicron Sgr
  [18.5872, -25.4217, 2.82, 1.04],  // Nash proxy
  [19.0430, -27.6703, 3.32, 1.18],  // Tau Sgr
  [18.7606, -27.0315, 3.17, -0.12], // Phi Sgr

  // ---- Orion ----
  [5.2423, -8.2016, 0.13, -0.03],   // Rigel
  [5.9195, 7.4071, 0.42, 1.85],     // Betelgeuse
  [5.4189, 6.3497, 1.64, -0.22],    // Bellatrix
  [5.6036, -1.2019, 1.70, -0.19],   // Alnilam
  [5.6793, -1.9426, 1.77, -0.21],   // Alnitak
  [5.5334, -0.2991, 2.23, -0.22],   // Mintaka
  [5.7959, -9.6696, 2.06, -0.17],   // Saiph
  [5.5856, 9.9342, 3.39, -0.18],    // Meissa
  [5.5906, -5.9099, 2.77, -0.24],   // Hatsya

  // ---- Taurus, Pleiades (M45) & Hyades ----
  [4.5987, 16.5093, 0.85, 1.54],    // Aldebaran
  [5.4382, 28.6075, 1.65, -0.13],   // Elnath
  [5.6274, 21.1425, 3.00, -0.19],   // Zeta Tau
  [3.7914, 24.1051, 2.87, -0.09],   // Alcyone (M45)
  [3.8194, 24.0534, 3.63, -0.09],   // Atlas (M45)
  [3.7481, 24.1133, 3.70, -0.11],   // Electra (M45)
  [3.7640, 24.3678, 3.87, -0.07],   // Maia (M45)
  [3.7724, 23.9484, 4.18, -0.06],   // Merope (M45)
  [3.7532, 24.4673, 4.30, -0.11],   // Taygeta (M45)
  [4.4769, 19.1804, 3.53, 1.01],    // Ain (Hyades)
  [4.3299, 15.6276, 3.65, 0.99],    // Hyadum I
  [4.3822, 17.5425, 3.77, 0.98],    // Hyadum II

  // ---- Gemini & Auriga ----
  [7.7553, 28.0262, 1.14, 1.00],    // Pollux
  [7.5767, 31.8883, 1.58, 0.03],    // Castor
  [6.6285, 16.3993, 1.93, 0.00],    // Alhena
  [6.3827, 22.5136, 2.88, 1.64],    // Tejat
  [6.7322, 25.1311, 2.98, 1.40],    // Mebsuta
  [7.0685, 20.5703, 3.79, 0.79],    // Mekbuda
  [5.2782, 45.9980, 0.08, 0.80],    // Capella
  [5.9921, 44.9474, 1.90, 0.03],    // Menkalinan
  [5.9951, 37.2126, 2.62, -0.08],   // Mahasim
  [4.9499, 33.1661, 2.69, 1.53],    // Hassaleh

  // ---- Leo & Virgo & Corvus & Hydra ----
  [10.1395, 11.9672, 1.35, -0.11],  // Regulus
  [11.8177, 14.5721, 2.14, 0.09],   // Denebola
  [10.3329, 19.8415, 2.08, 1.15],   // Algieba
  [11.2351, 20.5237, 2.56, 0.12],   // Zosma
  [11.2373, 15.4296, 3.34, 0.07],   // Chertan
  [13.4199, -11.1613, 0.97, -0.23], // Spica
  [12.6943, -1.4494, 2.74, 0.36],   // Porrima
  [13.0363, 10.9592, 2.83, 0.94],   // Vindemiatrix
  [12.2634, -17.5419, 2.59, -0.11], // Gienah (Crv)
  [12.5730, -23.3968, 2.65, 1.09],  // Kraz (Crv)
  [12.4894, -16.5154, 2.95, -0.05], // Algorab (Crv)
  [9.4598, -8.6586, 1.97, 1.44],    // Alphard

  // ---- Boötes & Corona Borealis & Ophiuchus & Hercules ----
  [14.2610, 19.1824, -0.05, 1.23],  // Arcturus
  [14.7498, 27.0742, 2.37, 0.97],   // Izar
  [13.9114, 18.3977, 2.68, 0.58],   // Muphrid
  [14.5345, 38.3082, 3.03, 0.19],   // Seginus
  [15.5781, 26.7147, 2.23, -0.02],  // Alphecca
  [17.5822, 12.5600, 2.07, 0.15],   // Rasalhague
  [17.1730, -15.7249, 2.43, 0.06],  // Sabik
  [16.5037, 21.4896, 2.77, 0.94],   // Kornephoros
  [17.2441, 14.3903, 3.06, 1.44],   // Rasalgethi

  // ---- Ursa Major (Big Dipper) & Ursa Minor (Polaris!) ----
  [12.9005, 55.9598, 1.77, -0.02],  // Alioth
  [11.0621, 61.7510, 1.79, 1.07],   // Dubhe
  [13.7923, 49.3133, 1.86, -0.19],  // Alkaid
  [13.3988, 54.9254, 2.27, 0.02],   // Mizar
  [11.0307, 56.3824, 2.37, -0.02],  // Merak
  [11.8972, 53.6948, 2.44, 0.00],   // Phecda
  [12.2570, 57.0326, 3.31, 0.08],   // Megrez
  [2.5303, 89.2641, 1.98, 0.60],    // Polaris (North Star)
  [14.8451, 74.1555, 2.08, 1.47],   // Kochab
  [15.3455, 71.8340, 3.05, 0.05],   // Pherkad

  // ---- Cassiopeia, Perseus, Cepheus, Draco ----
  [0.6751, 56.5373, 2.23, 1.17],    // Schedar
  [0.1529, 59.1498, 2.27, 0.34],    // Caph
  [0.9451, 60.7167, 2.47, -0.15],   // Gamma Cas
  [1.4303, 60.2353, 2.68, 0.13],    // Ruchbah
  [1.9066, 63.6701, 3.38, -0.15],   // Segin
  [3.4054, 49.8612, 1.79, 0.48],    // Mirfak
  [3.1361, 40.9556, 2.12, -0.05],   // Algol
  [3.9029, 31.8836, 2.85, 0.12],    // Zeta Per
  [3.9643, 40.0102, 2.89, -0.18],   // Epsilon Per
  [3.7155, 47.7875, 3.01, -0.13],   // Delta Per
  [21.3096, 62.5856, 2.44, 0.22],   // Alderamin
  [21.4776, 70.5607, 3.23, -0.22],  // Alfirk
  [17.9434, 51.4889, 2.23, 1.52],   // Eltanin
  [17.5072, 52.3014, 2.79, 0.98],   // Rastaban
  [14.0732, 64.3758, 3.65, -0.05],  // Thuban

  // ---- Summer Triangle: Lyra, Cygnus, Aquila ----
  [18.6156, 38.7837, 0.03, 0.00],   // Vega
  [18.8347, 33.3627, 3.45, -0.00],  // Sheliak
  [18.9822, 32.6896, 3.24, -0.05],  // Sulafat
  [20.6905, 45.2803, 1.25, 0.09],   // Deneb
  [20.3705, 40.2567, 2.20, 0.68],   // Sadr
  [20.7702, 33.9703, 2.46, 1.03],   // Gienah (Cyg)
  [19.7496, 45.1308, 2.87, -0.03],  // Fawaris
  [19.5120, 27.9597, 3.08, 1.13],   // Albireo
  [19.8464, 8.8683, 0.77, 0.22],    // Altair
  [19.7710, 10.6133, 2.72, 1.52],   // Tarazed
  [19.9219, 6.4068, 3.71, 0.86],    // Alshain

  // ---- Pegasus, Andromeda, Aries, Cetus, Libra, Aquarius ----
  [0.1398, 29.0904, 2.06, -0.11],   // Alpheratz
  [1.1622, 35.6206, 2.06, 1.58],    // Mirach
  [2.0650, 42.3297, 2.10, 1.20],    // Almach
  [21.7364, 9.8750, 2.39, 1.53],    // Enif
  [23.0629, 28.0828, 2.42, 1.67],   // Scheat
  [23.0793, 15.2053, 2.49, -0.04],  // Markab
  [0.2206, 15.1836, 2.83, -0.23],   // Algenib
  [2.1196, 23.4624, 2.00, 1.15],    // Hamal
  [1.9107, 20.8080, 2.64, 0.13],    // Sheratan
  [0.7265, -17.9866, 2.04, 1.02],   // Diphda
  [3.0380, 4.0897, 2.53, 1.64],     // Menkar
  [15.2834, -9.3829, 2.61, -0.09],  // Zubeneschamali
  [14.8480, -16.0418, 2.75, 0.15],  // Zubenelgenubi
  [21.5260, -5.5712, 2.91, 0.83],   // Sadalsuud
  [22.0964, -0.3199, 2.96, 0.98]    // Sadalmelik
];

// J2000 North Galactic Pole & Galactic Center unit vectors
function eqUnit(raHours: number, decDeg: number): THREE.Vector3 {
  const ra = (raHours * Math.PI) / 12;
  const dec = THREE.MathUtils.degToRad(decDeg);
  const cosD = Math.cos(dec);
  return new THREE.Vector3(cosD * Math.cos(ra), cosD * Math.sin(ra), Math.sin(dec));
}

const GAL_Z = eqUnit(192.8595 / 15, 27.1284).normalize();
const GAL_X = eqUnit(266.405 / 15, -28.936).normalize();
const GAL_Y = new THREE.Vector3().crossVectors(GAL_Z, GAL_X).normalize();

const LMC_DIR = eqUnit(5.39, -69.75).normalize();
const SMC_DIR = eqUnit(0.88, -72.80).normalize();
const M31_DIR = eqUnit(0.71, 41.27).normalize();
const M42_DIR = eqUnit(5.59, -5.39).normalize();

/**
 * Ballesteros blackbody color approximation from Johnson B-V color index.
 */
function bvToRgb(bv: number): [number, number, number] {
  const c = THREE.MathUtils.clamp(bv, -0.35, 1.95);
  const t = 4600 * (1 / (0.92 * c + 1.7) + 1 / (0.92 * c + 0.62));
  const temp = t / 100;
  let r: number;
  let g: number;
  let b: number;

  if (temp <= 66) {
    r = 255;
    g = 99.4708025861 * Math.log(Math.max(1, temp)) - 161.1195681661;
    b = temp <= 19 ? 0 : 138.5177312231 * Math.log(temp - 10) - 305.0447927307;
  } else {
    r = 329.698727446 * Math.pow(temp - 60, -0.1332047592);
    g = 288.1221695283 * Math.pow(temp - 60, -0.0755148492);
    b = 255;
  }

  // Keep natural gentle tints (avoid garish oversaturation)
  const rn = THREE.MathUtils.lerp(1, THREE.MathUtils.clamp(r / 255, 0, 1), 0.72);
  const gn = THREE.MathUtils.lerp(1, THREE.MathUtils.clamp(g / 255, 0, 1), 0.72);
  const bn = THREE.MathUtils.lerp(1, THREE.MathUtils.clamp(b / 255, 0, 1), 0.72);
  return [rn, gn, bn];
}

export interface RealCelestialSky {
  group: THREE.Group;
  starUniforms: {
    uOpacity: { value: number };
    uTime: { value: number };
    uPixelRatio: { value: number };
    uHorizonDip: { value: number };
    uSpaceFactor: { value: number };
  };
  milkyWayUniforms: {
    uMilkyWayOpacity: { value: number };
    uHorizonDip: { value: number };
    uSpaceFactor: { value: number };
  };
  updateOrientation: (latDeg: number, lonDeg: number, gmstRad: number) => void;
  dispose: () => void;
}

/**
 * Builds an astronomically oriented J2000 celestial sphere featuring:
 * - Real bright Northern & Southern constellations (Crux, Orion, Scorpius, Big Dipper, Polaris, etc.)
 * - ~2,400 galactic-plane background stars with realistic B-V star colors & atmospheric scintillation
 * - True Milky Way band with Great Rift dust lanes + LMC, SMC, M31 Andromeda & M42 Orion Nebula
 */
export function buildRealCelestialSky(radius = 74000): RealCelestialSky {
  const group = new THREE.Group();
  group.name = 'real_celestial_sky';
  group.visible = false;

  const starUniforms = {
    uOpacity: { value: 0 },
    uTime: { value: 0 },
    uPixelRatio: { value: 1 },
    uHorizonDip: { value: 0 },
    uSpaceFactor: { value: 0 }
  };

  const milkyWayUniforms = {
    uMilkyWayOpacity: { value: 0 },
    uHorizonDip: { value: 0 },
    uSpaceFactor: { value: 0 }
  };

  // ---- Milky Way + Deep-Sky Dome ----
  const mwGeo = new THREE.SphereGeometry(radius * 1.03, 40, 24);
  const mwMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      ...milkyWayUniforms,
      uGalX: { value: GAL_X.clone() },
      uGalY: { value: GAL_Y.clone() },
      uGalZ: { value: GAL_Z.clone() },
      uLmc: { value: LMC_DIR.clone() },
      uSmc: { value: SMC_DIR.clone() },
      uM31: { value: M31_DIR.clone() },
      uM42: { value: M42_DIR.clone() }
    },
    vertexShader: `
      varying vec3 vEqDir;
      varying vec3 vWorldDir;
      void main() {
        vec3 eq = normalize(position);
        vEqDir = eq;
        vWorldDir = normalize((modelMatrix * vec4(eq, 0.0)).xyz);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uMilkyWayOpacity;
      uniform float uHorizonDip;
      uniform float uSpaceFactor;
      uniform vec3 uGalX;
      uniform vec3 uGalY;
      uniform vec3 uGalZ;
      uniform vec3 uLmc;
      uniform vec3 uSmc;
      uniform vec3 uM31;
      uniform vec3 uM42;
      varying vec3 vEqDir;
      varying vec3 vWorldDir;

      float hash3(vec3 p) {
        p = fract(p * 0.3183099 + 0.1);
        p *= 17.0;
        return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
      }

      float noise3(vec3 x) {
        vec3 i = floor(x);
        vec3 f = fract(x);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(mix(hash3(i + vec3(0,0,0)), hash3(i + vec3(1,0,0)), f.x),
              mix(hash3(i + vec3(0,1,0)), hash3(i + vec3(1,1,0)), f.x), f.y),
          mix(mix(hash3(i + vec3(0,0,1)), hash3(i + vec3(1,0,1)), f.x),
              mix(hash3(i + vec3(0,1,1)), hash3(i + vec3(1,1,1)), f.x), f.y),
          f.z
        );
      }

      float fbm(vec3 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 4; i++) {
          v += a * noise3(p);
          p *= 2.07;
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 d = normalize(vEqDir);
        float gx = dot(d, uGalX);
        float gy = dot(d, uGalY);
        float gz = dot(d, uGalZ);
        vec3 g = vec3(gx, gy, gz);

        // Galactic band & brighter Sagittarius core
        float band = exp(-gz * gz * 28.0);
        float coreBulge = exp(-gz * gz * 16.0) * smoothstep(-0.15, 0.95, gx);
        float tex = fbm(g * 7.5);
        float detail = fbm(g * 19.0 + vec3(4.2, -1.7, 2.3));
        // Great Rift dark dust lane slicing along the plane near Sagittarius/Cygnus
        float rift = smoothstep(0.42, 0.72, fbm(g * 11.5 + vec3(1.1, 3.3, -0.7))) * exp(-gz * gz * 120.0);

        vec3 mwBase = mix(vec3(0.28, 0.36, 0.54), vec3(0.76, 0.68, 0.56), coreBulge * 0.72);
        float mwAmt = (band * (0.38 + 0.68 * tex) + coreBulge * 0.55 * (0.5 + 0.5 * detail));
        mwAmt *= (1.0 - rift * 0.68);
        vec3 col = mwBase * mwAmt * 0.34;

        // Large & Small Magellanic Clouds (iconic Southern sky!)
        float lmc = smoothstep(0.991, 0.9992, dot(d, uLmc));
        float smc = smoothstep(0.994, 0.9994, dot(d, uSmc));
        col += vec3(0.55, 0.64, 0.85) * (lmc * (0.45 + 0.55 * tex) * 0.28 + smc * 0.20);

        // M31 Andromeda Galaxy & M42 Orion Nebula (subtle deep-sky glows)
        float m31 = pow(max(dot(d, uM31), 0.0), 1800.0);
        float m42 = pow(max(dot(d, uM42), 0.0), 2600.0);
        col += vec3(0.78, 0.74, 0.62) * m31 * 0.42;
        col += vec3(0.78, 0.38, 0.62) * m42 * 0.36;

        float hMask = mix(
          smoothstep(uHorizonDip - 0.01, uHorizonDip + 0.16, vWorldDir.y),
          smoothstep(uHorizonDip - 0.02, uHorizonDip + 0.02, vWorldDir.y),
          uSpaceFactor
        );
        gl_FragColor = vec4(col * uMilkyWayOpacity * hMask, 1.0);
      }
    `
  });
  const mwMesh = new THREE.Mesh(mwGeo, mwMat);
  mwMesh.renderOrder = -99.5;
  group.add(mwMesh);

  // ---- Star Points (Catalog + Galactic Background Field) ----
  const bgCount = 2400;
  const totalCount = BRIGHT_STARS.length + bgCount;
  const positions = new Float32Array(totalCount * 3);
  const colors = new Float32Array(totalCount * 3);
  const sizes = new Float32Array(totalCount);
  const brightness = new Float32Array(totalCount);
  const twinklePhase = new Float32Array(totalCount);

  let idx = 0;
  let seed = 200042;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  // Real J2000 bright stars
  for (let i = 0; i < BRIGHT_STARS.length; i++, idx++) {
    const [raH, decD, vMag, bv] = BRIGHT_STARS[i];
    const dir = eqUnit(raH, decD);
    positions[idx * 3] = dir.x * radius;
    positions[idx * 3 + 1] = dir.y * radius;
    positions[idx * 3 + 2] = dir.z * radius;

    const [r, g, b] = bvToRgb(bv);
    colors[idx * 3] = r;
    colors[idx * 3 + 1] = g;
    colors[idx * 3 + 2] = b;

    // Prominent visual dynamic range: Sirius/Canopus/Rigel clearly shine above mag 3–4 stars
    const magNorm = THREE.MathUtils.clamp((5.2 - vMag) / 6.7, 0.1, 1.0);
    sizes[idx] = 2.6 + Math.pow(magNorm, 1.35) * 6.8;
    brightness[idx] = THREE.MathUtils.clamp(0.45 + Math.pow(magNorm, 1.1) * 1.15, 0.4, 1.6);
    twinklePhase[idx] = rand() * Math.PI * 2;
  }

  // Deterministic galactic-plane background stars (55% galactic band, 45% isotropic)
  const tmpDir = new THREE.Vector3();
  for (let i = 0; i < bgCount; i++, idx++) {
    if (rand() < 0.55) {
      // Concentrated toward the real J2000 Galactic plane & slightly denser near Sagittarius
      const glon = (rand() < 0.35 ? (rand() + rand() - 1) * 1.15 : (rand() - 0.5) * Math.PI * 2);
      const glat = (rand() + rand() + rand() - 1.5) * 0.36;
      const cg = Math.cos(glat);
      tmpDir
        .set(0, 0, 0)
        .addScaledVector(GAL_X, cg * Math.cos(glon))
        .addScaledVector(GAL_Y, cg * Math.sin(glon))
        .addScaledVector(GAL_Z, Math.sin(glat))
        .normalize();
    } else {
      const z = rand() * 2 - 1;
      const phi = rand() * Math.PI * 2;
      const rxy = Math.sqrt(Math.max(0, 1 - z * z));
      tmpDir.set(rxy * Math.cos(phi), rxy * Math.sin(phi), z);
    }

    positions[idx * 3] = tmpDir.x * radius;
    positions[idx * 3 + 1] = tmpDir.y * radius;
    positions[idx * 3 + 2] = tmpDir.z * radius;

    // Realistic faint star population B-V distribution (mostly white/blue-white & K-type gold)
    const bv = rand() < 0.65 ? -0.1 + rand() * 0.65 : 0.55 + rand() * 0.95;
    const [r, g, b] = bvToRgb(bv);
    colors[idx * 3] = r;
    colors[idx * 3 + 1] = g;
    colors[idx * 3 + 2] = b;

    const vMag = 3.9 + Math.pow(rand(), 0.72) * 2.2; // 3.9..6.1
    const magNorm = THREE.MathUtils.clamp((6.3 - vMag) / 3.0, 0.05, 1.0);
    sizes[idx] = 1.2 + magNorm * 1.9;
    brightness[idx] = 0.22 + magNorm * 0.44;
    twinklePhase[idx] = rand() * Math.PI * 2;
  }

  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  starGeo.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
  starGeo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  starGeo.setAttribute('aBrightness', new THREE.BufferAttribute(brightness, 1));
  starGeo.setAttribute('aTwinklePhase', new THREE.BufferAttribute(twinklePhase, 1));

  const starMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    uniforms: starUniforms,
    vertexShader: `
      attribute vec3 aColor;
      attribute float aSize;
      attribute float aBrightness;
      attribute float aTwinklePhase;
      uniform float uTime;
      uniform float uPixelRatio;
      uniform float uHorizonDip;
      uniform float uSpaceFactor;
      varying vec3 vColor;
      varying float vAlpha;
      varying float vBrightness;
      void main() {
        vec3 eqDir = normalize(position);
        vec3 worldDir = normalize((modelMatrix * vec4(eqDir, 0.0)).xyz);
        float hMask = mix(
          smoothstep(uHorizonDip - 0.015, uHorizonDip + 0.14, worldDir.y),
          smoothstep(uHorizonDip - 0.02, uHorizonDip + 0.015, worldDir.y),
          uSpaceFactor
        );
        // Subtle atmospheric scintillation (stronger low near horizon, zero in vacuum/space)
        float lowFactor = 1.0 - smoothstep(0.05, 0.65, max(0.0, worldDir.y - uHorizonDip));
        float twinkleAmp = (0.06 + lowFactor * 0.18) * (1.0 - uSpaceFactor);
        float twinkle = 1.0 + sin(uTime * (2.2 + mod(aTwinklePhase, 2.7)) + aTwinklePhase) * twinkleAmp;

        vColor = aColor;
        vBrightness = aBrightness;
        vAlpha = hMask * aBrightness * twinkle;
        gl_PointSize = aSize * uPixelRatio * (0.94 + 0.06 * twinkle);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uOpacity;
      varying vec3 vColor;
      varying float vAlpha;
      varying float vBrightness;
      void main() {
        vec2 p = gl_PointCoord - vec2(0.5);
        float r = length(p) * 2.0;
        if (r > 1.0) discard;
        // Crisp Airy-disc star core + soft atmospheric halo
        float core = exp(-r * r * 12.5);
        float halo = exp(-r * r * 3.1) * 0.36;
        float spike = 0.0;
        if (vBrightness > 0.85) {
          float sx = exp(-abs(p.y) * 28.0) * exp(-abs(p.x) * 4.5);
          float sy = exp(-abs(p.x) * 28.0) * exp(-abs(p.y) * 4.5);
          spike = (sx + sy) * 0.24 * smoothstep(0.85, 1.35, vBrightness);
        }
        float intensity = (core + halo + spike) * vAlpha * uOpacity;
        gl_FragColor = vec4(vColor * intensity, 1.0);
      }
    `
  });

  const starPoints = new THREE.Points(starGeo, starMat);
  starPoints.renderOrder = -99;
  starPoints.frustumCulled = false;
  group.add(starPoints);

  const rotMat = new THREE.Matrix4();
  const updateOrientation = (latDeg: number, lonDeg: number, gmstRad: number): void => {
    const lst = gmstRad + THREE.MathUtils.degToRad(lonDeg);
    const lat = THREE.MathUtils.degToRad(THREE.MathUtils.clamp(latDeg, -89.9, 89.9));
    const cosL = Math.cos(lst);
    const sinL = Math.sin(lst);
    const cosP = Math.cos(lat);
    const sinP = Math.sin(lat);

    // Right-handed orthonormal basis mapping J2000 Equatorial -> ENU (+X East, +Y Up, +Z South / -Z North)
    rotMat.set(
      -sinL, cosL, 0, 0,
      cosP * cosL, cosP * sinL, sinP, 0,
      sinP * cosL, sinP * sinL, -cosP, 0,
      0, 0, 0, 1
    );
    group.quaternion.setFromRotationMatrix(rotMat);
  };

  const dispose = (): void => {
    mwGeo.dispose();
    mwMat.dispose();
    starGeo.dispose();
    starMat.dispose();
  };

  return { group, starUniforms, milkyWayUniforms, updateOrientation, dispose };
}
