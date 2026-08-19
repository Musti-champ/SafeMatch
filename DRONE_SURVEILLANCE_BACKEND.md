# Tactical UAV Surveillance System — Backend Architecture & Integration Reference

## 1. Architectural Overview & System Design

The Tactical UAV Drone Surveillance Backend is built directly within the existing Full-Stack Express + Vite intelligence platform architecture. It seamlessly complements the existing SS7 Cellular / IMEI triangulation and IP tracing subsystems by providing real-time airborne reconnaissance, electro-optical / infrared (EO/IR) sensor simulation, autopilot navigation, and computer-vision target telemetry.

```
┌────────────────────────────────────────────────────────────────────────┐
│                        FRONTEND CLIENT (React)                         │
│  Tactical Map (SVG)  •  EO/IR Video Viewport  •  Flight Deck Controls  │
└───────────────────────────────────▲────────────────────────────────────┘
                                    │ HTTP REST & Telemetry Polling (1.2s)
                                    ▼
┌────────────────────────────────────────────────────────────────────────┐
│                    EXPRESS BACKEND (/api/tracker/drone)                │
│                                                                        │
│  ┌───────────────────────┐          ┌───────────────────────────────┐  │
│  │   Mission Dispatch    │          │     Autopilot Physics Engine  │  │
│  │   • Session Registry  │ ◄──────► │     • Waypoint Navigation     │  │
│  │   • Platform Configs  │          │     • Orbit Geometry Dynamics │  │
│  │   • Launch / Recall   │          │     • Wind & Sensor Drifts    │  │
│  └───────────────────────┘          └───────────────────────────────┘  │
│              │                                      │                  │
│              ▼                                      ▼                  │
│  ┌───────────────────────┐          ┌───────────────────────────────┐  │
│  │  EO/IR Sensor Payload │          │   AI Ground Target Detection  │  │
│  │  • Daylight / FLIR    │          │   • Computer Vision Fixes     │  │
│  │  • Gimbal & Zoom Opts │          │   • Target Geo-Coordinates    │  │
│  │  • Laser Rangefinder  │          │   • Activity & Threat Class   │  │
│  └───────────────────────┘          └───────────────────────────────┘  │
└────────────────────────────────────────────────────────────────────────┘
```

---

## 2. API Endpoint Specification

All UAV drone endpoints are mounted under the `/api/tracker/drone` route prefix in `server.ts`.

### 2.1. Launch UAV Recon Mission
- **Route:** `POST /api/tracker/drone/launch`
- **Description:** Initializes an autonomous UAV reconnaissance sortie, assigns flight parameters, loads pre-planned waypoint routes, and begins active telemetry streaming.
- **Request Body:**
```json
{
  "callsign": "RAVEN-01",
  "targetPos": { "x": 50, "y": 50 },
  "model": "MQ-9 Reaper (Tactical Recon Variant)"
}
```
- **Response Structure (200 OK):**
```json
{
  "success": true,
  "session": {
    "sessionId": "drone-1724067200000-a8b9",
    "callsign": "RAVEN-01",
    "tailNumber": "AF-98-3104",
    "model": "MQ-9 Reaper (Tactical Recon Variant)",
    "flightMode": "WAYPOINT_PATROL",
    "pos": { "x": 50, "y": 50 },
    "lat": 38.8951,
    "lon": -77.0364,
    "altitudeAglM": 300,
    "altitudeMslM": 325,
    "speedKmh": 140,
    "speedKnots": 75.6,
    "headingDeg": 45,
    "pitchDeg": 1.2,
    "rollDeg": -2.4,
    "sensorMode": "EO_DAYLIGHT",
    "opticalZoom": 2,
    "laserRangeM": 620,
    "batteryPercent": 98,
    "batteryVoltageV": 25.1,
    "linkQualityPct": 98,
    "linkRssiDbm": -54,
    "flightDurationSeconds": 0,
    "patrolWaypoints": [
      { "name": "WP-ALPHA", "x": 35, "y": 30, "lat": 38.8985, "lon": -77.042 },
      { "name": "WP-BRAVO", "x": 68, "y": 25, "lat": 38.901, "lon": -77.031 },
      { "name": "WP-CHARLIE", "x": 75, "y": 70, "lat": 38.891, "lon": -77.028 },
      { "name": "WP-DELTA", "x": 28, "y": 65, "lat": 38.892, "lon": -77.045 }
    ],
    "currentWaypointIndex": 0,
    "detectedTargets": [
      {
        "id": "TGT-VEH-01",
        "label": "Armored SUV (Dark Grey)",
        "confidence": 0.94,
        "groundCoord": { "x": 51.5, "y": 48.2, "lat": 38.8956, "lon": -77.0358 },
        "behavior": "Stationary near government facility perimeter"
      },
      {
        "id": "TGT-PERS-02",
        "label": "Individual (Thermal Anomaly)",
        "confidence": 0.88,
        "groundCoord": { "x": 48.2, "y": 52.8, "lat": 38.8942, "lon": -77.0372 },
        "behavior": "Rapid transit toward secondary egress point"
      }
    ],
    "logHistory": [
      "[14:32:01] UAV RAVEN-01 airborne. Autopilot locked on WP-ALPHA (300m AGL)."
    ]
  }
}
```

