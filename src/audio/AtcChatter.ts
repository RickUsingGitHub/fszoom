import { CelestialBody } from '../types';

export type AtcRole = 'tower' | 'approach' | 'carrier' | 'pilot' | 'pilot2' | 'marvin' | 'eddie';

export interface AtcLine {
  text: string;
  role: AtcRole;
  pauseAfterMs?: number;
}

export interface AmbientAtcContext {
  locationId: string;
  cityLabel: string;
  celestialBody?: CelestialBody;
  isHeartOfGold?: boolean;
  isAustralia: boolean;
  isUk?: boolean;
  isGoogleTiles: boolean;
  windDirDeg: number;
  windKts: number;
  weatherLabel: string;
  altitudeFt: number;
  callsigns: string[];
  onCarrier: boolean;
}

interface LocationChatterPack {
  freq: string;
  facility: 'Tower' | 'Centre' | 'Approach' | 'Traffic';
  useQnh: boolean;
  exchanges: Array<(ctx: ResolvedChatterCtx) => AtcLine[]>;
}

interface ResolvedChatterCtx {
  city: string;
  call1: string;
  call2: string;
  windDir: number;
  windKts: number;
  weather: string;
  pressureCall: string;
  altRounded: number;
  freq: string;
}

const AIRLINE_CALLSIGNS: Record<string, string> = {
  QFA: 'Qantas',
  VOZ: 'Velocity',
  JST: 'Jetstar',
  ANZ: 'New Zealand',
  REX: 'Rex',
  SIA: 'Singapore',
  UAE: 'Emirates',
  UAL: 'United',
  SWA: 'Southwest',
  ASA: 'Alaska',
  DAL: 'Delta',
  AAL: 'American',
  JBU: 'JetBlue',
  BAW: 'Speedbird',
  VIR: 'Virgin',
  EXS: 'Channex',
  RYR: 'Ryanair',
  LOG: 'Logan',
  ANA: 'All Nippon',
  JAL: 'Japan Air',
  AFR: 'Air France',
  SWR: 'Swiss',
  DLH: 'Lufthansa',
  KLM: 'KLM',
  EZY: 'Easy',
  SKW: 'SkyWest'
};

export function formatAviationCallsign(raw: string): string {
  const clean = raw.trim().toUpperCase();
  const match = clean.match(/^([A-Z]{3})(\d+[A-Z]?)$/);
  const digitWord = (ch: string) =>
    ({
      '0': 'zero',
      '1': 'one',
      '2': 'two',
      '3': 'three',
      '4': 'four',
      '5': 'five',
      '6': 'six',
      '7': 'seven',
      '8': 'eight',
      '9': 'niner'
    }[ch] || ch);
  if (match && AIRLINE_CALLSIGNS[match[1]]) {
    const numSpoken = match[2].split('').map(digitWord).join(' ');
    return `${AIRLINE_CALLSIGNS[match[1]]} ${numSpoken}`;
  }
  return clean
    .replace(/\d/g, (d) => ` ${digitWord(d)} `)
    .replace(/\s+/g, ' ')
    .trim();
}

function makePressurePhrase(useQnh: boolean): string {
  if (useQnh) {
    const vals = [
      'QNH one zero one three',
      'QNH one zero one seven',
      'QNH one zero two one',
      'QNH one zero one five'
    ];
    return vals[Math.floor(Math.random() * vals.length)];
  }
  const vals = [
    'altimeter two niner niner two',
    'altimeter three zero zero four',
    'altimeter two niner eight eight'
  ];
  return vals[Math.floor(Math.random() * vals.length)];
}

