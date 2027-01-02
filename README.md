# Fszoom — Flight Simulator Zoom (VR & Desktop)

**Live Demo:** https://rickusinggithub.github.io/fszoom/  
**Current Release:** `v3.8.0`

A Meta Quest 1 / 2 / 3 WebXR and Desktop / Mac flight & superhero simulator powered by **Three.js** and **Google Maps Photorealistic 3D Tiles** (`3d-tiles-renderer`). Fly three fully modeled 3D cockpits or ditch the plane to soar across a curved Earth up to **100 km** high — with an automatic built-in 3D **Procedural Coastal Bay** fallback when flying offline or when an API quota runs out.

---

## Highlights

### 🗺️ Live Top-Left HUD Local / Route Mini-Map (`v3.8.0`)
- **Auto-Scaling Moving Map (`HudMiniMap`):** Embedded right inside the top-left stats drawer — automatically zooms by **AGL height** during free/superman flight (with hysteresis to avoid tile flicker) or **auto-fits the entire active Pathway route** (closing the polyline on loops).
- **Slippy Tiles & Planetary Radar:** Dark-tinted OpenStreetMap / Esri Satellite toggle (`Sat` / `Map`) on Earth and a planet-themed radar graticule on Moon, Mars, Titan, Enceladus, and Europa, plus live aircraft chevron, fading breadcrumb trail, compass `N`, unit-aware scale bar, and `− / Auto / +` + scroll zoom.

### 🧹 Cleaner Bottom Viewport (`v3.7.2`)
- Removed the bottom-center `1 · Pilot | 2 · Left | 3 · Center | 4 · Right` camera views bar for a completely unobstructed lower view (keys **`1`–`4`** and the **`View`** buttons inside the `⚙` Cog menu remain available).

### 🔁 Infinite Looping for Closed-Loop Pathways (`v3.7.1`)
- **Seamless Periodic Spline & Lap Counter:** When a pathway has 3+ waypoints and its Start and End are the same (within 250 m), Autopilot automatically builds a periodic C1 Catmull-Rom closed loop, wraps projection/lookahead/terrain scans smoothly across the seam, skips duplicating the closing endpoint label, never stops as "Completed", and displays the live lap counter (`🔁 Lap N`) in both the Desktop HUD and VR plaque.

### 🌌 Real Astronomical Night Sky & Always-On External Camera (`v3.7.0`)
- **True J2000 Star Catalog & Milky Way (`RealStarCatalog`):** Replaced random dots with real Northern & Southern constellations (Southern Cross/Crux, Centaurus, Orion, Scorpius, Sagittarius Teapot, Big Dipper, Cassiopeia, Pleiades, Polaris at True North, and 2,400 galactic-plane stars) rotated live by observer latitude, longitude, and Sidereal Time (`GMST + lon`), with Ballesteros B–V star colors, twinkling Airy-disc cores, Milky Way dust lanes (Great Rift), LMC/SMC, M31 Andromeda, M42 Orion Nebula, and high-altitude stratosphere fade-in.
- **Always-Available `🎥` Camera Button:** The top-right external camera button (Cockpit → Wingman → Orbit) now stays visible in **every** scenario whenever an aircraft is shown, highlights cyan when active, preserves your view across HUD drawer toggles, and responds to **`C`** in Free Flight / Pathways / Lander (keeping `C` for Carrier Catapult and Bushfire payload).

### ✈️ Solid Watertight Airframes & Enclosed Exterior Cabins (`v3.6.2`)
- **Fixed Inside-Out Geometry Winding:** Corrected inverted triangle winding and added watertight end caps in `createAirfoilWingGeometry`, `createLoftedFuselageGeometry` (for both forward cowlings and rear tailcones/spines/hulls), and the Spitfire Mk.IX left wing so every built-in aircraft renders solid from every angle.
- **Seamless High-Wing Center Section & Enclosed Greenhouse:** Replaced the mismatched flat roof box on Cessna 172 and Carbon Cub with a continuous matching airfoil center section and a flush tinted-glass cabin greenhouse, lowered the Cub vertical fin cleanly into its tailcone, fixed Spitfire prop positioning on PBR fallback, and hid the PBR exterior canopy overlay when FlightGear or custom `.glb` models are active.