---

### 2.2. Poll Real-Time Telemetry
- **Route:** `GET /api/tracker/drone/:sessionId/telemetry`
- **Description:** Returns the live state of the aircraft, advancing the autonomous simulation step (physics kinematics, battery consumption, optical target tracking, and patrol waypoints).
- **Response Structure (200 OK):** Returns the updated `session` object.

---

### 2.3. Autopilot & Sensor Control Command
- **Route:** `POST /api/tracker/drone/:sessionId/control`
- **Description:** Sends commands to modify autopilot flight modes, gimbal orientations, altitude adjustments, sensor optical zooms, or sensor palettes.
- **Request Body Options:**
```json
// Change Autopilot Flight Mode
{ "action": "set_flight_mode", "value": "ORBIT_TARGET" } // Options: "WAYPOINT_PATROL" | "ORBIT_TARGET" | "MANUAL_LOITER" | "RETURN_TO_LAUNCH"

// Change EO/IR Sensor Mode
{ "action": "set_sensor_mode", "value": "IR_FLIR_WHITE" } // Options: "EO_DAYLIGHT" | "IR_FLIR_WHITE" | "IR_FLIR_BLACK" | "NVG_GREEN"

// Adjust Optical Zoom
{ "action": "set_zoom", "value": 10 } // Options: 1, 2, 5, 10, 20, 30

// Manual Yaw & Altitude Controls
{ "action": "ascend" }      // +50m AGL
{ "action": "descend" }     // -50m AGL
{ "action": "rotate_cw" }   // +15 deg Heading
{ "action": "rotate_ccw" }  // -15 deg Heading
```

---

### 2.4. Return to Launch (Recall)
- **Route:** `POST /api/tracker/drone/:sessionId/recall`
- **Description:** Sets aircraft mode to `RETURN_TO_LAUNCH`, transitions flight path back to base coordinates, and terminates the active mission session.

---

## 3. Sensor & Simulation Modes

| Sensor Mode | Palette Description | Operational Use Case |
|---|---|---|
| **EO_DAYLIGHT** | Full-spectrum daylight color optics with atmospheric contrast filter | Daytime surveillance, license plate identification, facial silhouette |
| **IR_FLIR_WHITE** | White-Hot Forward Looking Infrared (FLIR) | Nighttime heat tracking, vehicle engine warm spots, concealed persons |
| **IR_FLIR_BLACK** | Black-Hot Thermal Inversion | High-contrast maritime and desert tracking |
| **NVG_GREEN** | Tactical Gen-III Night Vision Green Phosphor with phosphor noise | Low-light urban patrol and perimeter tracking |

---

## 4. Flight Deck & Map Integration Features

1. **SVG Tactical Map Display:**
   - Real-time rotating UAV delta silhouette aligned with aircraft heading vector.
   - Ground FOV Swath: A dynamic camera projection cone scaling with altitude and optical zoom.
   - Dynamic Waypoint Route: Glowing flight corridor paths (`WP-ALPHA` $\to$ `WP-BRAVO` $\to$ `WP-CHARLIE` $\to$ `WP-DELTA`).
   - Ground Target Markers: Bounding boxes and labels for AI-identified assets.

2. **Tactical EO/IR Camera & Telemetry HUD:**
   - Real-time OSD crosshairs and target bounding boxes with confidence scores.
   - Laser Rangefinder telemetry ($L_{\text{range}}$ in meters).
   - Airspeed, Altitude AGL/MSL, Battery percentage & voltage (25.2V bus), and Datalink RSSI (-54 dBm).

3. **Intelligence Export:**
   - Single-click **Export Recon Dossier** directly into the application's central Case Files system with full flight telemetry, detected targets, and geo-coordinates.