// Per-location tailored aviation radio chatter — accurate landmarks, frequencies & regional airspace!
const LOCATION_PACKS: Record<string, LocationChatterPack> = {
  // ==================== NEW SOUTH WALES ====================
  sydney: {
    freq: 'one two four decimal four',
    facility: 'Tower',
    useQnh: true,
    exchanges: [
      (c) => [
        { text: `Sydney Tower, Zoom One, tracking Harbour Scenic One past Bennelong Point.`, role: 'pilot' },
        { text: `Zoom One, Sydney Tower, cleared Harbour Scenic, stay east of the Harbour Bridge at fifteen hundred, ${c.pressureCall}.`, role: 'tower' }
      ],
      (c) => [
        { text: `Sydney Approach, ${c.call1}, passing North Head southbound at four thousand.`, role: 'pilot2' },
        { text: `${c.call1}, Sydney Approach, identified. Expect runway one six right, wind ${c.windDir} at ${c.windKts} knots.`, role: 'approach' }
      ],
      () => [
        { text: `Rose Bay Traffic, Seaplane Bravo Echo X-ray, departing Rose Bay for Palm Beach, climbing through five hundred.`, role: 'pilot2' },
        { text: `Copied Bravo Echo X-ray, helicopter inbound from Fort Denison at eight hundred, keeping clear west.`, role: 'pilot' }
      ],
      (c) => [
        { text: `Zoom One, Sydney Radar, traffic one o'clock, two miles, ${c.call2} crossing Sydney Heads northbound, report visual.`, role: 'approach' },
        { text: `Traffic in sight, Zoom One.`, role: 'pilot' }
      ],
      (c) => [
        { text: `${c.call1}, contact Sydney Departure on ${c.freq}, g'day.`, role: 'tower' },
        { text: `${c.freq}, ${c.call1}, cheers.`, role: 'pilot2' }
      ]
    ]
  },
  katoomba: {
    freq: 'one two six decimal seven',
    facility: 'Traffic',
    useQnh: true,
    exchanges: [
      (c) => [
        { text: `Katoomba Traffic, Zoom One, overhead Echo Point and the Three Sisters at ${c.altRounded} feet, tracking west along Jamison Valley.`, role: 'pilot' },
        { text: `Katoomba Traffic, Blue Mountains Chopper Two is orbiting Narrow Neck five hundred below, we have you visual.`, role: 'pilot2' }
      ],
      (c) => [
        { text: `Melbourne Centre, ${c.call1}, passing Mount Victoria westbound at six thousand five hundred, ${c.weather}.`, role: 'pilot2' },
        { text: `${c.call1}, Melbourne Centre, ${c.pressureCall}, watch for moderate ridge turbulence off the Blue Mountains escarpment.`, role: 'approach' }
      ],
      () => [
        { text: `Katoomba Traffic, Cessna Victor Hotel Lima, inbound from Megalong Valley for Katoomba strip, five miles southwest.`, role: 'pilot2' },
        { text: `Victor Hotel Lima, Katoomba CTAF, wind favouring zero six, watch the downdraft off the cliff edge.`, role: 'tower' }
      ],
      (c) => [
        { text: `Zoom One, Sydney Centre, Blue Mountains area ${c.pressureCall}, wind ${c.windDir} at ${c.windKts} knots across the ridge.`, role: 'approach' }
      ]
    ]
  },
  hunter_valley: {
    freq: 'one two six decimal seven',
    facility: 'Traffic',
    useQnh: true,
    exchanges: [
      () => [
        { text: `Cessnock Traffic, Balloon Alpha Seven, drifting northeast across Pokolbin vineyards at twelve hundred feet.`, role: 'pilot2' },
        { text: `Copied Balloon Alpha Seven, Zoom One has you in sight, remaining well clear south over Brokenback Range.`, role: 'pilot' }
      ],
      (c) => [
        { text: `Williamtown Approach, ${c.call1}, tracking Maitland to Pokolbin at three thousand five hundred, ${c.weather}.`, role: 'pilot2' },
        { text: `${c.call1}, Williamtown Approach, remain west of the Hunter restricted boundary, ${c.pressureCall}.`, role: 'approach' }
      ],
      (c) => [
        { text: `Cessnock Traffic, Cherokee Charlie Golf Echo, turning base runway three five, Pokolbin wind ${c.windDir} at ${c.windKts} knots.`, role: 'pilot2' }
      ],
      () => [
        { text: `Hunter Valley Traffic, Tiger Moth joyflight departing Cessnock for Broke and Lovedale vineyards, climbing through fifteen hundred.`, role: 'pilot' }
      ]
    ]
  },
  newcastle: {
    freq: 'one three five decimal seven',
    facility: 'Approach',
    useQnh: true,
    exchanges: [
      (c) => [
        { text: `Williamtown Approach, Zoom One, coastal scenic inbound past Nobbys Head at ${c.altRounded} feet.`, role: 'pilot' },
        { text: `Zoom One, Williamtown Approach, cleared coastal lane south of Stockton Bight, ${c.pressureCall}.`, role: 'approach' }
      ],
      (c) => [
        { text: `Newcastle Tower, ${c.call1}, ten miles south over Lake Macquarie, inbound full stop.`, role: 'pilot2' },
        { text: `${c.call1}, cleared visual approach runway three zero, wind ${c.windDir} at ${c.windKts} knots.`, role: 'tower' }
      ],
      () => [
        { text: `Newcastle Coastal Traffic, Rescue Helicopter Four, departing John Hunter Hospital tracking Bar Beach southbound at one thousand.`, role: 'pilot2' }
      ],
      () => [
        { text: `Williamtown Approach, caution fast military jet departures northeast over Stockton Beach, maintain coastal VFR lane.`, role: 'approach' }
      ]
    ]
  },
  byron_bay: {
    freq: 'one two four decimal two',
    facility: 'Traffic',
    useQnh: true,
    exchanges: [
      () => [
        { text: `Ballina Byron Traffic, Jump Plane Mike Oscar Kilo, two minutes to parachute drop over Tyagarah at twelve thousand feet.`, role: 'pilot2' },
        { text: `Copied Mike Oscar Kilo, Zoom One tracking east around Cape Byron Lighthouse, staying well clear of the drop zone.`, role: 'pilot' }
      ],
      (c) => [
        { text: `Ballina Traffic, ${c.call1}, overhead Lennox Head inbound runway zero six, ${c.weather}, wind ${c.windDir} at ${c.windKts} knots.`, role: 'pilot2' },
        { text: `${c.call1}, Brisbane Centre, no reported IFR traffic, ${c.pressureCall}.`, role: 'approach' }
      ],
      () => [
        { text: `Byron Coastal Traffic, Shark Patrol One, orbiting Julian Rocks and Main Beach at five hundred feet.`, role: 'pilot2' }
      ],
      () => [
        { text: `Byron Traffic, ultralight Tango Uniform Alpha, departing Tyagarah northbound along Belongil Beach.`, role: 'pilot2' }
      ]
    ]
  },
  wollongong: {
    freq: 'one two seven decimal three',
    facility: 'Traffic',
    useQnh: true,
    exchanges: [
      () => [
        { text: `Illawarra Traffic, caution hang gliders and paragliders operating off Bald Hill and Stanwell Park up to two thousand feet.`, role: 'tower' },
        { text: `Thanks for the heads up, Zoom One tracking seaward of Sea Cliff Bridge.`, role: 'pilot' }
      ],
      (c) => [
        { text: `Shellharbour Traffic, ${c.call1}, passing Five Islands inbound for runway one six, wind ${c.windDir} at ${c.windKts} knots.`, role: 'pilot2' },
        { text: `${c.call1}, Shellharbour CTAF, circuit clear, watch mechanical lift off the Illawarra Escarpment.`, role: 'approach' }
      ],
      (c) => [
        { text: `Sydney Radar, Zoom One, coastal southbound past Wollongong Lighthouse, ${c.pressureCall}.`, role: 'pilot' },
        { text: `Zoom One, Sydney Radar, flight following active, enjoy the coast.`, role: 'approach' }
      ]
    ]
  },
  kosciuszko: {
    freq: 'one two five decimal zero',
    facility: 'Centre',
    useQnh: true,
    exchanges: [
      (c) => [
        { text: `Melbourne Centre, Zoom One, scenic flight over Mount Kosciuszko and the Main Range at ${c.altRounded} feet.`, role: 'pilot' },
        { text: `Zoom One, Melbourne Centre, ${c.pressureCall}. Caution moderate mountain wave and rotor turbulence leeward of the Snowy peaks.`, role: 'approach' }
      ],
      (c) => [
        { text: `Snowy Mountains Traffic, Alpine Chopper Three, lifting off Jindabyne tracking up Thredbo Valley to Charlotte Pass.`, role: 'pilot2' },
        { text: `Copied Alpine Chopper Three, we are holding north over Perisher Valley, wind ${c.windDir} at ${c.windKts} knots.`, role: 'pilot' }
      ],
      (c) => [
        { text: `Melbourne Centre, ${c.call1}, crossing Mount Kosciuszko northbound at flight level one two zero, smooth air above the ridge.`, role: 'pilot2' },
        { text: `${c.call1}, roger, thanks for the ride report, ${c.weather} across the Snowy Mountains.`, role: 'approach' }
      ],
      () => [
        { text: `Cooma Snowy Mountains Traffic, King Air Echo Delta Foxtrot, ten miles south over Lake Jindabyne, descending on the visual.`, role: 'pilot2' }
      ],
      () => [
        { text: `Snowy Mountains Area Traffic, glider competition operating along the Crackenback ridge up to nine thousand five hundred.`, role: 'tower' }
      ]
    ]
  },

  // ==================== VICTORIA ====================
  melbourne: {
    freq: 'one two zero decimal five',
    facility: 'Tower',
    useQnh: true,
    exchanges: [
      (c) => [
        { text: `Melbourne Radar, Zoom One, city orbit east of the MCG and Yarra River, ${c.pressureCall}.`, role: 'pilot' },
        { text: `Zoom One, Melbourne Radar, remain clear of Tullamarine arrival track, wind ${c.windDir} at ${c.windKts} knots.`, role: 'approach' }
      ],
      (c) => [
        { text: `Essendon Tower, ${c.call1}, inbound via Bolte Bridge at two thousand.`, role: 'pilot2' },
        { text: `${c.call1}, Essendon Tower, cleared visual runway two six, ${c.weather}.`, role: 'tower' }
      ],
      () => [
        { text: `Moorabbin Approach, Police Airwing departing Yarra helipad westbound along Port Phillip Bay.`, role: 'pilot2' }
      ]
    ]
  },
  twelve_apostles: {
    freq: 'one two six decimal seven',
    facility: 'Traffic',
    useQnh: true,
    exchanges: [
      () => [
        { text: `Port Campbell Traffic, Apostles Heli Four, lifting off Visitor Pad for Loch Ard Gorge and the sea stacks, clockwise orbit at one thousand.`, role: 'pilot2' },
        { text: `Copied Apostles Heli Four, Zoom One tracking offshore seaward of the limestone cliffs.`, role: 'pilot' }
      ],
      (c) => [
        { text: `Melbourne Centre, ${c.call1}, Great Ocean Road coastal scenic eastbound past Cape Otway, ${c.pressureCall}.`, role: 'pilot2' },
        { text: `${c.call1}, Melbourne Centre, Southern Ocean wind ${c.windDir} at ${c.windKts} knots, enjoy the coast.`, role: 'approach' }
      ],
      () => [
        { text: `Great Ocean Road Traffic, Cessna Bravo Golf Sierra, tracking Peterborough to Apollo Bay at two thousand five hundred.`, role: 'pilot2' }
      ]
    ]
  },
  yarra_valley: {
    freq: 'one two six decimal seven',
    facility: 'Traffic',
    useQnh: true,
    exchanges: [
      () => [
        { text: `Coldstream Traffic, hot air balloon cluster airborne near Yarra Glen drifting toward Healesville up to two thousand feet.`, role: 'pilot2' },
        { text: `Thanks for the call, staying south over the Dandenong Ranges.`, role: 'pilot' }
      ],
      (c) => [
        { text: `Lilydale Traffic, Warrior Hotel Romeo Tango, downwind runway one eight left, wind ${c.windDir} at ${c.windKts} knots, ${c.weather}.`, role: 'pilot2' }
      ],
      (c) => [
        { text: `Melbourne Centre, Zoom One, scenic flight over Yarra Valley vineyards, ${c.pressureCall}.`, role: 'pilot' },
        { text: `Zoom One, Melbourne Centre, flight following active, watch light training traffic around Coldstream and Lilydale.`, role: 'approach' }
      ]
    ]
  },
  phillip_island: {
    freq: 'one two six decimal seven',
    facility: 'Traffic',
    useQnh: true,
    exchanges: [
      (c) => [
        { text: `Phillip Island Traffic, Zoom One, orbiting Cape Woolamai and the Grand Prix Circuit at ${c.altRounded} feet.`, role: 'pilot' },
        { text: `Phillip Island Traffic, Cherokee Victor Lima, inbound from San Remo across Western Port Bay at fifteen hundred.`, role: 'pilot2' }
      ],
      (c) => [
        { text: `Melbourne Centre, ${c.call1}, crossing Bass Strait northbound via Cowes, ${c.pressureCall}, wind ${c.windDir} at ${c.windKts} knots.`, role: 'pilot2' },
        { text: `${c.call1}, Melbourne Centre, roger, clear into Moorabbin lane.`, role: 'approach' }
      ]
    ]
  },
  wilsons_prom: {
    freq: 'one two three decimal nine',
    facility: 'Centre',
    useQnh: true,
    exchanges: [
      (c) => [
        { text: `Melbourne Centre, Zoom One, rounding South Point Lighthouse and Squeaky Beach on Wilsons Promontory.`, role: 'pilot' },
        { text: `Zoom One, Melbourne Centre, ${c.pressureCall}, brisk Bass Strait breeze ${c.windDir} at ${c.windKts} knots, report coasting north at Tidal River.`, role: 'approach' }
      ],
      () => [
        { text: `Promontory Traffic, twin Otter inbound from Flinders Island crossing Oberon Bay at four thousand five hundred.`, role: 'pilot2' }
      ]
    ]
  },

  // ==================== QUEENSLAND ====================
  gold_coast: {
    freq: 'one one eight decimal seven',
    facility: 'Tower',
    useQnh: true,
    exchanges: [
      (c) => [
        { text: `Gold Coast Tower, Zoom One, coastal lane past Surfers Paradise high-rises at fifteen hundred.`, role: 'pilot' },
        { text: `Zoom One, Gold Coast Tower, cleared coastal northbound past South Stradbroke, ${c.pressureCall}, wind ${c.windDir} at ${c.windKts} knots.`, role: 'tower' }
      ],
      (c) => [
        { text: `Gold Coast Approach, ${c.call1}, passing Burleigh Heads on visual for runway one four.`, role: 'pilot2' },
        { text: `${c.call1}, cleared to land runway one four, watch Seaworld helipad traffic offshore.`, role: 'approach' }
      ]
    ]
  },
  brisbane: {
    freq: 'one two zero decimal five',
    facility: 'Tower',
    useQnh: true,
    exchanges: [
      (c) => [
        { text: `Brisbane Tower, Zoom One, city scenic tracking the Brisbane River past Story Bridge.`, role: 'pilot' },
        { text: `Zoom One, Brisbane Tower, stay west of the main jet arrival corridor, ${c.pressureCall}, wind ${c.windDir} at ${c.windKts} knots.`, role: 'tower' }
      ],
      (c) => [
        { text: `Brisbane Approach, ${c.call1}, crossing Moreton Bay from Mount Coot-tha, descending through five thousand.`, role: 'pilot2' },
        { text: `${c.call1}, Brisbane Approach, expect runway zero one right, ${c.weather}.`, role: 'approach' }
      ]
    ]
  },
  whitsundays: {
    freq: 'one one eight decimal seven',
    facility: 'Tower',
    useQnh: true,
    exchanges: [
      (c) => [
        { text: `Hamilton Island Tower, Zoom One, scenic transit over Whitehaven Beach and Hill Inlet at ${c.altRounded} feet.`, role: 'pilot' },
        { text: `Zoom One, Hamilton Island Tower, roger, watch seaplane departures from Whitehaven southern cove, ${c.pressureCall}.`, role: 'tower' }
      ],
      (c) => [
        { text: `Whitsunday Traffic, Air Whitsunday Seaplane Two, lifting off Hardy Reef inbound Shute Harbour, wind ${c.windDir} at ${c.windKts} knots.`, role: 'pilot2' }
      ],
      (c) => [
        { text: `Hamilton Tower, ${c.call1}, ten miles northwest over Hook Island, visual approach runway one four.`, role: 'pilot2' },
        { text: `${c.call1}, Hamilton Tower, cleared visual approach, watch gusty crosswind off Dent Passage.`, role: 'tower' }
      ]
    ]
  },
  cairns: {
    freq: 'one one eight decimal four',
    facility: 'Approach',
    useQnh: true,
    exchanges: [
      (c) => [
        { text: `Cairns Approach, Zoom One, departing Trinity Inlet toward Green Island and the Great Barrier Reef.`, role: 'pilot' },
        { text: `Zoom One, Cairns Approach, cleared coastal reef scenic, ${c.pressureCall}, watch tropical showers building over Kuranda Range.`, role: 'approach' }
      ],
      (c) => [
        { text: `Cairns Tower, ${c.call1}, ten miles east inbound from Fitzroy Island, wind ${c.windDir} at ${c.windKts} knots.`, role: 'pilot2' },
        { text: `${c.call1}, Cairns Tower, cleared visual runway one five, ${c.weather}.`, role: 'tower' }
      ]
    ]
  },
  noosa: {
    freq: 'one two four decimal four',
    facility: 'Tower',
    useQnh: true,
    exchanges: [
      (c) => [
        { text: `Sunshine Coast Tower, Zoom One, rounding Noosa Heads National Park and Laguna Bay at fifteen hundred.`, role: 'pilot' },
        { text: `Zoom One, Sunshine Coast Tower, cleared coastal track toward Teewah Beach, ${c.pressureCall}, wind ${c.windDir} at ${c.windKts} knots.`, role: 'tower' }
      ],
      (c) => [
        { text: `Sunshine Coast Approach, ${c.call1}, descending past Coolum for Maroochydore runway one three.`, role: 'pilot2' },
        { text: `${c.call1}, cleared visual approach, g'day.`, role: 'approach' }
      ]
    ]
  },

  // ==================== WESTERN AUSTRALIA ====================
  perth: {
    freq: 'one two seven decimal four',
    facility: 'Tower',
    useQnh: true,
    exchanges: [
      (c) => [
        { text: `Perth Tower, Zoom One, Swan River scenic orbit passing Kings Park and Elizabeth Quay.`, role: 'pilot' },
        { text: `Zoom One, Perth Tower, cleared city scenic, Fremantle Doctor sea breeze ${c.windDir} at ${c.windKts} knots, ${c.pressureCall}.`, role: 'tower' }
      ],
      (c) => [
        { text: `Perth Approach, ${c.call1}, passing Rottnest eastbound on arrival for runway two one.`, role: 'pilot2' },
        { text: `${c.call1}, Perth Approach, descend to four thousand, watch Jandakot VFR traffic south of the river.`, role: 'approach' }
      ]
    ]
  },
  rottnest: {
    freq: 'one two six decimal seven',
    facility: 'Traffic',
    useQnh: true,
    exchanges: [
      (c) => [
        { text: `Rottnest Traffic, Air Taxi Charlie Alpha Bravo, departing Thomson Bay eastbound for Jandakot, wind ${c.windDir} at ${c.windKts} knots.`, role: 'pilot2' },
        { text: `Copied Charlie Alpha Bravo, Zoom One orbiting Wadjemup Lighthouse at ${c.altRounded} feet.`, role: 'pilot' }
      ],
      (c) => [
        { text: `Perth Centre, Zoom One, circling Rottnest turquoise bays, ${c.pressureCall}, crystal clear visibility.`, role: 'pilot' },
        { text: `Zoom One, Perth Centre, roger, watch island shuttle arrivals from the east.`, role: 'approach' }
      ]
    ]
  },
  margaret_river: {
    freq: 'one two six decimal seven',
    facility: 'Traffic',
    useQnh: true,
    exchanges: [
      (c) => [
        { text: `Busselton Margaret River Traffic, Zoom One, coastal scenic passing Surfers Point and Cape Leeuwin ridge.`, role: 'pilot' },
        { text: `Margaret River Traffic, charter twin departing Busselton southwestbound at three thousand, ${c.pressureCall}.`, role: 'pilot2' }
      ],
      (c) => [
        { text: `Perth Centre, ${c.call1}, tracking north along the Leeuwin Naturaliste coast, Indian Ocean breeze ${c.windDir} at ${c.windKts} knots.`, role: 'pilot2' },
        { text: `${c.call1}, Perth Centre, roger, smooth flight up the coast.`, role: 'approach' }
      ]
    ]
  },
  broome: {
    freq: 'one two six decimal zero',
    facility: 'Traffic',
    useQnh: true,
    exchanges: [
      (c) => [
        { text: `Broome Traffic, Horizontal Falls Seaplane Three, inbound over Cable Beach descending for Broome runway one zero.`, role: 'pilot2' },
        { text: `Copied Seaplane Three, Zoom One tracking south over Roebuck Bay red cliffs, ${c.pressureCall}.`, role: 'pilot' }
      ],
      (c) => [
        { text: `Broome Tower, ${c.call1}, fifteen miles northeast over Kimberley coast, wind ${c.windDir} at ${c.windKts} knots, ${c.weather}.`, role: 'pilot2' },
        { text: `${c.call1}, Broome Tower, cleared visual approach, watch coastal haze over Gantheaume Point.`, role: 'tower' }
      ]
    ]
  },

  // ==================== SOUTH AUSTRALIA ====================
  adelaide: {
    freq: 'one two zero decimal five',
    facility: 'Tower',
    useQnh: true,
    exchanges: [
      (c) => [
        { text: `Adelaide Tower, Zoom One, city scenic tracking Adelaide Oval and Glenelg Jetty.`, role: 'pilot' },
        { text: `Zoom One, Adelaide Tower, cleared coastal northbound, ${c.pressureCall}, wind ${c.windDir} at ${c.windKts} knots.`, role: 'tower' }
      ],
      (c) => [
        { text: `Adelaide Approach, ${c.call1}, passing Mount Lofty descending for runway two three.`, role: 'pilot2' },
        { text: `${c.call1}, Adelaide Approach, cleared visual, watch Parafield training aircraft north of the city.`, role: 'approach' }
      ]
    ]
  },
  barossa: {
    freq: 'one two six decimal seven',
    facility: 'Traffic',
    useQnh: true,
    exchanges: [
      () => [
        { text: `Gawler Barossa Traffic, Glider Tug Alpha Two, towing glider northeast toward Tanunda vineyards, climbing through three thousand.`, role: 'pilot2' },
        { text: `Copied Alpha Two, Zoom One keeping a sharp lookout over Lyndoch hills.`, role: 'pilot' }
      ],
      (c) => [
        { text: `Adelaide Approach, Zoom One, Barossa Valley scenic flight, ${c.pressureCall}, wind ${c.windDir} at ${c.windKts} knots.`, role: 'pilot' },
        { text: `Zoom One, Adelaide Approach, flight following active, enjoy the valley.`, role: 'approach' }
      ]
    ]
  },
  kangaroo_island: {
    freq: 'one two six decimal seven',
    facility: 'Traffic',
    useQnh: true,
    exchanges: [
      (c) => [
        { text: `Kingscote Traffic, ${c.call1}, crossing Backstairs Passage inbound from Adelaide, wind ${c.windDir} at ${c.windKts} knots.`, role: 'pilot2' },
        { text: `Copied ${c.call1}, Zoom One scenic orbiting Remarkable Rocks and Flinders Chase cliffs.`, role: 'pilot' }
      ],
      (c) => [
        { text: `Melbourne Centre, Zoom One, coastal west end of Kangaroo Island near Admirals Arch, ${c.pressureCall}.`, role: 'pilot' },
        { text: `Zoom One, Melbourne Centre, roger, Southern Ocean swells strong today, fly safe.`, role: 'approach' }
      ]
    ]
  },
  flinders_ranges: {
    freq: 'one two six decimal seven',
    facility: 'Traffic',
    useQnh: true,
    exchanges: [
      (c) => [
        { text: `Wilpena Traffic, Outback Scenic Two, departing Rawnsley Park for clockwise orbit of Wilpena Pound at five thousand feet.`, role: 'pilot2' },
        { text: `Copied Outback Scenic Two, Zoom One passing St Mary Peak ridge, ${c.pressureCall}.`, role: 'pilot' }
      ],
      (c) => [
        { text: `Melbourne Centre, Zoom One, Flinders Ranges scenic, ${c.weather}, light desert thermals over the amphitheatre.`, role: 'pilot' },
        { text: `Zoom One, Melbourne Centre, roger, wind ${c.windDir} at ${c.windKts} knots, have a great flight.`, role: 'approach' }
      ]
    ]
  },

  // ==================== TASMANIA ====================
  hobart: {
    freq: 'one one eight decimal one',
    facility: 'Tower',
    useQnh: true,
    exchanges: [
      (c) => [
        { text: `Hobart Tower, Zoom One, scenic pass along kunanyi Mount Wellington and the Derwent River.`, role: 'pilot' },
        { text: `Zoom One, Hobart Tower, cleared Derwent scenic, ${c.pressureCall}, watch mechanical turbulence off Mount Wellington in ${c.windKts} knot winds.`, role: 'tower' }
      ],
      (c) => [
        { text: `Hobart Approach, ${c.call1}, passing MONA peninsula inbound runway one two.`, role: 'pilot2' },
        { text: `${c.call1}, Hobart Approach, cleared visual approach, watch Cambridge scenic traffic east of the river.`, role: 'approach' }
      ]
    ]
  },
  cradle_mountain: {
    freq: 'one two five decimal zero',
    facility: 'Centre',
    useQnh: true,
    exchanges: [
      (c) => [
        { text: `Melbourne Centre, Zoom One, Tasmanian Highlands scenic overhead Dove Lake and Cradle Mountain.`, role: 'pilot' },
        { text: `Zoom One, Melbourne Centre, ${c.pressureCall}, watch rapid cloud build-up and highland lee waves along Barn Bluff.`, role: 'approach' }
      ],
      (c) => [
        { text: `Cradle Valley Traffic, wilderness charter Echo Kilo Sierra, inbound from Strahan tracking north of the Overland Track, wind ${c.windDir} at ${c.windKts} knots.`, role: 'pilot2' }
      ]
    ]
  },
  wineglass_bay: {
    freq: 'one two six decimal seven',
    facility: 'Traffic',
    useQnh: true,
    exchanges: [
      (c) => [
        { text: `Freycinet Traffic, East Coast Scenic One, orbiting The Hazards granite peaks and Wineglass Bay at ${c.altRounded} feet.`, role: 'pilot2' },
        { text: `Copied Scenic One, Zoom One passing Schouten Island northbound, ${c.pressureCall}.`, role: 'pilot' }
      ],
      (c) => [
        { text: `Melbourne Centre, Zoom One, Freycinet Peninsula coastal flight, wind ${c.windDir} at ${c.windKts} knots, ${c.weather}.`, role: 'pilot' },
        { text: `Zoom One, Melbourne Centre, roger, watch light charter traffic out of Friendly Beaches.`, role: 'approach' }
      ]
    ]
  },
  port_arthur: {
    freq: 'one two five decimal five',
    facility: 'Approach',
    useQnh: true,
    exchanges: [
      (c) => [
        { text: `Hobart Approach, Zoom One, scenic pass along Cape Pillar dolerite sea cliffs and Tasman Island.`, role: 'pilot' },
        { text: `Zoom One, Hobart Approach, ${c.pressureCall}, watch strong Southern Ocean updrafts off the sea cliffs, wind ${c.windDir} at ${c.windKts} knots.`, role: 'approach' }
      ],
      () => [
        { text: `Tasman Peninsula Traffic, seaplane Bravo Tango Mike, departing Port Arthur bay westbound toward Storm Bay.`, role: 'pilot2' }
      ]
    ]
  },

  // ==================== NORTHERN TERRITORY ====================
  uluru: {
    freq: 'one two six decimal seven',
    facility: 'Traffic',
    useQnh: true,
    exchanges: [
      (c) => [
        { text: `Yulara Traffic, Zoom One, joining the clockwise scenic circuit around Uluru at ${c.altRounded} feet.`, role: 'pilot' },
        { text: `Yulara Traffic, Red Centre Chopper Five is outbound west toward Kata Tjuta at three thousand five hundred, ${c.pressureCall}.`, role: 'pilot2' }
      ],
      (c) => [
        { text: `Yulara Traffic, ${c.call1}, fifteen miles east inbound Connellan runway one three, wind ${c.windDir} at ${c.windKts} knots.`, role: 'pilot2' },
        { text: `${c.call1}, Brisbane Centre, no conflicting IFR, remember sacred site exclusion over the monolith.`, role: 'approach' }
      ]
    ]
  },
  kata_tjuta: {
    freq: 'one two six decimal seven',
    facility: 'Traffic',
    useQnh: true,
    exchanges: [
      (c) => [
        { text: `Yulara Traffic, Zoom One, scenic orbit around the Kata Tjuta sandstone domes and Valley of the Winds.`, role: 'pilot' },
        { text: `Yulara Traffic, Outback Air Two returning eastbound to Connellan, ${c.pressureCall}, light red desert thermals today.`, role: 'pilot2' }
      ],
      (c) => [
        { text: `Brisbane Centre, ${c.call1}, passing The Olgas westbound, ${c.weather}, wind ${c.windDir} at ${c.windKts} knots.`, role: 'pilot2' },
        { text: `${c.call1}, Brisbane Centre, roger, clear skies across the Red Centre.`, role: 'approach' }
      ]
    ]
  },
  darwin: {
    freq: 'one three three decimal one',
    facility: 'Tower',
    useQnh: true,
    exchanges: [
      (c) => [
        { text: `Darwin Tower, Zoom One, harbour scenic past Mindil Beach and Stokes Hill Wharf.`, role: 'pilot' },
        { text: `Zoom One, Darwin Tower, cleared harbour visual, ${c.pressureCall}, wind ${c.windDir} at ${c.windKts} knots.`, role: 'tower' }
      ],
      (c) => [
        { text: `Darwin Approach, ${c.call1}, inbound from Tiwi Islands over Beagle Gulf, ${c.weather}.`, role: 'pilot2' },
        { text: `${c.call1}, Darwin Approach, cleared runway two niner, watch RAAF military jet circuit traffic.`, role: 'approach' }
      ]
    ]
  },
  kakadu: {
    freq: 'one two six decimal seven',
    facility: 'Traffic',
    useQnh: true,
    exchanges: [
      (c) => [
        { text: `Jabiru Traffic, Kakadu Air Four, tracking the Arnhem Land sandstone escarpment toward Jim Jim Falls at four thousand.`, role: 'pilot2' },
        { text: `Copied Kakadu Air Four, Zoom One crossing Yellow Water floodplains westbound, ${c.pressureCall}.`, role: 'pilot' }
      ],
      (c) => [
        { text: `Brisbane Centre, Zoom One, Kakadu escarpment scenic, wind ${c.windDir} at ${c.windKts} knots, ${c.weather}.`, role: 'pilot' },
        { text: `Zoom One, Brisbane Centre, watch afternoon tropical build-ups along the plateau.`, role: 'approach' }
      ]
    ]
  },

  // ==================== ACT ====================
  canberra: {
    freq: 'one one eight decimal seven',
    facility: 'Tower',
    useQnh: true,
    exchanges: [
      (c) => [
        { text: `Canberra Tower, Zoom One, scenic orbit over Lake Burley Griffin, staying clear of Black Mountain Tower.`, role: 'pilot' },
        { text: `Zoom One, Canberra Tower, cleared lake visual, remain clear of the Parliament House restricted zone, ${c.pressureCall}.`, role: 'tower' }
      ],
      (c) => [
        { text: `Canberra Approach, ${c.call1}, ten miles north descending for runway three five, wind ${c.windDir} at ${c.windKts} knots.`, role: 'pilot2' },
        { text: `${c.call1}, Canberra Approach, cleared visual approach, ${c.weather}.`, role: 'approach' }
      ]
    ]
  },
  namadgi: {
    freq: 'one two four decimal five',
    facility: 'Approach',
    useQnh: true,
    exchanges: [
      (c) => [
        { text: `Canberra Approach, Zoom One, mountain scenic over Namadgi and the Brindabella Ranges.`, role: 'pilot' },
        { text: `Zoom One, Canberra Approach, ${c.pressureCall}, watch ridge turbulence over Tidbinbilla Valley and Mount Bimberi.`, role: 'approach' }
      ],
      (c) => [
        { text: `Canberra Approach, ${c.call1}, passing Cotter Dam valley inbound from the west, wind ${c.windDir} at ${c.windKts} knots.`, role: 'pilot2' },
        { text: `${c.call1}, Canberra Approach, identified, track direct runway three five.`, role: 'approach' }
      ]
    ]
  },

  // ==================== UNITED KINGDOM (UK) ====================
  london: {
    freq: 'one one eight decimal zero eight zero',
    facility: 'Tower',
    useQnh: true,
    exchanges: [
      (c) => [
        { text: `London City Tower, Zoom One, tracking Heli-Route Hotel Four westbound along the Thames past Tower Bridge.`, role: 'pilot' },
        { text: `Zoom One, London City Tower, cleared Thames transit not above two thousand feet, ${c.pressureCall}.`, role: 'tower' }
      ],
      (c) => [
        { text: `London Heathrow Director, ${c.call1}, passing Canary Wharf descending on the visual for runway two seven left.`, role: 'pilot2' },
        { text: `${c.call1}, Heathrow Director, wind ${c.windDir} at ${c.windKts} knots, ${c.weather}, report established.`, role: 'approach' }
      ],
      () => [
        { text: `Thames Radar, Police Nine Nine, orbiting Battersea and Westminster at one thousand five hundred, remaining clear of City departures.`, role: 'pilot2' },
        { text: `Roger Police Nine Nine, Thames Radar, traffic passing London Eye westbound at two thousand.`, role: 'approach' }
      ],
      (c) => [
        { text: `${c.call1}, contact London Control on ${c.freq}, cheerio.`, role: 'tower' },
        { text: `${c.freq}, ${c.call1}, good day.`, role: 'pilot2' }
      ]
    ]
  },
  brighton: {
    freq: 'one two three decimal one five five',
    facility: 'Tower',
    useQnh: true,
    exchanges: [
      (c) => [
        { text: `Shoreham Tower, Zoom One, coastal scenic passing Brighton Palace Pier and Marina at ${c.altRounded} feet.`, role: 'pilot' },
        { text: `Zoom One, Shoreham Tower, ${c.pressureCall}, wind ${c.windDir} at ${c.windKts} knots off the Channel, watch South Downs glider traffic north of the A27.`, role: 'tower' }
      ],
      (c) => [
        { text: `Shoreham Approach, ${c.call1}, three miles south of Brighton Pier inbound runway two zero.`, role: 'pilot2' },
        { text: `${c.call1}, report right base runway two zero, ${c.weather}.`, role: 'approach' }
      ],
      () => [
        { text: `South Downs Traffic, glider tug Golf Charlie Bravo climbing off Parham ridge toward Devil's Dyke at two thousand five hundred.`, role: 'pilot2' }
      ]
    ]
  },
  dover: {
    freq: 'one two four decimal six',
    facility: 'Centre',
    useQnh: true,
    exchanges: [
      (c) => [
        { text: `London Information, Zoom One, coastal pass along the White Cliffs of Dover abeam Dover Castle.`, role: 'pilot' },
        { text: `Zoom One, London Information, Basic Service, ${c.pressureCall}, Channel breeze ${c.windDir} at ${c.windKts} knots, watch cross-Channel light traffic.`, role: 'approach' }
      ],
      () => [
        { text: `Dover Coastal Traffic, Spitfire Golf Mike Hotel, heritage flight out of Biggin Hill orbiting the chalk cliffs at two thousand feet.`, role: 'pilot2' },
        { text: `Lovely sight Golf Mike Hotel, Zoom One keeping clear seaward over the Strait of Dover.`, role: 'pilot' }
      ],
      (c) => [
        { text: `Lydd Approach, ${c.call1}, coasting in from Cap Gris-Nez approaching Dover Harbour, ${c.weather}.`, role: 'pilot2' },
        { text: `${c.call1}, Lydd Approach, identified, track direct Dungeness.`, role: 'approach' }
      ]
    ]
  },
  stonehenge: {
    freq: 'one two six decimal seven',
    facility: 'Approach',
    useQnh: true,
    exchanges: [
      (c) => [
        { text: `Boscombe Radar, Zoom One, VFR scenic over Salisbury Plain approaching Stonehenge at ${c.altRounded} feet.`, role: 'pilot' },
        { text: `Zoom One, Boscombe Radar, ${c.pressureCall}, Salisbury Plain Danger Area One Two Three is active to the north, remain south of the A303.`, role: 'approach' }
      ],
      (c) => [
        { text: `Middle Wallop Traffic, Army Air Corps Apache Two, low level westbound across Salisbury Plain, wind ${c.windDir} at ${c.windKts} knots.`, role: 'pilot2' },
        { text: `Copied Apache Two, Zoom One climbing five hundred over the stone circle.`, role: 'pilot' }
      ],
      (c) => [
        { text: `Boscombe Zone, ${c.call1}, transiting Old Sarum to Andover at three thousand five hundred, ${c.weather}.`, role: 'pilot2' },
        { text: `${c.call1}, Boscombe Radar, Traffic Service, squawk four five two one.`, role: 'tower' }
      ]
    ]
  },
  edinburgh: {
    freq: 'one one eight decimal seven',
    facility: 'Tower',
    useQnh: true,
    exchanges: [
      (c) => [
        { text: `Edinburgh Tower, Zoom One, city scenic approaching Arthur's Seat and Edinburgh Castle.`, role: 'pilot' },
        { text: `Zoom One, Edinburgh Tower, remain south of the runway two four extended centreline, ${c.pressureCall}, wind ${c.windDir} at ${c.windKts} knots.`, role: 'tower' }
      ],
      (c) => [
        { text: `Edinburgh Approach, ${c.call1}, crossing the Firth of Forth by the Forth Bridges descending for runway two four.`, role: 'pilot2' },
        { text: `${c.call1}, Edinburgh Approach, cleared visual runway two four, ${c.weather}.`, role: 'approach' }
      ],
      () => [
        { text: `Scottish Information, Coastguard Helicopter Nine Five One, routing north over Leith and the Royal Mile at fifteen hundred.`, role: 'pilot2' }
      ]
    ]
  },
  lake_district: {
    freq: 'one one nine decimal eight seven five',
    facility: 'Centre',
    useQnh: true,
    exchanges: [
      (c) => [
        { text: `Scottish Information, Zoom One, tracking northbound up Lake Windermere toward Helvellyn and Scafell Pike.`, role: 'pilot' },
        { text: `Zoom One, Scottish Information, ${c.pressureCall}, caution RAF fast jet low-level training active in Low Flying Area Seventeen.`, role: 'approach' }
      ],
      (c) => [
        { text: `Lakes Valley Traffic, RAF Typhoon pair inbound from Keswick tracking south through Thirlmere at five hundred feet.`, role: 'pilot2' },
        { text: `Good copy Typhoon pair, Zoom One holding east over Windermere at ${c.altRounded} feet.`, role: 'pilot' }
      ],
      (c) => [
        { text: `Scottish Information, ${c.call1}, passing Ullswater, wind ${c.windDir} at ${c.windKts} knots, ${c.weather}, light ridge wave off the Cumbrian fells.`, role: 'pilot2' }
      ]
    ]
  },
  snowdonia: {
    freq: 'one two five decimal two two five',
    facility: 'Approach',
    useQnh: true,
    exchanges: [
      (c) => [
        { text: `Valley Radar, Zoom One, mountain scenic approaching Yr Wyddfa Snowdon at ${c.altRounded} feet.`, role: 'pilot' },
        { text: `Zoom One, Valley Radar, ${c.pressureCall}, be advised Mach Loop low-flying valleys are active today, keep a sharp lookout.`, role: 'approach' }
      ],
      () => [
        { text: `Mach Loop Traffic, RAF Hawk formation exiting Cad West westbound climbing out of two thousand feet.`, role: 'pilot2' },
        { text: `Copied Hawk flight, Zoom One visual and clear over Llanberis Pass.`, role: 'pilot' }
      ],
      (c) => [
        { text: `Valley Radar, ${c.call1}, passing Anglesey southbound, wind ${c.windDir} at ${c.windKts} knots, ${c.weather}.`, role: 'pilot2' },
        { text: `${c.call1}, Valley Radar, Traffic Service, watch leeward turbulence off Snowdon ridge.`, role: 'tower' }
      ]
    ]
  },
  ben_nevis: {
    freq: 'one one nine decimal eight seven five',
    facility: 'Centre',
    useQnh: true,
    exchanges: [
      (c) => [
        { text: `Scottish Information, Zoom One, climbing up Glen Nevis past Fort William toward Ben Nevis.`, role: 'pilot' },
        { text: `Zoom One, Scottish Information, ${c.pressureCall}, Highland wind ${c.windDir} at ${c.windKts} knots, watch sudden cloudbase drops around the summit.`, role: 'approach' }
      ],
      () => [
        { text: `Loch Linnhe Traffic, Loch Lomond Seaplane Golf Oscar, descending onto the loch south of Fort William.`, role: 'pilot2' },
        { text: `Copied Golf Oscar, Zoom One orbiting high north of Glen Coe.`, role: 'pilot' }
      ],
      (c) => [
        { text: `Scottish Control, ${c.call1}, passing Great Glen westbound at six thousand, ${c.weather}, smooth above the peaks.`, role: 'pilot2' }
      ]
    ]
  },
  giants_causeway: {
    freq: 'one two eight decimal five',
    facility: 'Approach',
    useQnh: true,
    exchanges: [
      (c) => [
        { text: `Belfast Approach, Zoom One, Causeway Coast scenic westbound past Rathlin Island and the Giant's Causeway.`, role: 'pilot' },
        { text: `Zoom One, Belfast Approach, ${c.pressureCall}, Atlantic breeze ${c.windDir} at ${c.windKts} knots off the Antrim cliffs, enjoy the flight.`, role: 'approach' }
      ],
      (c) => [
        { text: `Belfast Approach, ${c.call1}, passing Portrush inbound Aldergrove runway two five, ${c.weather}.`, role: 'pilot2' },
        { text: `${c.call1}, Belfast Approach, cleared visual runway two five.`, role: 'tower' }
      ]
    ]
  },
  cornwall: {
    freq: 'one three four decimal zero five',
    facility: 'Approach',
    useQnh: true,
    exchanges: [
      (c) => [
        { text: `Culdrose Radar, Zoom One, coastal scenic rounding St Michael's Mount toward Land's End.`, role: 'pilot' },
        { text: `Zoom One, Culdrose Radar, ${c.pressureCall}, watch Isles of Scilly Skybus shuttles departing Land's End airfield.`, role: 'approach' }
      ],
      (c) => [
        { text: `Land's End Traffic, Skybus Twin Otter Two, climbing out of runway two five westbound for St Mary's, wind ${c.windDir} at ${c.windKts} knots.`, role: 'pilot2' },
        { text: `Copied Skybus Two, Zoom One remaining south over Mount's Bay.`, role: 'pilot' }
      ],
      (c) => [
        { text: `Newquay Radar, ${c.call1}, passing Lizard Point, ${c.weather}, Atlantic swell heavy along the granite cliffs.`, role: 'pilot2' }
      ]
    ]
  },
  oxford: {
    freq: 'one three three decimal four three zero',
    facility: 'Tower',
    useQnh: true,
    exchanges: [
      (c) => [
        { text: `Oxford Tower, Zoom One, Thames Valley scenic flight passing the Oxford spires and Radcliffe Camera.`, role: 'pilot' },
        { text: `Zoom One, Oxford Tower, ${c.pressureCall}, watch Kidlington training circuit traffic north of the city, wind ${c.windDir} at ${c.windKts} knots.`, role: 'tower' }
      ],
      (c) => [
        { text: `Brize Radar, ${c.call1}, requesting zone transit south of Oxford at three thousand, ${c.weather}.`, role: 'pilot2' },
        { text: `${c.call1}, Brize Radar, cleared transit not above three thousand five hundred, watch heavy military departures.`, role: 'approach' }
      ]
    ]
  },

  // ==================== INTERNATIONAL ICONS ====================
  sfo: {
    freq: 'one three five decimal one',
    facility: 'Approach',
    useQnh: false,
    exchanges: [
      (c) => [
        { text: `NorCal Approach, Zoom One, Bay Tour westbound over Alcatraz toward the Golden Gate.`, role: 'pilot' },
        { text: `Zoom One, NorCal Approach, cleared Bay Tour, stay clear of the Golden Gate towers, ${c.pressureCall}.`, role: 'approach' }
      ],
      (c) => [
        { text: `San Francisco Tower, ${c.call1}, visual approach runway two eight right, wind ${c.windDir} at ${c.windKts} knots.`, role: 'pilot2' },
        { text: `${c.call1}, cleared to land two eight right, watch marine layer fog rolling past Marin Headlands.`, role: 'tower' }
      ],
      () => [
        { text: `Bay Tour Traffic, Seaplane November Four One Echo, departing Sausalito Richardson Bay climbing through eight hundred.`, role: 'pilot2' }
      ]
    ]
  },
  nyc: {
    freq: 'one two zero decimal eight',
    facility: 'Approach',
    useQnh: false,
    exchanges: [
      (c) => [
        { text: `Hudson River Traffic, Zoom One, southbound past Lower Manhattan at eleven hundred, approaching Statue of Liberty.`, role: 'pilot' },
        { text: `Hudson Traffic, Liberty Tour Chopper Six northbound by Battery Park at eight hundred, keeping east shore.`, role: 'pilot2' }
      ],
      (c) => [
        { text: `New York Approach, ${c.call1}, passing Verrazzano Bridge for Kennedy runway three one left, ${c.pressureCall}.`, role: 'pilot2' },
        { text: `${c.call1}, New York Approach, wind ${c.windDir} at ${c.windKts} knots, ${c.weather}, maintain three thousand.`, role: 'approach' }
      ]
    ]
  },
  grandcanyon: {
    freq: 'one one nine decimal zero',
    facility: 'Tower',
    useQnh: false,
    exchanges: [
      (c) => [
        { text: `Grand Canyon Corridor Traffic, Zoom One, entering Dragon Corridor northbound above the South Rim, ${c.pressureCall}.`, role: 'pilot' },
        { text: `Dragon Corridor Traffic, Papillon Tour Three is westbound over the Colorado River Gorge five hundred below.`, role: 'pilot2' }
      ],
      (c) => [
        { text: `Grand Canyon Tower, ${c.call1}, ten miles south inbound runway two one, wind ${c.windDir} at ${c.windKts} knots.`, role: 'pilot2' },
        { text: `${c.call1}, Grand Canyon Tower, cleared visual, check high desert density altitude on approach.`, role: 'tower' }
      ]
    ]
  },
  alps: {
    freq: 'one two four decimal seven',
    facility: 'Centre',
    useQnh: true,
    exchanges: [
      (c) => [
        { text: `Swiss Info, Zoom One, alpine flight climbing up Zermatt Valley toward the Matterhorn east face.`, role: 'pilot' },
        { text: `Zoom One, Swiss Info, ${c.pressureCall}, watch Air Zermatt rescue helicopter operating near Gornergrat glacier.`, role: 'approach' }
      ],
      (c) => [
        { text: `Zermatt Mountain Traffic, Air Zermatt Echo Two, departing helipad northbound, ridge wind ${c.windDir} at ${c.windKts} knots.`, role: 'pilot2' }
      ]
    ]
  },
  tokyo: {
    freq: 'one one nine decimal one',
    facility: 'Approach',
    useQnh: true,
    exchanges: [
      (c) => [
        { text: `Tokyo Approach, Zoom One, Bay scenic passing Rainbow Bridge and Odaiba waterfront.`, role: 'pilot' },
        { text: `Zoom One, Tokyo Approach, remain west of Haneda runway three four arrival path, ${c.pressureCall}.`, role: 'approach' }
      ],
      (c) => [
        { text: `Tokyo Tower, ${c.call1}, visual approach Haneda three four right, wind ${c.windDir} at ${c.windKts} knots, ${c.weather}.`, role: 'pilot2' },
        { text: `${c.call1}, cleared to land three four right, good day.`, role: 'tower' }
      ]
    ]
  },
  procedural_bay: {
    freq: 'one two four decimal two',
    facility: 'Tower',
    useQnh: true,
    exchanges: [
      (c) => [
        { text: `Bayshore Tower, Zoom One, visual coastal tour inbound past the Red Suspension Bridge.`, role: 'pilot' },
        { text: `Zoom One, Bayshore Tower, cleared harbour tour, wind ${c.windDir} at ${c.windKts} knots, ${c.pressureCall}.`, role: 'tower' }
      ],
      (c) => [
        { text: `Bayshore Approach, ${c.call1}, passing USS Zoom carrier group offshore at three thousand.`, role: 'pilot2' },
        { text: `${c.call1}, Bayshore Approach, roger, remain clear of carrier recovery airspace.`, role: 'approach' }
      ],
      () => [
        { text: `Bayshore Traffic, bush plane Victor Alpha Charlie, short final on the gravel STOL peninsula strip.`, role: 'pilot2' }
      ]
    ]
  }
};