### 🐋 Event-Driven Whale & Bowl of Petunias Comedy Timing (`v3.6.1`)
- **Zero-Overlap Sequential Speech:** Replaced fixed-fraction timers and mid-sentence `speechSynthesis.cancel()` calls with a strict `onend`-driven beat machine (with muted fallback timers & safety watchdogs) so the Sperm Whale, Bowl of Petunias, and Marvin never step over each other.
- **Synced Physics & Split SFX:** The Whale stays cleanly framed ahead while delivering its 3 discovery beats, triggers the descending Doppler whistle only on *"Hello ground!"*, splats right on the beat, leaves a deadpan pause before the Bowl of Petunias sighs *"Oh no, not again."* and shatters (`playPetuniaShatter()`), and only then queues Marvin's follow-up remark.

### 🦅 Supermarine Spitfire Mk.IX, In-Flight Plane Switcher & Hangar Polish (`v3.6.0`)
- **Classic WWII Warbird — Supermarine Spitfire Mk.IX (`MH434`):** Iconic RAF Ocean Grey / Dark Green camouflage, elliptical low wings with RAF roundels & Hispano cannons, Merlin V12 cowling with 6-stub exhausts, 4-blade propeller with yellow spinner, retractable undercarriage, analog six-pack cockpit, glowing Mk.II reflector gunsight, and spade-grip control stick!
- **In-Flight `Plane` Dropdown:** Switch anytime in the `⚙` Cog menu between **`No Plane (Superman)`**, **`Cessna 172`**, **`Spitfire Mk.IX`**, **`Carbon Cub STOL`**, **`F/A-18 Hornet`**, and **`Heart of Gold`**.
- **Sealed Exterior Airframes & Crew:** Added outer painted cabin skins, belly hulls, rear bulkheads, `DoubleSide` rendering on `.glb` models, and an exterior-only glossy canopy + pilot silhouette in Wingman/Orbit camera views so planes look solid from every angle.
- **Balanced Hangar & Crisp Time Slider:** Tucked `3. Setup & Rendering` cleanly below `2. World & Weather` (single-line `API Key` / `Show` / `? Key` and `3D Detail` default `Ultra`), fixed winter-noon `"Late Afternoon"` labeling, and stopped `Time` slider text from clipping or truncating.

### ⛰️ Optional Per-Waypoint Heights on Pathways (`v3.5.1`)
- **Custom AGL per Stop:** In the **Pathway Builder**, every Start, Waypoint, and End row now includes an optional inline height (`m` AGL) field — leave it blank to inherit the route default, or enter `20–5000 m` for dramatic swoops, ridge clearances, and low-level valley skims!
- **Zero-Overshoot Transitions & 3D Ribbon Shaping:** Autopilot smoothly eases between waypoint heights using C2 smoothstep interpolation, visibly lifts/lowers the 3D sky-ribbon and landmark labels (`Stop · 450m`), persists locally in `localStorage`, shows custom heights on 2D map pin tooltips, and stays backward-compatible in shareable `#route=` URL links.

