# Fszoom — Flight Simulator Zoom (VR & Desktop)

**Live Demo:** https://rickusinggithub.github.io/fszoom/

A Meta Quest 2 WebXR and Desktop/Mac flight simulator powered by **Three.js** and **Google Maps Photorealistic 3D Tiles** (`3d-tiles-renderer`), with a built-in procedural 3D coastal bay fallback when flying offline or without an API key.

## Features

### 3 Distinct Aircraft
1. **Cessna 172 Skyhawk** — Classic prop trainer with control yoke, push/pull throttle & mixture, analog six-pack gauges, GPS nav screen, flaps, trim wheel, electrical/starter switches, and spinning propeller.
2. **F/A-18 Hornet Jet** — Supersonic fighter with HOTAS flight stick, twin throttle + afterburner detent, glowing green **holographic HUD combiner**, dual MFDs, retractable landing gear, speedbrake, and high-G physiological blackout/redout.
3. **Carbon Cub STOL** — Rugged high-wing bush plane with Garmin G3X Touch glass EFIS, floor control stick, big tundra tires, panoramic wing struts, low 34 kt stall speed (26 kt with flaps), and STOL flaps.

### 2 Flight Modes (with Forgiving & Strict Cockpit Realism)
1. **Arms-Out Mode**
   - Spread your arms out like wings in Quest 2 VR (Touch controllers or WebXR hand tracking) to bank, climb, dive, and turn intuitively.
   - **Optional Engine-Noise Microphone**: Enable the mic and hum/buzz/roar (*"vrrrrroooooom!"*) — real-time Web Audio RMS & vocal-band analysis drives your aircraft thrust!
   - When the mic is off, smooth auto-cruise + VR trigger (or desktop `Space`) boost keeps flying effortless.
2. **Accurate In-Cockpit Controls (All Rendered & Interactive)**
   - Every cockpit control is modeled in 3D and directly grabbable/clickable in VR (proximity reach or laser ray) and on desktop: yoke/stick, throttle, mixture, flaps, landing gear, pitch trim wheel, speedbrake, master battery, avionics, starter/ignition, and parking brake.
   - **Forgiving Level**: Pre-started engine, auto-rudder coordination, Alpha-Floor autothrottle stall protection, and relaxed G/ground limits.
   - **Strict Level**: Optional **Cold & Dark** startup (Master → Mixture Rich → Tap/Hold Starter), adverse yaw, prop torque roll, true AoA wing-drop stalls, flap overspeed & gear warnings, and fighter G-blackout/redout.

### 51 Curated Start Locations
- **Australia (Default: Sydney Harbour)** — NSW, VIC, QLD, WA, SA, TAS, NT & ACT (including Katoomba, Hunter Valley, Newcastle, Byron Bay, Mount Kosciuszko, Melbourne, Twelve Apostles, Gold Coast, Whitsundays, Perth, Uluru, Hobart, Cradle Mountain, Canberra & more).
- **United Kingdom (UK)** — London, Brighton, White Cliffs of Dover, Stonehenge, Edinburgh, Lake District, Snowdonia (Eryri), Ben Nevis, Giant's Causeway, Cornwall & Oxford.
- **International Icons** — San Francisco Bay, New York City, Grand Canyon, Swiss Alps (Matterhorn) & Tokyo Bay — plus custom Lat / Lng coordinates.

### Live World, Audio & Clean UI
- **Live Weather & Solar Lighting** — Real-time Open-Meteo weather (Clear, Partly Cloudy, Overcast, Rain, Thunderstorm with lightning/thunder) and astronomical sun/moon position with a 24-hour time slider.
- **Neural VHF ATC Radio & Air Traffic** — Regional Australian, British, and US neural voices (callsign: **Zoom One**), area-specific aviation chatter, AM VHF radio DSP filtering, ANC engine volume slider, and live OpenSky ADS-B / regional AI air traffic.
- **Clean Immersion Toggles** — Minimal floating **`?`** (Controls Guide, key `H`) and **`⚙`** Cog menu with **Pure 3D (Hide 2D HUD)** (`O`) and **Hide Aircraft** (`X`) toggles, plus scenario-gated Sky-Rings, **USS Fszoom** aircraft carrier (catapult + 4-wire trap), STOL gravel bush strip, and solid Runway 36.

## Running Locally on PC & Meta Quest 2

```bash
npm install
npm run dev
```

Vite runs an **HTTPS** dev server on port `5173` (required by Quest 2 Browser for WebXR & microphone access).
1. **On PC / Mac (Desktop Preview)**: Open `https://localhost:5173` (accept the self-signed dev certificate).
2. **On Meta Quest 2**: Open `https://<YOUR-PC-LAN-IP>:5173` in the **Meta Quest Browser**, accept the local certificate warning, and tap **Launch in Quest 2 VR**.

> **API Key Note:** Enable **Map Tiles API** in Google Cloud Console and paste your key in the Hangar menu (or set `VITE_GOOGLE_MAPS_API_KEY` in `.env` locally / GitHub Actions secret for GitHub Pages). If your daily quota runs out (`HTTP 429`), **Fszoom** automatically fails over to the built-in 3D Procedural Coastal Bay.

## Support

Fszoom is free. If you enjoy flying with it, you can [buy me a coffee](https://ko-fi.com/rickapps).