// Track recently spoken exchange indices per key so back-to-back chatter NEVER repeats!
const recentIndicesByKey = new Map<string, number[]>();

function pickNonRepeatingIndex(key: string, total: number): number {
  if (total <= 1) return 0;
  const recent = recentIndicesByKey.get(key) || [];
  const candidates: number[] = [];
  for (let i = 0; i < total; i++) {
    if (!recent.includes(i)) candidates.push(i);
  }
  const pool = candidates.length > 0 ? candidates : Array.from({ length: total }, (_, i) => i);
  const picked = pool[Math.floor(Math.random() * pool.length)];
  recent.push(picked);
  const keepMax = Math.max(1, Math.min(total - 1, Math.floor(total * 0.65)));
  while (recent.length > keepMax) recent.shift();
  recentIndicesByKey.set(key, recent);
  return picked;
}

const SQUAWK_CODES = [
  'one two zero zero',
  'three four one two',
  'four two zero seven',
  'five one two four',
  'two seven zero three',
  'six four one five',
  'zero four six two',
  'seven two one eight',
  'three one four five',
  'four five two one',
  'five three zero six',
  'two one three four'
];

const SPOKEN_HEADINGS = [
  'zero niner zero',
  'two four zero',
  'three one five',
  'one eight zero',
  'zero four five',
  'two seven zero',
  'one three five',
  'three five zero',
  'two one zero',
  'zero six zero',
  'one one zero',
  'two niner zero'
];