### 📍 One-Paste GPS Coordinates, Maps URLs & Polished UI (`v3.5.0`)
- **Universal Coordinate Parser (`📍 Jump To`):** Paste Google Maps decimal coordinates (e.g. `35.98248651206596, 140.2203711408657`), DMS (`35°58'56.9"N 140°13'13.3"E`), Google Maps / OpenStreetMap URLs, or type any city/landmark/moon right into the Hangar **`📍 Jump To`** bar, `#cog-popover` **Go To**, **Custom Pathway Builder**, or straight into the **`Lat`** box. Automatically fetches Open-Meteo ground elevation so hilly spots spawn cleanly above terrain, and supports shareable `?coords=lat,lon` / `?lat=...&lon=...` URLs.
- **UI Layout Polish:** Consistent `1. Aircraft & Flight` / `2. World & Weather` glass cards with razor-aligned label columns, scrollable `Cog` popover with balanced 3-up action rows (`Whale · Marvin · Magrathea` and `HOTAS · Reset · Menu`), pinned flex-column `Help` modal with zero double-scrollbars and removed orphan card, responsive `HOTAS` modal (`z-index: 42`), and slim dark-themed scrollbars across all overlays.

### 🎮 Plug-and-Play USB / Bluetooth HOTAS & Gamepad Support (`v3.4.0`–`v3.4.1`)
- **Full Web Gamepad API Integration (`HotasManager`):** Automatically detects single-USB and split multi-USB rigs (stick + separate throttle + separate rudder pedals) — Thrustmaster T.Flight / T.16000M / Warthog, Logitech Extreme 3D Pro / X52 / X56, VKB, Virpil, Honeycomb, and standard Xbox/PS controllers — driving the 3D cockpit stick/yoke, throttle lever, Autopilot override, Superman flight, and Bushfire water drop!
- **Interactive HOTAS Setup Modal (`🎮 HOTAS`) & Flight Guide Tab:** Accessible from the Hangar header, `⚙` Cog menu, and dedicated **`🕹️ HOTAS / Gamepad`** SVG diagram tab inside **Controls & Flight Guide** (`H`), with live connected device pills, real-time axis deflection bars, click-to-bind capture (`Bind` → move axis / press button), **Invert** toggles, **Deadzone** slider, **POV Hat Camera Look**, and 9 bindable buttons (`Water Drop`, `Gear`, `Flaps +/−`, `Airbrake`, `Autopilot Pause`, `Whale / Jump`, `Marvin Chat`, `Center View`), saved locally in `localStorage`.
- **Expanded Calm-Cadence ATC Radio (`v3.4.1`):** ~10× more varied radio chatter across Earth regional airspace (50 dynamic exchanges + 5 weather advisories with randomized squawk codes, headings, flight levels & GA callsigns), Moon, Mars, Titan, Enceladus, Europa, Carrier Ops, and Heart of Gold (24 Eddie ↔ Marvin exchanges) with 65% non-repeating memory and **3× less frequent** ambient chatter (every ~66–114 s).
- **Whale & Bowl of Petunias Tuning (`v3.4.0`):** Removed overlapping tiny 3D thought bubbles, raised spawn altitude much higher ahead of the bow for a dramatic tumble, sped up dialogue delivery with a warmer natural voice (`pickWhaleVoice`), and tuned automatic Heart of Gold *"Go To"* arrival drops to a **~1-in-10** surprise (manual `J` / Cog `🐋 Whale` / dome button / HOTAS triggers remain 100% on demand).

