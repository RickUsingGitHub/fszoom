# SkyQuest VR — Meta Quest 2 WebXR Flight Simulator

A Meta Quest 2 WebXR flight simulator powered by **Three.js** and **Google Maps Photorealistic 3D Tiles** (`3d-tiles-renderer`), with a built-in procedural 3D coastal bay & runway fallback so you can fly right away even before adding an API key.

## Features

### 3 Distinct Aircraft
1. **Cessna 172 Skyhawk** — Classic prop trainer with control yoke, push/pull throttle & mixture, analog six-pack gauges, GPS nav screen, flaps, trim wheel, electrical/starter switches, and spinning propeller.
2. **F/A-18 Hornet Jet** — Supersonic fighter with HOTAS flight stick, twin throttle + afterburner detent, glowing green **holographic HUD combiner**, dual MFDs, retractable landing gear, speedbrake, and high-G physiological blackout/redout.
3. **Carbon Cub STOL** — Rugged high-wing bush plane with floor control stick, big tundra tires, panoramic wing struts, low 34 kt stall speed (26 kt with flaps), and STOL flaps.

### 2 Flight Modes (with Strict & Forgiving Cockpit Realism)
1. **Arms-Out Mode**
   - Spread your arms out like wings in Quest 2 VR (Touch controllers or WebXR hand tracking) to bank, climb, dive, and turn intuitively.
   - **Optional Engine-Noise Microphone**: Enable the mic and hum/buzz/roar (*"vrrrrroooooom!"*) — real-time Web Audio RMS & vocal-band analysis drives your aircraft thrust!
   - When the mic is off, smooth auto-cruise + VR trigger (or desktop `Space`) boost keeps flying effortless.
2. **Accurate In-Cockpit Controls (All Rendered & Interactive)**
   - Every cockpit control is modeled in 3D and directly grabbable/clickable in VR (proximity reach or laser ray) and on desktop: yoke/stick, throttle, mixture, flaps, landing gear, pitch trim wheel, speedbrake, master battery, avionics, starter/ignition, and parking brake.
   - **Forgiving Level**: Pre-started engine, gentle auto-rudder coordination, soft stall protection, and relaxed G/ground limits.
   - **Strict Level**: Optional **Cold & Dark** runway startup (Master -> Mixture Rich -> Hold Starter), adverse yaw requiring rudder coordination, prop torque roll, true AoA wing-drop stalls, flap overspeed warnings, landing gear warnings, and fighter G-blackout/redout.

### Google Maps 3D Layer + Built-in Fallback World
- Enter a Google Maps Platform API key (with **Map Tiles API** enabled) in the in-app Settings menu or in `.env` (`VITE_GOOGLE_MAPS_API_KEY=...`) to stream **Photorealistic 3D Tiles** across San Francisco Bay, Sydney Harbour, New York City, Grand Canyon, Swiss Alps, Tokyo Bay, or any custom Lat/Lng coordinates.
- Leave the key blank to fly immediately over the built-in 3D Coastal Bay with a full runway, control tower, suspension bridge, mountains, clouds, and city skyline.

## Running on PC & Meta Quest 2

```bash
npm install
npm run dev
```

Vite runs an **HTTPS** dev server on port `5173` (required by Quest 2 Browser for WebXR & microphone access).
1. **On PC (Desktop Preview)**: Open `https://localhost:5173` (accept the self-signed dev certificate).
2. **On Meta Quest 2**: Connect your Quest 2 to the same Wi-Fi network as your PC, open the **Meta Quest Browser**, navigate to `https://<YOUR-PC-LAN-IP>:5173`, accept the local certificate warning, and tap **Launch in Quest 2 VR**.

> Tip: You can also use `adb reverse tcp:5173 tcp:5173` over USB-C and open `https://localhost:5173` directly on Quest 2!