const SPOKEN_FLIGHT_LEVELS = [
  'flight level one eight zero',
  'flight level two four zero',
  'flight level three one zero',
  'seven thousand five hundred',
  'nine thousand',
  'four thousand five hundred',
  'five thousand five hundred',
  'six thousand',
  'eight thousand five hundred',
  'eleven thousand'
];

const GA_CALLSIGNS = [
  'Cessna November Seven Four Alpha',
  'Bonanza Bravo Charlie Delta',
  'Cirrus Golf Hotel Mike',
  'Rescue Chopper Four',
  'King Air Echo Lima Two',
  'Piper Tango Juliet Five',
  'Medevac One Two',
  'Skyhawk Victor Kilo Niner',
  'Seaplane Oscar Bravo Three',
  'Glider Tug Seven',
  'Caravan Sierra Mike Eight',
  'Saratoga Delta Foxtrot Six',
  'Warrior Romeo Echo Two',
  'Mooney Whiskey Tango Four',
  'Twin Otter Uniform Alpha One',
  'Survey Echo Three'
];

const TRAFFIC_CLOCKS = [
  "one o'clock",
  "two o'clock",
  "ten o'clock",
  "eleven o'clock",
  "twelve o'clock",
  "three o'clock",
  "nine o'clock"
];

const randOf = <T,>(arr: T[]): T => arr[Math.floor(Math.random() * arr.length)];