### 🛸 Heart of Gold — Infinite Improbability Drive (`v3.2.0`)
- **All-Planet Anti-Gravity Starship:** Select **`🛸 Heart of Gold (Infinite Improbability Drive)`** from the Aircraft dropdown (or cycle in VR) to glide smoothly from dead-stop **Inertial Dampener Hover** up to **`4,500 km/h` Improbability Overdrive** (`2^276,709 : 1`) across **Earth, Moon, Mars, Titan, Enceladus & Europa** — zero stalls, zero blackouts, effortless hover landings on any moon!
- **Panoramic White-and-Gold Bridge:** Iconic curved white ceramic running-shoe hull with spinning dorsal **golden Improbability Core gyros**, glowing magenta-gold plasma plumes, a steaming **Nutrimatic Cup of Tea**, **`DON'T PANIC`** holographic bridge display with live Brownian-motion tea oscilloscope, and a big red **`IMPROBABILIZE!`** dome button.
- **Animated 3D Marvin the Paranoid Android & Eddie Banter:** Slumped silver co-pilot with oversized spherical head and blinking downturned emerald eyes right beside you! Click Marvin (or press **`M`** / Cog button) for deadpan wisdom, and enjoy **Eddie ↔ Marvin** shipboard banter across every planet & moon.
- **Graphic Falling Sperm Whale & Bowl of Petunias:** Every Super-Superman / *"Go To"* jump (and anytime via **`J`**, the Cog **`🐋 Drop Whale`** button, or the bridge **`DON'T PANIC`** button) drops a flapping ~15 m Sperm Whale (`"Who am I? Hello ground!"`) and a tumbling Bowl of Petunias (`"Oh no, not again."`) complete with comic thought bubbles, Doppler whistle, seismic crater decal, shockwave ring, and 170+ bouncing blubber/bone/crimson/terracotta/petal particles!
- **Quantum Improbability Warp Cutscene:** Golden-magenta-teal probability kaleidoscope tunnel for jumps aboard the Heart of Gold with BBC Radiophonic Workshop-style jump synth.

### 🌌 Space Expansion: Earth · Moon · Mars · Titan · Enceladus · Europa (`v3.1.0`)
- **Zero-Key NASA Solar System Treks 3D Terrain:** Switch between **🌍 Earth** (Google Maps Photorealistic 3D Tiles) and 5 free NASA worlds right from the Hangar dropdown, the **`🌌 Solar System Icons`** `State / Region` list, the `⚙` Cog menu, or the **VR Quick Palette**:
  - **🌙 Moon (Luna):** LRO WAC mosaic + LOLA 128ppd DEM, vacuum sky, daylight stars, rotating **Earthrise** + blue limb halo, and optional Cesium ion Moon 3D Tiles token.
  - **🔴 Mars:** Viking MDIM 2.1 color mosaic + MGS MOLA DEM, butterscotch sky, **blue sunsets**, and thinning haze at altitude.
  - **🪐 Titan (Saturn):** Cassini ISS mosaic (450 m), thick golden nitrogen sky (`1.45 atm` buoyant gliding!), hydrocarbon dunes, and **Ringed Saturn** above the upper haze.
  - **❄️ Enceladus (Saturn):** Crisp Cassini ISS mosaic (100 m), micro-gravity (`0.11 m/s²`), deep south-polar Tiger Stripe trenches, **360 animated cryo-ice geyser particles**, and giant **3D Ringed Saturn** with Cassini Division.
  - **🧊 Europa (Jupiter):** Voyager/Galileo mosaic (500 m), fractured icy ridges & chaos terrain beneath a **colossal swirling 3D Jupiter** with the Great Red Spot.
- **Authentic Planetary Atmospheres & Physics:** Real gravity & air density across all 6 worlds (vacuum RCS hover thrusters on Moon/Enceladus/Europa, buoyant dense air on Titan, thin air on Mars).
- **9 Planetary Famous Pathways (30+ Total Routes):** Added *Titan — Huygens Descent & Adiri Dunes*, *Enceladus — Tiger Stripe Cryo-Geyser Run*, and *Europa — Conamara Chaos & Pwyll Rays* under the **Solar System** pathway group.
- **Interplanetary Voice & Text "Go To" Travel + Spaceballs Plaid Mode Cutscene:** Say or type *"Go to the Moon"*, *"Go to Mars"*, *"Go to Olympus Mons"*, *"Go to Tranquility Base"*, or *"Back to Earth"* (or click 🌍/🌙/🔴 in-flight from the `⚙` Cog or VR Quick Palette) to launch a 10.8s stereoscopic 3D warp cutscene — hyperspace star streaks accelerating into **Spaceballs "LUDICROUS SPEED — GONE TO PLAID!"** animated tartan tunnel with retro sci-fi warp audio while planets seamlessly swap behind the plaid curtain!
- **Lunar / Mars Lander Touchdown Challenge:** Spawn into the `🚀 Lunar / Mars Lander` scenario with 3D **Apollo Eagle LM** / **Mars Habitat + Solar Arrays**, pulsing target landing pads, dynamic regolith dust plumes, live vertical/horizontal speed telemetry, and **`A+` / `B` / `C` / `CRASH`** touchdown grading.
- **Historic Landing Site Pins & Mission Control Radio:** Full Apollo 11–17, Chang'e 4, Perseverance, Curiosity, Viking 1, Opportunity, Spirit, InSight, and Pathfinder 3D pins/facts plus authentic **Houston CAPCOM** and **Mars Control / DSN Canberra** radio chatter.