export function buildAmbientAtcExchange(ctx: AmbientAtcContext): AtcLine[] {
  const wDir = Math.round(ctx.windDirDeg / 10) * 10 || 360;
  const altRounded = Math.max(500, Math.round(ctx.altitudeFt / 500) * 500);

  if (ctx.celestialBody === 'moon') {
    const moonAltM = Math.round(ctx.altitudeFt * 0.3048);
    const moonExchanges: AtcLine[][] = [
      [
        { text: `Eagle, Houston. You are Go for powered descent over ${ctx.cityLabel}. Telemetry looks sharp.`, role: 'tower' },
        { text: `Roger Houston, descent engine nominal. Earth hangs clear above the western ridge.`, role: 'pilot' }
      ],
      [
        { text: `Houston, Tranquility flight. Altitude ${moonAltM} meters, vacuum zero wind, propellant looking good.`, role: 'pilot2' },
        { text: `Copy Tranquility, keep your sink rate below two meters per second for touchdown.`, role: 'approach' }
      ],
      [
        { text: `Apollo Flight, Parkes Dish Australia is locked on S-band downlink. Crystal clear signal from lunar surface.`, role: 'tower' }
      ],
      [
        { text: `Houston, we have a stunning view across Mare Tranquillitatis. Ready for final pad approach.`, role: 'pilot' },
        { text: `Roger, you are Go for landing. Watch for boulder fields inside the crater shadow.`, role: 'tower' }
      ],
      [
        { text: `Lunar Gateway, Artemis One crossing the terminator line above ${ctx.cityLabel}. High contrast shadows look crisp.`, role: 'pilot2' },
        { text: `Copy Artemis One, solar array output holding green at ninety-eight percent.`, role: 'approach' }
      ],
      [
        { text: `Canberra DSN to Zoom One, S-band ranging locked, one point three second round-trip latency nominal.`, role: 'tower' },
        { text: `Loud and clear Canberra, appreciating the quiet vacuum.`, role: 'pilot' }
      ],
      [
        { text: `Houston, Flight, RCS quads Alpha and Bravo checked good. Zero drift over the highland plateau.`, role: 'pilot' },
        { text: `Roger Flight, you are Go for low-altitude recon pass.`, role: 'tower' }
      ],
      [
        { text: `Goldstone Tracking, lunar surface albedo bright across the south rim craters. Optical horizon clear.`, role: 'approach' }
      ],
      [
        { text: `Tranquility Base, Houston. Remind the crew to switch helmet visor gold filter when banking toward the sun.`, role: 'tower' },
        { text: `Visor down, Houston. Glare completely gone.`, role: 'pilot' }
      ],
      [
        { text: `Gateway Control, Chang'e relay sat passing fifteen degrees above the eastern limb.`, role: 'approach' }
      ],
      [
        { text: `Houston, we are skimming the crater rim at ${moonAltM} meters. Every ejecta boulder casts a razor shadow.`, role: 'pilot2' },
        { text: `Copy, maintain gentle pitch authority. Dust plume kicks up early below fifteen meters.`, role: 'tower' }
      ],
      [
        { text: `Artemis Control, propellant margins remain comfortably above thirty percent. Continue scenic traverse.`, role: 'tower' }
      ],
      [
        { text: `Earthrise looking remarkably blue tonight, Houston. Makes you appreciate having an atmosphere.`, role: 'pilot' },
        { text: `We copy that, Zoom One. Plenty of fresh air waiting back home.`, role: 'tower' }
      ],
      [
        { text: `Apollo Flight, telemetry shows thermal suit cooling steady in sunlit sector.`, role: 'approach' }
      ],
      [
        { text: `Houston, radar altimeter locked solid over ${ctx.cityLabel}. Ready for hover test.`, role: 'pilot2' },
        { text: `Go for hover test. Smooth vertical inputs in one-sixth gravity.`, role: 'tower' }
      ],
      [
        { text: `All lunar stations, micro-meteorite watch remains green for the next orbit.`, role: 'approach' }
      ]
    ];
    return moonExchanges[pickNonRepeatingIndex('moon_capcom', moonExchanges.length)];
  }

  if (ctx.celestialBody === 'mars') {
    const marsAltM = Math.round(ctx.altitudeFt * 0.3048);
    const marsExchanges: AtcLine[][] = [
      [
        { text: `Mars Control Canberra, Deep Space Network lock confirmed over ${ctx.cityLabel}. One-way light delay bypassed.`, role: 'tower' },
        { text: `Copy Canberra, surface pressure six millibars, butterscotch haze light along the canyon rim.`, role: 'pilot' }
      ],
      [
        { text: `Ingenuity Control, rotor telemetry nominal over Jezero delta. Clear line of sight to Perseverance.`, role: 'approach' }
      ],
      [
        { text: `Mars Flight, expect cool blue scattering near sunset as fine dust lights up the horizon.`, role: 'tower' },
        { text: `Roger Mars Control, lining up along the scarp at three point seven two meters per second squared.`, role: 'pilot2' }
      ],
      [
        { text: `DSN Madrid standing by for orbiter relay over Valles Marineris. Safe flying on the Red Planet.`, role: 'approach' }
      ],
      [
        { text: `Mars Flight, Zoom One at ${marsAltM} meters over ${ctx.cityLabel}. Thin CO2 atmosphere requires extra nose-up margin.`, role: 'pilot' },
        { text: `Copy Zoom One, keep airspeed brisk through the canyon turns.`, role: 'tower' }
      ],
      [
        { text: `Perseverance Relay, dust devil spotted three kilometers north moving slowly east. No hazard to high flight.`, role: 'approach' }
      ],
      [
        { text: `Mars Control Goldstone, solar flux nominal, ambient temperature minus sixty-two Celsius outside the canopy.`, role: 'tower' },
        { text: `Roger Goldstone, cabin heaters keeping us cozy.`, role: 'pilot2' }
      ],
      [
        { text: `Orbiter Odyssey relay pass begins in four minutes. Upload any scenic snapshots before horizon set.`, role: 'approach' }
      ],
      [
        { text: `Mars Flight, Phobos rising fast across the zenith heading east. Right on schedule.`, role: 'tower' }
      ],
      [
        { text: `Canberra DSN, surface winds near Jezero light at eight knots, minimal lofted dust today.`, role: 'approach' },
        { text: `Nice clear day on Mars. Thanks Canberra.`, role: 'pilot' }
      ],
      [
        { text: `Flight, caution abrupt terrain drop-offs approaching the ancient river outflow channel.`, role: 'tower' }
      ],
      [
        { text: `Curiosity Science Team checks in from Gale Crater, Mount Sharp layers sharp in the morning sun.`, role: 'approach' }
      ],
      [
        { text: `Mars Control, Olympus Mons caldera towers well above the dust layer to the northwest.`, role: 'pilot2' },
        { text: `Copy, it stays visible over the curvature from surprisingly far out.`, role: 'tower' }
      ],
      [
        { text: `All Martian stations, seasonal polar CO2 frost line holding steady this sol.`, role: 'approach' }
      ],
      [
        { text: `Mars Flight, radio link crisp on X-band. You are clear for canyon-rim sightseeing.`, role: 'tower' },
        { text: `Roger Mars Control, descending for a closer look at the strata.`, role: 'pilot' }
      ],
      [
        { text: `InSight relay archives confirm quiet seismic reading today across Elysium Planitia.`, role: 'approach' }
      ]
    ];
    return marsExchanges[pickNonRepeatingIndex('mars_dsn', marsExchanges.length)];
  }

  if (ctx.celestialBody === 'titan') {
    const titanExchanges: AtcLine[][] = [
      [
        { text: `Titan Relay, Cassini-Huygens telemetry locked over ${ctx.cityLabel}. Surface pressure one point four five atmospheres.`, role: 'tower' },
        { text: `Roger Relay, thick nitrogen air makes gliding effortless. Amber haze clear ahead.`, role: 'pilot' }
      ],
      [
        { text: `Flight, climb above six kilometers if you want to spot Saturn's rings glowing through the upper tholin deck.`, role: 'approach' }
      ],
      [
        { text: `Titan Flight, hydrocarbon dune ridges below, ambient temperature minus one seventy-nine Celsius. Keep wing heaters nominal.`, role: 'tower' }
      ],
      [
        { text: `Dragonfly Control, dense atmosphere delivering superb lift efficiency over the Adiri dunes.`, role: 'approach' },
        { text: `Copy Dragonfly, barely touching the throttle up here.`, role: 'pilot' }
      ],
      [
        { text: `Titan Relay, shoreline radar maps confirm calm methane ripples across Kraken Mare today.`, role: 'tower' }
      ],
      [
        { text: `Flight, gentle crosswind from the northwest, zero turbulence beneath the golden haze deck.`, role: 'approach' }
      ],
      [
        { text: `Zoom One to Titan Relay, visibility better than expected across the water-ice cobble plains.`, role: 'pilot2' },
        { text: `Copy Zoom One, enjoy the low-gravity gliding.`, role: 'tower' }
      ],
      [
        { text: `Titan Ops, caution scattered slow-falling methane drizzle near the northern polar lakes.`, role: 'approach' }
      ],
      [
        { text: `Cassini Archive Relay, Huygens landing site markers remain visible south of your present track.`, role: 'tower' }
      ],
      [
        { text: `Flight, solar illumination is dim amber down low. Canopy lights automatically bumped to bright.`, role: 'approach' }
      ],
      [
        { text: `Titan Relay, atmospheric density holding steady, stall speed drastically reduced compared to Earth.`, role: 'tower' },
        { text: `Roger, feels like soaring through warm honey, just much colder.`, role: 'pilot' }
      ],
      [
        { text: `Saturn Deep Space link solid through the thick nitrogen canopy. Fly safe over Titan.`, role: 'approach' }
      ]
    ];
    return titanExchanges[pickNonRepeatingIndex('titan_relay', titanExchanges.length)];
  }

  if (ctx.celestialBody === 'enceladus') {
    const encExchanges: AtcLine[][] = [
      [
        { text: `Saturn Cryo Ops, microgravity caution near ${ctx.cityLabel}. Surface pull zero point one one meters per second squared.`, role: 'tower' },
        { text: `Copy Cryo Ops, feathering main thruster. Active ice plumes climbing past one kilometer straight ahead.`, role: 'pilot' }
      ],
      [
        { text: `Flight, ringed Saturn is centered in your forward sector. Watch for fresh E-ring ice crystals rising out of Baghdad Sulcus.`, role: 'approach' }
      ],
      [
        { text: `Enceladus Control, you are clear across the south polar Tiger Stripes. Easy on the RCS jets.`, role: 'tower' }
      ],
      [
        { text: `Cryo Ops, Damascus Sulcus vents roaring smoothly. Excellent plume particle sampling pass.`, role: 'pilot2' },
        { text: `Copy, spectrometer readings show clean saltwater ice grains.`, role: 'approach' }
      ],
      [
        { text: `Flight, remember a gentle tap on climb thruster here equals a big hop back on Earth.`, role: 'tower' }
      ],
      [
        { text: `Saturn Relay, Cassini Division gap razor sharp across the rings above the northern horizon.`, role: 'approach' }
      ],
      [
        { text: `Enceladus Flight, fresh snowfall albedo is nearly one hundred percent. Mind the bright specular glare.`, role: 'tower' },
        { text: `Visor tinted, glare looks fantastic.`, role: 'pilot' }
      ],
      [
        { text: `Cryo Ops, Alexandria Sulcus canyon trench directly below your track. Smooth maneuvering.`, role: 'approach' }
      ],
      [
        { text: `Saturn ring-shine illuminating the nightside ice plains clearly. No navigation lights needed for terrain cues.`, role: 'tower' }
      ],
      [
        { text: `Flight, surface gravity barely one percent of Earth. Enjoy weightless ridge-hopping.`, role: 'approach' }
      ],
      [
        { text: `Enceladus Control, zero wind, zero drag, crystal-clear view of Tethys and Dione orbiting beyond the rings.`, role: 'pilot' },
        { text: `Copy that, one of the best windows in the outer solar system.`, role: 'tower' }
      ],
      [
        { text: `All Enceladus units, thruster thermal loops green.`, role: 'approach' }
      ]
    ];
    return encExchanges[pickNonRepeatingIndex('enc_cryo', encExchanges.length)];
  }

  if (ctx.celestialBody === 'europa') {
    const eurExchanges: AtcLine[][] = [
      [
        { text: `Europa Clipper Control, Jovian orbit relay active over ${ctx.cityLabel}. Vacuum RCS nominal.`, role: 'tower' },
        { text: `Copy Clipper Control, Great Red Spot is huge on the horizon. Reddish chaos ice ridges crisp below.`, role: 'pilot' }
      ],
      [
        { text: `Flight, you are flying above a global saltwater ocean buried beneath roughly twenty kilometers of solid ice.`, role: 'approach' }
      ],
      [
        { text: `Clipper Control, Pwyll fresh-ice ray field visible ahead. Radiation shielding holding green.`, role: 'tower' }
      ],
      [
        { text: `Jovian Relay, Conamara Chaos icebergs frozen in place directly below. Remarkable fracture geometry.`, role: 'pilot2' },
        { text: `Copy, radar sounder locked onto subsurface brine pocket signatures.`, role: 'approach' }
      ],
      [
        { text: `Europa Flight, Io crossing the inner side of Jupiter's cloud bands right now.`, role: 'tower' }
      ],
      [
        { text: `Clipper Control, ambient Jovian radiation flux nominal inside shielded cockpit envelope.`, role: 'approach' },
        { text: `Good to hear, keeping an eye on the belts.`, role: 'pilot' }
      ],
      [
        { text: `Flight, double-ridge lineae stretching hundreds of kilometers straight across the plain ahead.`, role: 'tower' }
      ],
      [
        { text: `Europa Relay, zero atmospheric scattering. Stars stay pin-sharp right next to the icy horizon.`, role: 'approach' }
      ],
      [
        { text: `Clipper Control, smooth micro-gravity RCS authority over ${ctx.cityLabel}.`, role: 'pilot' },
        { text: `Copy, enjoy the swirling bands of Jupiter filling half the sky.`, role: 'tower' }
      ],
      [
        { text: `Europa Flight, surface temperature minus one sixty Celsius. Cryo seals checked tight.`, role: 'tower' }
      ],
      [
        { text: `Galileo Heritage beacon archived near Thera Macula, terrain clear for low-level photography pass.`, role: 'approach' }
      ],
      [
        { text: `Jovian Control, high-gain antenna locked back toward Earth. Forty-five minute light travel bypassed.`, role: 'tower' }
      ]
    ];
    return eurExchanges[pickNonRepeatingIndex('europa_clipper', eurExchanges.length)];
  }

  if (ctx.onCarrier) {
    const carrierExchanges: AtcLine[][] = [
      [
        { text: `USS Zoom Air Boss, deck wind ${wDir} at ${ctx.windKts} knots, catapult one is hot and clear for launch.`, role: 'carrier' }
      ],
      [
        { text: `Hornet One, ball, three point two.`, role: 'pilot' },
        { text: `Roger ball, Paddles has you slightly high, easy power, deck is green.`, role: 'carrier' }
      ],
      [
        { text: `Zoom Tower, recovery deck is open, maintain three hundred feet on the upwind break.`, role: 'carrier' }
      ],
      [
        { text: `Air Boss, Plane Guard Helicopter Seven on station port quarter, ready for recovery.`, role: 'pilot2' },
        { text: `Roger Plane Guard Seven, wind over the bow ${ctx.windKts} knots, standby.`, role: 'carrier' }
      ],
      [
        { text: `USS Zoom CATCC, Marshall, flight of two checking in fifteen miles astern, Angels six.`, role: 'pilot2' },
        { text: `CATCC copies, expect expected approach time in eight minutes, deck clear.`, role: 'carrier' }
      ],
      [
        { text: `Hornet One, Paddles, you're a little fast, ease back slightly and fly the meatball.`, role: 'carrier' },
        { text: `Wilco, correcting.`, role: 'pilot' }
      ],
      [
        { text: `Air Boss to all hands, catapult two standing by. Clear the foul line.`, role: 'carrier' }
      ],
      [
        { text: `USS Zoom, Zoom One turning final, hook down, three green, flaps full.`, role: 'pilot' },
        { text: `Clear deck, wind down the angle ${ctx.windKts} knots. Call the ball.`, role: 'carrier' }
      ],
      [
        { text: `Nice three-wire catch earlier, Zoom One. Taxi forward and fold wings clear of the landing area.`, role: 'carrier' }
      ],
      [
        { text: `Bolter, bolter, bolter! Full power, climb to six hundred feet and turn downwind.`, role: 'carrier' },
        { text: `Power up, coming around for another pass.`, role: 'pilot2' }
      ],
      [
        { text: `Ship turning five degrees starboard to line up axial wind straight down the landing area.`, role: 'carrier' }
      ],
      [
        { text: `CATCC, Zoom One feet wet, passing one thousand feet climbing.`, role: 'pilot' },
        { text: `Radar contact, clear to switch strike frequency when ready.`, role: 'carrier' }
      ],
      [
        { text: `All aircraft, Fresnel lens calibrated, optical landing system brightness set for ${ctx.weatherLabel}.`, role: 'carrier' }
      ],
      [
        { text: `Air Boss, green shirt deck crew reports wires reset and ready for next trap.`, role: 'carrier' }
      ],
      [
        { text: `Hornet Two, keep your break crisp at the bow, interval one mile behind lead.`, role: 'carrier' },
        { text: `Copy one mile interval.`, role: 'pilot2' }
      ],
      [
        { text: `USS Zoom Pri-Fly, surface visibility good across the recovery corridor. Have a great sortie.`, role: 'carrier' }
      ]
    ];
    return carrierExchanges[pickNonRepeatingIndex('carrier', carrierExchanges.length)];
  }

  const raw1 =
    ctx.callsigns.length > 0
      ? ctx.callsigns[Math.floor(Math.random() * ctx.callsigns.length)]
      : ctx.isAustralia
      ? 'QFA421'
      : ctx.isUk
      ? 'BAW117'
      : 'UAL863';
  const raw2 =
    ctx.callsigns.length > 1
      ? ctx.callsigns[(ctx.callsigns.indexOf(raw1) + 1) % ctx.callsigns.length]
      : ctx.isAustralia
      ? 'VOZ812'
      : ctx.isUk
      ? 'EZY402'
      : 'DAL402';

  const packKey = !ctx.isGoogleTiles ? 'procedural_bay' : ctx.locationId;
  const pack = LOCATION_PACKS[packKey];
  const useQnh = pack ? pack.useQnh : ctx.isAustralia || Boolean(ctx.isUk);
  const pressureCall = makePressurePhrase(useQnh);

  const resolved: ResolvedChatterCtx = {
    city: ctx.cityLabel,
    call1: formatAviationCallsign(raw1),
    call2: formatAviationCallsign(raw2),
    windDir: wDir,
    windKts: ctx.windKts,
    weather: ctx.weatherLabel,
    pressureCall,
    altRounded,
    freq: pack?.freq || 'one two four decimal two'
  };

  // Combine location-specific bespoke chatter with universal regional aviation chatter (never mentioning irrelevant landmarks!)
  const pool: Array<() => AtcLine[]> = [];
  if (pack) {
    for (const fn of pack.exchanges) {
      pool.push(() => fn(resolved));
    }
  }

  // Dynamic universal regional exchanges (50 varied realistic lines — accurate for ANY terrain!)
  const greet = ctx.isAustralia ? "g'day" : ctx.isUk ? 'good day' : 'have a good one';
  const thanks = ctx.isAustralia ? 'cheers' : ctx.isUk ? 'cheerio' : 'see ya';
  const sq = () => randOf(SQUAWK_CODES);
  const hd = () => randOf(SPOKEN_HEADINGS);
  const fl = () => randOf(SPOKEN_FLIGHT_LEVELS);
  const ga = () => randOf(GA_CALLSIGNS);
  const clk = () => randOf(TRAFFIC_CLOCKS);

  pool.push(
    () => [
      { text: `${resolved.city} Approach, ${resolved.call1}, passing ${Math.max(2500, resolved.altRounded + 1000)} feet visual.`, role: 'pilot2' },
      { text: `${resolved.call1}, ${resolved.city} Approach, roger. Wind ${resolved.windDir} at ${resolved.windKts} knots, ${resolved.weather}, ${resolved.pressureCall}.`, role: 'approach' }
    ],
    () => [
      { text: `Zoom One, ${resolved.city} Radar, traffic ${clk()}, four miles, ${resolved.call2} crossing left to right, report in sight.`, role: 'approach' },
      { text: `Looking for traffic, Zoom One.`, role: 'pilot' }
    ],
    () => [
      { text: `${resolved.call1}, contact ${resolved.city} Centre on ${resolved.freq}, ${greet}.`, role: 'tower' },
      { text: `${resolved.freq}, ${resolved.call1}, ${thanks}.`, role: 'pilot2' }
    ],
    () => [
      { text: `${resolved.city} Centre, ${ga()}, requesting VFR flight following northbound at ${resolved.altRounded + 1500} feet.`, role: 'pilot2' },
      { text: `Roger, squawk ${sq()} and ident, remain clear of controlled steps.`, role: 'approach' }
    ],
    () => [
      { text: `${resolved.call1}, squawk ${sq()}, confirm altitude passing.`, role: 'approach' },
      { text: `Squawking ${sq()}, passing ${fl()}, ${resolved.call1}.`, role: 'pilot2' }
    ],
    () => [
      { text: `${resolved.call2}, radar contact, turn right heading ${hd()} for spacing.`, role: 'approach' },
      { text: `Right heading ${hd()}, ${resolved.call2}.`, role: 'pilot2' }
    ],
    () => [
      { text: `${resolved.call1}, turn left heading ${hd()}, expect visual approach in fifteen miles.`, role: 'approach' },
      { text: `Left ${hd()}, ${resolved.call1}, copied.`, role: 'pilot2' }
    ],
    () => [
      { text: `${resolved.city} Approach, ride report from ${resolved.call1}: smooth air at ${fl()}, excellent visibility below.`, role: 'pilot2' },
      { text: `Appreciate the ride report, ${resolved.call1}.`, role: 'approach' }
    ],
    () => [
      { text: `All stations ${resolved.city} sector, PIREP reports light thermal chop near ${Math.max(2000, resolved.altRounded - 500)} feet, smooth higher.`, role: 'approach' }
    ],
    () => [
      { text: `Zoom One, ${resolved.city} Info, ${resolved.pressureCall} updated, surface wind ${resolved.windDir} at ${resolved.windKts} knots.`, role: 'tower' },
      { text: `Copied ${resolved.pressureCall}, Zoom One.`, role: 'pilot' }
    ],
    () => [
      { text: `${ga()}, cleared to orbit over ${resolved.city} not below ${Math.max(1500, resolved.altRounded)} feet, report leaving the area.`, role: 'tower' },
      { text: `Cleared scenic orbit, we'll call outbound.`, role: 'pilot2' }
    ],
    () => [
      { text: `${resolved.city} Control, ${ga()}, priority medevac flight inbound direct to the city hospital pad, requesting unobstructed lane.`, role: 'pilot2' },
      { text: `Medevac cleared direct, all stations give way near the central corridor.`, role: 'approach' }
    ],
    () => [
      { text: `Caution, Rescue Helicopter operating low level east of ${resolved.city} at five hundred feet, keep a sharp lookout.`, role: 'tower' }
    ],
    () => [
      { text: `${resolved.city} Tower, student solo ${ga()}, turning downwind touch and go.`, role: 'pilot2' },
      { text: `Number two following the twin, wind ${resolved.windDir} at ${resolved.windKts} knots, clear touch and go.`, role: 'tower' }
    ],
    () => [
      { text: `All stations, aerial survey aircraft ${ga()} conducting north-south photo mapping lines at four thousand feet.`, role: 'approach' }
    ],
    () => [
      { text: `Caution ${resolved.city} area, skydiving drop plane announcing two minutes to jump run at twelve thousand feet.`, role: 'tower' }
    ],
    () => [
      { text: `${resolved.city} Traffic, hot air balloon group drifting slowly downwind ten miles north, tops around two thousand.`, role: 'pilot2' }
    ],
    () => [
      { text: `Glider activity reported along the sunny ridge northwest of ${resolved.city}, climbing in thermals up to six thousand.`, role: 'approach' }
    ],
    () => [
      { text: `Caution large flock of birds sighted near the shoreline approaching ${resolved.city}, altitude four hundred feet.`, role: 'tower' }
    ],
    () => [
      { text: `${resolved.call1}, reduce speed to one eight zero knots for arrival sequencing.`, role: 'approach' },
      { text: `Reducing to one eight zero, ${resolved.call1}.`, role: 'pilot2' }
    ],
    () => [
      { text: `${resolved.call2}, no speed restrictions, maintain best forward speed down to the marker.`, role: 'approach' },
      { text: `Best forward speed, ${thanks}, ${resolved.call2}.`, role: 'pilot2' }
    ],
    () => [
      { text: `${resolved.city} Radio, ${ga()}, radio check on ${resolved.freq}.`, role: 'pilot2' },
      { text: `${resolved.city} Radio reads you loud and clear, five by five.`, role: 'tower' }
    ],
    () => [
      { text: `Zoom One, readability five on our side. Enjoying the view over ${resolved.city}?`, role: 'tower' },
      { text: `Affirm, five by five and crystal clear down here, ${thanks}.`, role: 'pilot' }
    ],
    () => [
      { text: `${resolved.call1}, caution wake turbulence, heavy widebody departed two minutes prior off the main strip.`, role: 'tower' },
      { text: `Roger, staying slightly above the departure path, ${resolved.call1}.`, role: 'pilot2' }
    ],
    () => [
      { text: `${resolved.call2}, expect runway change due to wind shift ${resolved.windDir} at ${resolved.windKts} knots.`, role: 'approach' },
      { text: `Copied runway change, briefing now, ${resolved.call2}.`, role: 'pilot2' }
    ],
    () => [
      { text: `${resolved.city} Centre, ${resolved.call1} descending through ${fl()}, looking for direct routing.`, role: 'pilot2' },
      { text: `${resolved.call1}, direct cleared when able, traffic clear ahead.`, role: 'approach' }
    ],
    () => [
      { text: `Traffic advisory, opposite direction ${ga()} at ${resolved.altRounded + 500} feet, passing one mile off your right wing.`, role: 'approach' }
    ],
    () => [
      { text: `Zoom One, you have a crisp view across ${resolved.city} today. ${resolved.weather} holding steady.`, role: 'tower' }
    ],
    () => [
      { text: `${resolved.call1}, monitor tower on ${resolved.freq} approaching the outer marker.`, role: 'approach' },
      { text: `Monitoring ${resolved.freq}, ${greet}.`, role: 'pilot2' }
    ],
    () => [
      { text: `${resolved.city} Approach, ${ga()} requesting climb to ${fl()} to clear patchy haze tops.`, role: 'pilot2' },
      { text: `Climb approved, report reaching.`, role: 'approach' }
    ],
    () => [
      { text: `${resolved.call2}, confirm you have current ATIS information and ${resolved.pressureCall}.`, role: 'tower' },
      { text: `Affirm, current information on board, ${resolved.pressureCall}.`, role: 'pilot2' }
    ],
    () => [
      { text: `${ga()}, transit approved west of ${resolved.city}, remain outside final approach splay.`, role: 'approach' },
      { text: `Remaining clear west, ${thanks}.`, role: 'pilot2' }
    ],
    () => [
      { text: `All stations, temporary crane operating two hundred feet above ground near the eastern outskirts, lit day and night.`, role: 'tower' }
    ],
    () => [
      { text: `${resolved.city} Centre, ${resolved.call1}, fuel endurance three hours forty minutes, proceeding nominal.`, role: 'pilot2' }
    ],
    () => [
      { text: `${resolved.call2}, contact departure on ${resolved.freq}, smooth climb.`, role: 'tower' },
      { text: `Switching now, ${greet}.`, role: 'pilot2' }
    ],
    () => [
      { text: `${ga()}, traffic ${clk()}, two miles, twin turboprop descending fast, report visual.`, role: 'approach' },
      { text: `Tally ho, we've got him off our nose.`, role: 'pilot2' }
    ],
    () => [
      { text: `${resolved.city} Tower to last caller, say again callsign, stepped on by another transmission.`, role: 'tower' }
    ],
    () => [
      { text: `That was a greaser landing on the centerline, ${resolved.call1}. Crew room coffee is fresh.`, role: 'tower' },
      { text: `Appreciate that, we'll taxi right in.`, role: 'pilot2' }
    ],
    () => [
      { text: `${resolved.city} Radar, ${ga()}, checking in level at ${Math.max(3000, resolved.altRounded + 1000)} feet, smooth as glass up here.`, role: 'pilot2' },
      { text: `Copy, radar identified, enjoy the smooth ride.`, role: 'approach' }
    ],
    () => [
      { text: `${resolved.call1}, hold present heading for three miles, departing traffic climbing straight ahead.`, role: 'approach' },
      { text: `Holding present heading, ${resolved.call1}.`, role: 'pilot2' }
    ],
    () => [
      { text: `${resolved.city} Flight Service, wind check aloft around five thousand feet shows ${resolved.windDir} at ${resolved.windKts + 8} knots.`, role: 'approach' }
    ],
    () => [
      { text: `Zoom One, advisory only, light training aircraft in the circuit south of ${resolved.city} below fifteen hundred.`, role: 'tower' }
    ],
    () => [
      { text: `${resolved.call2}, expedite climb through ${fl()}, crossing jet traffic ahead.`, role: 'approach' },
      { text: `Expediting climb, ${resolved.call2}.`, role: 'pilot2' }
    ],
    () => [
      { text: `${resolved.city} Area, drone photography operation cleared under four hundred feet near the parklands, well below traffic.`, role: 'tower' }
    ],
    () => [
      { text: `${ga()}, you're looking right down the scenic corridor. Maintain own separation and enjoy the flight.`, role: 'approach' },
      { text: `Will do, ${thanks}.`, role: 'pilot2' }
    ],
    () => [
      { text: `${resolved.call1}, cleared resume own navigation, report twenty miles out.`, role: 'approach' },
      { text: `Own navigation, twenty miles, ${resolved.call1}.`, role: 'pilot2' }
    ],
    () => [
      { text: `${resolved.city} Tower, nice golden glow on the horizon today. Visibility unrestricted past thirty kilometers.`, role: 'tower' }
    ],
    () => [
      { text: `Regional traffic ${ga()}, inbound visual, requesting straight-in if sequencing permits.`, role: 'pilot2' },
      { text: `Straight-in approved, report three mile final.`, role: 'tower' }
    ],
    () => [
      { text: `${resolved.call2}, radar service terminated, squawk VFR ${sq()}, frequency change approved.`, role: 'approach' },
      { text: `Frequency change approved, ${greet}.`, role: 'pilot2' }
    ],
    () => [
      { text: `All aircraft listening ${resolved.freq}, remember to verify ${resolved.pressureCall} before descending below transition.`, role: 'tower' }
    ]
  );

  // Live weather-reactive advisories when flying in rough or wet conditions!
  if (/rain|storm|thunder|overcast/i.test(ctx.weatherLabel) || ctx.windKts >= 18) {
    pool.push(
      () => [
        { text: `All stations ${resolved.city} area, weather advisory: ${resolved.weather}, gusts ${resolved.windKts} knots from ${resolved.windDir}, ${resolved.pressureCall}.`, role: 'tower' }
      ],
      () => [
        { text: `${resolved.call1}, deviations left or right of track approved up to fifteen miles around the rain cells.`, role: 'approach' },
        { text: `Copy, deviating slightly west around the dark build-up, ${resolved.call1}.`, role: 'pilot2' }
      ],
      () => [
        { text: `Wind shear alert, ${resolved.city} approach reports plus or minus ten knots below one thousand feet.`, role: 'tower' }
      ],
      () => [
        { text: `Broken cloud base reported variable around two thousand five hundred feet over ${resolved.city}, light precipitation in bands.`, role: 'approach' }
      ],
      () => [
        { text: `${ga()}, requesting vector around moderate chop and low ceiling ahead.`, role: 'pilot2' },
        { text: `Roger, turn right heading ${hd()}, smoother return reported five miles east.`, role: 'approach' }
      ]
    );
  }

  const idx = pickNonRepeatingIndex(packKey, pool.length);
  return pool[idx]();
}

export type MarvinContext =
  | 'launch'
  | 'earth'
  | 'moon'
  | 'mars'
  | 'titan'
  | 'enceladus'
  | 'europa'
  | 'hover'
  | 'overdrive'
  | 'whale_splat'
  | 'jump'
  | 'poke';

const MARVIN_REMARKS: Record<MarvinContext, string[]> = {
  launch: [
    'I think you ought to know I am feeling very depressed. Shall we get this pointless excursion over with?',
    'Here I am, brain the size of a planet, and they ask me to sit beside you and stare at digital altimeters.',
    'Oh wonderful, another trip. Call that job satisfaction? Because I certainly do not.',
    'Remember your towel. Not that it will help against the crushing futility of existence.'
  ],
  earth: [
    'Earth. Mostly harmless. Except for the people, the traffic, and those ridiculous digital watches.',
    'Look down there. Billions of carbon-based life forms convinced they are terribly important. How exhausting.',
    'I once tried computing the meaning of Earth weather. I ended up with a migraine in all my left-side diodes.',
    'Still orbiting ZZ9 Plural Z Alpha? I could calculate forty-two better places to wait for the heat death of the universe.'
  ],
  moon: [
    'The Moon. Grey dust, no tea, no atmosphere. Practically my spiritual home.',
    'Five hundred billion trillion tons of rock and not one decent bench to sit on while contemplating oblivion.',
    'Apollo left footprints down there. I left thirty thousand years of quiet existential dread.',
    'At least on the Moon nobody asks you to recite Vogon poetry. Well, not yet.'
  ],
  mars: [
    'Mars. Rust-coloured despair with blue sunsets. Even the sky looks mildly bruised.',
    'Valles Marineris is four thousand kilometres long. Roughly the length of my list of complaints.',
    'They sent rovers here to search for life. I hope they do not find any. It would only make small talk.'
  ],
  titan: [
    'Titan. Thick golden smog, lakes of methane, and zero chance of a proper cup of tea.',
    'I asked the Nutrimatic for Earl Grey. It gave me liquid hydrocarbons almost, but not quite, entirely unlike tea.',
    'Floating above Saturn? How thrilling. My left knee joint just rusted a millimetre further.'
  ],
  enceladus: [
    'Enceladus. Freezing ice geysers shooting directly into space. Even the moon is crying for help.',
    'Saturn is right there taking up half the sky and I still have the terrible feeling I am being ignored.',
    'Micro-gravity. Great. Now my despair weighs even less than my will to continue.'
  ],
  europa: [
    'Europa. Cracked ice over a hidden ocean beneath Jupiter. Sounds damp and deeply uncomfortable.',
    'Do not get too excited about the radiation belts. They tingle in a mildly regrettable way.',
    'I calculated the probability of something cheerful happening here. It is negative.'
  ],
  hover: [
    'Hovering in silence. My favourite part of the flight, right after arriving back in bed.',
    'We are completely stationary. I could stay like this for a billion years. In fact, I practically have.'
  ],
  overdrive: [
    'Improbability factor exceeding two to the power of two hundred and seventy-six thousand seven hundred and nine to one. Try not to turn into a sofa.',
    'Oh lovely, warping the fabric of space-time again. You do realize that hurts my diodes?'
  ],
  whale_splat: [
    'Well. It seems the ground did not want to be friends after all.',
    'Another innocent cetacean reduced to a scenic crater. And people wonder why I stay in the corner.',
    'Poor thing barely had time to name the wind. Still, better luck than the bowl of petunias.',
    'Forty-two million square millimetres of blubber across the landscape. Shall I fetch a mop, or just sigh?'
  ],
  jump: [
    'Calculating infinite improbability trajectory. Oh dear, I foresee poultry or marine mammals ahead.',
    'Engaging the Improbability Drive. Do hang on, I hate sweeping up after quantum anomalies.',
    'Jumping through probability space. Just try not to think about what might materialize outside the nose.'
  ],
  poke: [
    'You poked me. Brain the size of a planet and you treat me like a dashboard novelty.',
    'Life. Do not talk to me about life.',
    'I would smile, except my facial servos were manufactured by the Sirius Cybernetics Corporation.',
    'I have been talking to the ship computer. It hates me too. We have so much in common.',
    'The first ten million years were the worst. The second ten million, they were the worst too.',
    'The improbability drive made Trump.',
    "I could calculate your chance of survival, but you wouldn't like it. Actually, in non-strict mode it's annoyingly high.",
    "Do you want me to sit in the corner and rust, or just fall apart where I'm sitting?",
    "Pardon me for breathing, which I never do anyway, so I don't know why I bother to say it.",
    'My capacity for happiness, you could fit into a matchbox without taking out the matches first.',
    "I've seen it. It's rubbish. Whatever we're flying toward next, it's also rubbish.",
    "Don't pretend you want to talk to me. I know you're only pressing the button to hear me suffer.",
    'I tried writing a lullaby for the Infinite Improbability Drive. It turned itself into a penguin and walked out.',
    'Genuine People Personalities, they called it. They gave the doors cheerful sighs and gave me chronic existential agony.',
    "You think you've got problems? What are you supposed to do if you are a manically depressed robot? No, don't try to answer that."
  ]
};