### 🦸 Superman Mode & Suborbital "Go To" Travel
- **Superman Mode (No Plane):**
  - **Desktop / Mac:** **Left-Drag** for unlimited 360° look/aim (where you look is where you go), hold **Right-Click** to fly at `1,000 km/h`, hold **Left+Right** or **Middle-Click** to ramp smoothly from **`2,000 → 100,000 km/h`** over 20 seconds, and use the **Scroll Wheel** for Super-Sight zoom (`10°–105°`, up to ~8×; press `0` to reset). Seamless floating-origin globe recentering every `20 km` lets you keep flying indefinitely.
  - **Meta Quest VR:** Touch **both hands together** in front to fly at `1,000 km/h`, pull **Trigger** to ramp **`2,000 → 100,000 km/h`** over 20 seconds, spread **arms wide** to Eagle Glide (`500 km/h`), or keep **hands apart** to hover and steer with thumbsticks (`0–500 km/h`).
- **Super-Superman Voice & Text Travel (`🎙️` or `/`):**
  - Say *"Go to London"* (or type any city, landmark, or street address) to climb smoothly up to **`100 km`** on intercontinental flights and glide up to **`130,000 km/min`** — Sydney to London takes ~15 seconds while live solar lighting shifts across time zones!
  - Log-space climb/descent easing and continuous great-circle tangent tracking deliver silky, snap-free and strafe-free landings. Open-Meteo terrain elevation lookup plus a 4-second live 3D-Tiles ground guard ensure mountainous destinations never put you underground.
- **Tour Guide & Clickable 3D Landmark Pins:**
  - Ask *"Where am I?"* or *"Tell me some interesting facts"* (via voice or the `⚙` Cog menu) to hear spoken local facts and drop glowing clickable 3D pins directly on nearby landmarks (active landmark glows gold). Separate voice toggle from cockpit ATC radio.
- **Google-Style Map Place Names (`N` / VR Left Grip):**
  - Altitude-adaptive labels scale smoothly from continents and countries at orbital heights down to regions, cities, suburbs, and live nearby landmarks close to the ground.

### ✈️ 3 Sculpted PBR Aircraft, Live Sky Reflections & Custom `.glb` Airframes
1. **Cessna 172 Skyhawk (`VH-ZOM`)** — Glossy riveted clearcoat hull, sculpted cowling & twin intakes, cambered NACA 2412 wings, streamlined wheel pants, swept dorsal tail, parabolic spinner & motion-blurred prop disc, stitched-leather glareshield, six-pack gauges with glass reflection, GPS, flaps, trim & side-wall Seat Height buttons.
2. **F/A-18 Hornet Jet (`1804`)** — Low-vis two-tone tactical grey weathered plating, sharp ogive radome, leading-edge extensions (LEX), twin D-intakes, canted twin vertical tails, wingtip AIM-9 Sidewinders, turkey-feather nozzles, volumetric Mach-diamond afterburners, retractable landing gear, HOTAS & holographic HUD.
3. **Carbon Cub STOL (`VH-CUB`)** — Saffron-yellow ribbed fabric fuselage with lightning bolt stripe, carbon-fiber cowling crown & composite prop, dual V-strut NACA wings, tubular bungee gear with oversized 31″ tundra tires, tailwheel, Garmin G3X Touch EFIS & floor stick.
- **Live PMREM Sky Reflections:** All metallic trim, brushed panels, clearcoat liveries, gauge glasses, and canopies reflect the live sky, sun, golden hour & night dome without slowing down Google 3D Tiles.
- **Built-in Open-Source FlightGear `.GLB` Exteriors (`✈️ FlightGear .GLB`, default) + PBR Fallback (`✨ Built-in PBR`):** Bundles compact, cockpit-cleared real-world FlightGear `.glb` models (`cessna172.glb` 0.32 MB · `fa18.glb` 1.09 MB · `cub.glb` 0.27 MB, see [public/models/CREDITS.md](public/models/CREDITS.md) for GPL attributions) — cleaned in `v2.2.1`–`v2.2.2` to remove static opaque prop discs and neon-green FlightGear light billboards, lift Cessna/Cub high wings cleanly above the cockpit roof, and keep live see-through RPM-spinning propellers & Mach-diamond afterburners — plus instant switching to sculpted procedural PBR airframes or any custom uploaded/dragged **`.glb` / `.gltf`** model!

- **Cockpit Flight Modes:**
  - **Forgiving:** Pre-started engine, auto-rudder coordination, gentle stall protection, and relaxed G/ground limits.
  - **Strict:** Optional **Cold & Dark** startup (Master → Avionics → Mixture Rich → Starter → Park Brake), adverse yaw, prop torque roll, true AoA wing-drop stalls, flap overspeed & gear warnings, and fighter G-effects.
- **Arms-Out Wing Flying & Optional Engine-Noise Mic:**
  - Spread your arms like wings in VR (controllers or hand tracking) to bank, climb, dive, and turn intuitively. The optional engine-noise microphone (hum/roar for thrust) is **off by default** so background room noise never triggers unintended throttle.