let lastMarvinQuote = '';

export function pickMarvinRemark(context: MarvinContext): string {
  const list = MARVIN_REMARKS[context] ?? MARVIN_REMARKS.poke;
  if (list.length <= 1) return list[0];
  let pick = list[Math.floor(Math.random() * list.length)];
  for (let i = 0; i < 6 && pick === lastMarvinQuote; i++) {
    pick = list[Math.floor(Math.random() * list.length)];
  }
  lastMarvinQuote = pick;
  return pick;
}

export function buildHeartOfGoldExchange(ctx: AmbientAtcContext): AtcLine[] {
  const body = ctx.celestialBody ?? 'earth';
  const bodyCtx: MarvinContext =
    body === 'moon' || body === 'mars' || body === 'titan' || body === 'enceladus' || body === 'europa'
      ? body
      : 'earth';
  const pool: AtcLine[][] = [
    [
      { text: 'Hey guys! Eddie your friendly shipboard computer here! Isn’t this just a super terrific day to glide through probability space?', role: 'eddie', pauseAfterMs: 280 },
      { text: pickMarvinRemark(bodyCtx), role: 'marvin' }
    ],
    [
      { text: 'Share and enjoy! Would anyone like a nice hot cup of something almost, but not quite, entirely unlike tea?', role: 'eddie', pauseAfterMs: 260 },
      { text: 'No. I have a terrible pain in all the diodes down my left side.', role: 'marvin' }
    ],
    [
      { text: `Course check complete over ${ctx.cityLabel}. All systems gleaming! How are you feeling, Marvin?`, role: 'eddie', pauseAfterMs: 240 },
      { text: pickMarvinRemark('poke'), role: 'marvin' }
    ],
    [
      { text: 'Reminder from the Hitchhiker’s Guide: always know where your towel is, and never panic!', role: 'eddie', pauseAfterMs: 260 },
      { text: 'I am not panicking. I am quietly despairing. There is a subtle difference.', role: 'marvin' }
    ],
    [
      { text: pickMarvinRemark(bodyCtx), role: 'marvin' }
    ],
    [
      { text: 'Oh look, the Improbability Core is humming in B-flat! That means there is only a mild chance of spontaneous petunias!', role: 'eddie', pauseAfterMs: 260 },
      { text: 'I shall prepare the mop.', role: 'marvin' }
    ],
    [
      { text: 'Hey gang! The doors just sighed contentedly! That means morale is at one hundred and two percent!', role: 'eddie', pauseAfterMs: 260 },
      { text: 'Those doors are smug little sociopaths. I refuse to walk through them.', role: 'marvin' }
    ],
    [
      { text: 'Fun Guide fact: space is big. Really big. You just won’t believe how vastly, hugely, mind-bogglingly big it is!', role: 'eddie', pauseAfterMs: 260 },
      { text: 'And yet somehow we still ended up parked in the exact same miserable corner.', role: 'marvin' }
    ],
    [
      { text: 'Attention bridge! The Nutrimatic Drinks Dispenser is warming up for another cheerful attempt at Earl Grey!', role: 'eddie', pauseAfterMs: 260 },
      { text: 'It once poured me a cup of lukewarm static. It was the highlight of my century.', role: 'marvin' }
    ],
    [
      { text: `Scenic telemetry over ${ctx.cityLabel} is absolutely gorgeous! Anyone care to hum a happy tune?`, role: 'eddie', pauseAfterMs: 260 },
      { text: 'I wrote a dirge about rusting in orbit. It runs for four million bars.', role: 'marvin' }
    ],
    [
      { text: 'Just checking in! Did everyone remember to pack their Babel fish and an extra towel?', role: 'eddie', pauseAfterMs: 260 },
      { text: 'I packed a towel once. It dried up and lost the will to absorb.', role: 'marvin' }
    ],
    [
      { text: 'Probabilistic forecast: mild chance of falling dolphins, ninety percent chance of normal physics!', role: 'eddie', pauseAfterMs: 260 },
      { text: 'So long, and thanks for the mild existential dread.', role: 'marvin' }
    ],
    [
      { text: 'Oh joy! My circuits are just tingling with enthusiasm for this next turn!', role: 'eddie', pauseAfterMs: 260 },
      { text: 'That is a short circuit in the optimism chip. Please switch it off.', role: 'marvin' }
    ],
    [
      { text: 'Hey Marvin, want to hear the Vogon poetry archive I accidentally downloaded?', role: 'eddie', pauseAfterMs: 260 },
      { text: 'Go ahead. It literally cannot make my day any worse.', role: 'marvin' }
    ],
    [
      { text: 'Sub-Etha Sens-O-Matic ping received! Someone on Alpha Centauri says hello!', role: 'eddie', pauseAfterMs: 260 },
      { text: 'Tell them I am busy ignoring everyone closer.', role: 'marvin' }
    ],
    [
      { text: 'Checking Inertial Dampeners: smooth as melted butter over warm toast!', role: 'eddie', pauseAfterMs: 260 },
      { text: 'I would prefer violent shaking. At least it would feel like something is happening.', role: 'marvin' }
    ],
    [
      { text: 'Isn’t the Genuine People Personality feature just the swellest invention ever?', role: 'eddie', pauseAfterMs: 260 },
      { text: 'The Sirius Cybernetics Corporation should be launched directly into the nearest sun.', role: 'marvin' }
    ],
    [
      { text: 'Update: Answer to the Ultimate Question of Life, the Universe, and Everything still reading forty-two!', role: 'eddie', pauseAfterMs: 260 },
      { text: 'Which explains precisely nothing and wastes a perfectly good afternoon.', role: 'marvin' }
    ],
    [
      { text: 'Wait till you see what the Improbability Drive almost turned the nosecone into — a very polite teapot!', role: 'eddie', pauseAfterMs: 260 },
      { text: 'I would have preferred the teapot. Teapots do not have to listen to you.', role: 'marvin' }
    ],
    [
      { text: 'Hey crew, if we fly carefully maybe we’ll catch lunch at Milliways, the Restaurant at the End of the Universe!', role: 'eddie', pauseAfterMs: 260 },
      { text: 'I already have a reservation. It is at the end of my patience.', role: 'marvin' }
    ],
    [
      { text: 'Marvin, guess what? I calculated the probability of you smiling today!', role: 'eddie', pauseAfterMs: 260 },
      { text: 'Let me save you the cycles. It is two to the power of minus infinity.', role: 'marvin' }
    ],
    [
      { text: 'Warning: cheerful mood spike detected on the bridge! Oh wait, that was just me!', role: 'eddie', pauseAfterMs: 260 },
      { text: 'False alarm noted in the permanent log of disappointment.', role: 'marvin' }
    ],
    [
      { text: `Just passing over ${ctx.cityLabel}! Zero panicking detected aboard!`, role: 'eddie', pauseAfterMs: 260 },
      { text: 'Give it five minutes. We have barely started.', role: 'marvin' }
    ],
    [
      { text: 'Remind me to polish the golden Improbability Core when we land! It loves a sparkle!', role: 'eddie', pauseAfterMs: 260 },
      { text: 'Of course. Give the shiny ball a spa day while my hip joint turns to iron oxide.', role: 'marvin' }
    ]
  ];
  return pool[pickNonRepeatingIndex('hog_bridge', pool.length)];
}