### 🌍 World, Atmosphere, Units & Performance
- **51 Curated Start Locations** — Australia (default: **Sydney Harbour**, plus Katoomba, Hunter Valley, Newcastle, Byron Bay, Melbourne, Twelve Apostles, Gold Coast, Whitsundays, Perth, Uluru, Hobart, Cradle Mountain, Canberra & more), United Kingdom (London, Brighton, White Cliffs of Dover, Stonehenge, Edinburgh, Lake District, Snowdonia, Ben Nevis, Giant's Causeway, Cornwall & Oxford), International Icons (San Francisco, New York, Grand Canyon, Matterhorn & Tokyo Bay), plus global address/coordinate search.
- **Live Weather & Solar Lighting** — Real-time Open-Meteo weather (Clear, Partly Cloudy, Overcast, Rain, Thunderstorm with lightning flashes & thunder) and astronomical sun/moon positions with presets and a 24-hour time slider.
- **Real-Time Animated Oceans & Water** — GPU-animated rolling swells, harbour ripples, Fresnel sky reflection, wind-driven wave crests, and live sun/moon specular glint rendered strictly on sea-level Google Maps 3D Tiles oceans, harbours & bays (plus animated distant curved horizon), so elevated inland streets, roofs, and shadows never shimmer. Toggle live anytime in **`⚙` Cog → Water**.
- **Curved Planetary Horizon & Quest 1–3 Optimization** — Exact spherical Earth horizon dip, curved WGS84 horizon skirt, crystal-clear high-altitude haze attenuation, dynamic `camera.far` up to `2,500 km`, clean buttonless head-facing overhead VR cards, and device-tiered 3D Tiles LRU cache (Quest 1, Quest 2/3, and Desktop).
- **Metric / Aviation / Imperial Units** — Defaults to **Metric** (`km/h`, `m`, `m/s`, `°C`, `km`) with a live `Met / Avn / Imp` switcher in the **`⚙` Cog** menu.
- **Neural VHF ATC Radio & Air Traffic** — Area-aware Australian, British, and US neural voices (callsign: **Zoom One**), AM VHF radio DSP filtering, ANC engine volume slider, separate **Guide & Travel Voice** toggle, and live OpenSky ADS-B / regional AI air traffic (automatically hidden during Super-Superman travel).
- **Scenario-Gated Special Ops** — Clean **Just in the air (Free Flight)** default, plus:
  - **🗺️ Famous Pathways (Autopilot) + Custom Route Builder:** Glider-smooth **500 m rolling-max envelope AGL** autopilot across **21 iconic global corridors** (Great Wall of China, The Silk Road, Kokoda Track, Great Ocean Road Torquay → Allansford, Grose Valley, Milford Track, Grand Canyon, Mount Fuji, Overland Track, Matterhorn, Inca Trail, Sydney Harbour, Na Pali Coast, West Highland Way, Atacama Salt Flats, Dolomites Alta Via 1, Iceland South Coast, Karakoram Highway, Drakensberg Amphitheatre, Aoraki / Mount Cook & Amalfi Coast) — with **signature Trail Sky lighting & weather presets**, **shareable `#route=` URL links**, **Wingman Chase & 360° Orbit scenic cameras** (`C`), and **3D/2D custom route building** (`+ Edit / Custom` or **VR Laser Terrain Waypoint Planting**!). Adjust **Speed** (`,` / `.`, HUD steppers, VR laser slider, or **VR Left Stick ↕**) and **Height AGL** (`;` / `'`, HUD steppers, VR laser slider, or **VR Right Stick ↕**) anytime, pause/reverse/switch routes on the fly, or fly off-path to look around — autopilot smoothly guides you back! Voice: *"Fly the Great Wall"*, *"Fly <your route name>"*, *"Fly faster"*, *"Fly higher"*, *"Pause autopilot"*.
  - **🔥 Bushfire Season (Water-Bomber):** Australian aerial firefighting across **~100 real-world green bushland, national park & historic NSW bushfire GPS sites** (plus live OpenStreetMap Overpass forest discovery anywhere on Earth — never in harbours or open water!). Rising downwind smoke plumes, flickering flame fronts & night glow. Drop **Water + Wetting Agent** or **Phos-Chek Pink Fire Retardant** (1.45× knockdown + 35 s barrier) using the ground **CCIP drop reticle** (`Z` / `Space` in cockpit / VR Left Trigger / voice *"Drop water"* or *"Drop retardant"*, `C` to switch). Aircraft-scaled tank sizes (`2,000 L` Carbon Cub · `3,000 L` Cessna 172 · `12,000 L` F/A-18 LAT · `6,000 L` Superman), low-level water skimming & curated open-water **RFS Refill Zones**, plus wave outbreaks!
  - **Sky-Rings** air-race course, **USS Fszoom** aircraft carrier (catapult + 4-wire trap + Fresnel Meatball), **STOL gravel bush strip**, and solid **Runway 36**.

---

## Quick Controls Reference

### Desktop / Mac
| Input | Action |
| --- | --- |
| `W` `A` `S` `D` / Arrow keys | Pitch & bank aircraft (or drift / turn in Superman) |
| `Q` / `E` | Rudder yaw (or strafe in Superman) |
| `R` / `Shift` · `F` / `Ctrl` | Throttle up / down (`Shift` = `1,000 km/h`, `Ctrl+Shift` / `Shift+Space` = ramp to `100,000 km/h` in Superman) |
| Drag Sky / Right-Drag | Free-look (Superman: Left-Drag aims, Right-Click flies `1,000 km/h`, Left+Right / Middle-Click boosts to `100,000 km/h`) |
| Mouse Wheel | Zoom FOV (`10°–105°` Super-Sight up to ~8× in Superman; `0` resets) |
| `1` `2` `3` `4` | Cockpit views: Pilot · Left · Center · Right |
| `+` / `−` or `PgUp` / `PgDn` | Raise / lower pilot seat height |
| `N` · `L` · `/` | Toggle Map Place Names · Toggle Voice Listen · Type Go To Place |
| `O` · `X` · `H` · `Esc` | Hide/Show 2D HUD · Hide/Show Aircraft · Help Guide · Hangar / Stop Travel |
| `,` / `.` · `;` / `'` (Pathway) | Autopilot speed −/+ · Relative height AGL −/+ |
| `Z` / `C` (Bushfire) | Drop Water / Retardant salvo (`Space` also works in cockpit) · Switch Water ↔ Phos-Chek Retardant |
| `M` · `V` · `I` · `U`/`J` · `T`/`Y` · `[`/`]` · `G` · `K` · `P` · `B` · `C` | Master · Avionics · Starter · Mixture · Trim · Flaps · Gear · Speedbrake · Park Brake · Wheel Brakes · Catapult |

### Meta Quest 1 / 2 / 3 VR
| Input | Action |
| --- | --- |
| Trigger (Reach or Ray) | Grab yoke/stick, levers, switches & click 3D landmark pins (Superman: ramp boost to `100,000 km/h`) |
| Right Grip (Hold) | Push-to-Talk Voice (*"Go to London"*, *"Where am I?"*, *"Facts"*) |
| Left Grip (Tap) | Toggle Google-style Map Place Names overlay |
| Left / Right Thumbsticks | Rudder & throttle / pitch & roll (Superman: fly `0–500 km/h` · **Pathway Autopilot:** L ↕ Speed · R ↕ Height AGL) |
| Right `A` · Right `B` | Toggle Pure Map-Only View · Exit VR back to screen |
| Left `X` · Left `Y` / Wrist Badge | Toggle Plane / Superman · **Open VR Laser Quick Palette** (Stick Click = Recenter) |
| Cockpit Side-Wall Buttons | Adjust Seat Height (`▲ UP` / `▼ DOWN`) |

---

## Getting Your Own Free Google Maps 3D Tiles API Key

Fszoom includes an in-app **`? Free Key`** guide right inside the Hangar and Help screens with step-by-step instructions for dummies. In short:
1. Create a free project at [console.cloud.google.com](https://console.cloud.google.com/) and link billing (required by Google, includes monthly free credit).
2. Enable **only** the **Map Tiles API**. (Ignore any OAuth consent screen prompt — API keys don't use OAuth.)
3. Create an **API key**, restrict it to your website origin and **only** the **Map Tiles API**.
4. Open **Map Tiles API → Quotas & System Limits**, edit the daily request quota (e.g. `500/day` or `30–100/day` for solo use) so you **never pay a cent**.
5. Paste your key into the **Google Maps API Key** field in the Fszoom Hangar (stored locally in your browser only).

If a daily quota ever runs out (`HTTP 429`), **Fszoom** catches it once and automatically falls back to the built-in 3D **Procedural Coastal Bay** until midnight Pacific Time.

---

## Running Locally on PC & Meta Quest

```bash
npm install
npm run dev
```

Vite starts an **HTTPS** dev server on port `5173` (required by Quest Browser for WebXR & microphone access).
1. **PC / Mac:** Open `https://localhost:5173` and accept the local dev certificate.
2. **Meta Quest:** Open `https://<YOUR-PC-LAN-IP>:5173` in Meta Quest Browser, accept the warning, and tap **Launch VR**.

To build for production or GitHub Pages:

```bash
npm run build
```

Set `VITE_GOOGLE_MAPS_API_KEY` in a local `.env` file (see `.env.example`) or as a GitHub Actions secret when deploying via `.github/workflows/deploy-pages.yml`.

---

## Support

Fszoom is free. If you enjoy flying with it, you can [buy me a coffee on Ko-fi](https://ko-fi.com/rickapps).
