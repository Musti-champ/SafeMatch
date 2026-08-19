/**
 * Trackme 2.0 - Drone Surveillance & UAV Tactical Telemetry Backend Service
 * 
 * Simulates MAVLink 2.0 telemetry, ArduPilot / PX4 autopilot state machines,
 * electro-optical / infrared (EO/IR) dual-sensor gimbals, photogrammetric ground raycasting,
 * and AI computer-vision object detections.
 */

export type FlightMode = 'TAKEOFF' | 'MANUAL' | 'WAYPOINT_PATROL' | 'ORBIT_TARGET' | 'RTL' | 'LANDED';
export type SensorMode = 'EO_COLOR' | 'IR_WHITE_HOT' | 'IR_BLACK_HOT' | 'NVG_GREEN';

export interface DroneWaypoint {
  name: string;
  x: number;
  y: number;
  altM: number;
}

export interface DetectedTarget {
  id: string;
  label: string;
  confidence: number;
  bbox: [number, number, number, number]; // [top, left, width, height] percentage in optical frame
  groundCoord: { x: number; y: number; lat: number; lon: number };
  behavior: string;
}

export interface DroneSession {
  sessionId: string;
  callsign: string;
  model: string;
  tailNumber: string;
  flightMode: FlightMode;
  sensorMode: SensorMode;
  pos: { x: number; y: number };
  homePos: { x: number; y: number };
  targetPos: { x: number; y: number } | null;
  lat: number;
  lon: number;
  altitudeAglM: number;
  altitudeMslM: number;
  headingDeg: number;
  speedKmh: number;
  speedKnots: number;
  climbRateMps: number;
  pitchDeg: number;
  rollDeg: number;
  batteryPercent: number;
  batteryVoltageV: number;
  linkQualityPct: number;
  linkRssiDbm: number;
  gimbalPitchDeg: number; // -90 (nadir/straight down) to +20
  gimbalYawDeg: number;   // -180 to +180 relative to aircraft heading
  opticalZoom: number;    // 1x to 30x
  laserRangeM: number;
  flightDurationSeconds: number;
  patrolWaypoints: DroneWaypoint[];
  currentWaypointIndex: number;
  detectedTargets: DetectedTarget[];
  logHistory: string[];
  lastUpdateTimestamp: number;
}

// Active UAV Fleet In-Memory Storage
const droneSessions = new Map<string, DroneSession>();

const UAV_MODELS = [
  { model: 'RQ-28A SkyRanger Tactical Multi-Rotor', callsign: 'RAVEN-01', maxSpeed: 65, serviceCeiling: 1200 },
  { model: 'MQ-9B SkyGuardian High-Altitude Recon', callsign: 'REAPER-07', maxSpeed: 190, serviceCeiling: 4500 },
  { model: 'Matrice 350 RTK Tactical EO/IR Payload', callsign: 'AEGIS-04', maxSpeed: 82, serviceCeiling: 1500 },
  { model: 'Puma 3 AE Long-Endurance ISR Platform', callsign: 'GHOST-09', maxSpeed: 95, serviceCeiling: 2000 },
];

/**
 * Converts grid coordinate (0-100) to WGS84 GPS coordinate
 */
function gridToGps(x: number, y: number, baseLat = 38.8951, baseLon = -77.0364) {
  const lat = baseLat + ((50 - y) * 0.0008);
  const lon = baseLon + ((x - 50) * 0.0010);
  return { lat, lon };
}

/**
 * Launch a new tactical drone mission
 */
export function launchDroneSession(options?: {
  launchSector?: string;
  targetPos?: { x: number; y: number };
  callsign?: string;
  modelIndex?: number;
}): DroneSession {
  const sessionId = `uav_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  const template = UAV_MODELS[options?.modelIndex ?? Math.floor(Math.random() * UAV_MODELS.length)];
  const callsign = options?.callsign || template.callsign;

  const homePos = { x: 15 + Math.random() * 20, y: 70 + Math.random() * 15 };
  const initialPos = { ...homePos };
  const targetPos = options?.targetPos || { x: 50, y: 50 };

  const { lat, lon } = gridToGps(initialPos.x, initialPos.y);

  // Generate 4-point patrol grid around target
  const patrolWaypoints: DroneWaypoint[] = [
    { name: 'WP-ALPHA', x: Math.max(10, targetPos.x - 15), y: Math.max(10, targetPos.y - 12), altM: 300 },
    { name: 'WP-BRAVO', x: Math.min(90, targetPos.x + 15), y: Math.max(10, targetPos.y - 12), altM: 320 },
    { name: 'WP-CHARLIE', x: Math.min(90, targetPos.x + 15), y: Math.min(90, targetPos.y + 14), altM: 300 },
    { name: 'WP-DELTA', x: Math.max(10, targetPos.x - 15), y: Math.min(90, targetPos.y + 14), altM: 280 },
  ];

  const session: DroneSession = {
    sessionId,
    callsign,
    model: template.model,
    tailNumber: `AF-${Math.floor(1000 + Math.random() * 9000)}-ISR`,
    flightMode: 'TAKEOFF',
    sensorMode: 'EO_COLOR',
    pos: initialPos,
    homePos,
    targetPos,
    lat,
    lon,
    altitudeAglM: 50,
    altitudeMslM: 85,
    headingDeg: 45,
    speedKmh: 35,
    speedKnots: 18.9,
    climbRateMps: 4.5,
    pitchDeg: -4,
    rollDeg: 1,
    batteryPercent: 99.4,
    batteryVoltageV: 25.2,
    linkQualityPct: 99,
    linkRssiDbm: -58,
    gimbalPitchDeg: -45,
    gimbalYawDeg: 0,
    opticalZoom: 1,
    laserRangeM: 420,
    flightDurationSeconds: 0,
    patrolWaypoints,
    currentWaypointIndex: 0,
    detectedTargets: [],
    logHistory: [
      `[${new Date().toLocaleTimeString()}] Pre-flight diagnostics OK. MAVLink telemetry heartbeat established.`,
      `[${new Date().toLocaleTimeString()}] Motors armed. Launching ${callsign} from Grid (${initialPos.x.toFixed(1)}, ${initialPos.y.toFixed(1)}).`,
      `[${new Date().toLocaleTimeString()}] Climbing to mission transit altitude (300m AGL).`,
    ],
    lastUpdateTimestamp: Date.now(),
  };

  droneSessions.set(sessionId, session);
  return session;
}

/**
 * Advance UAV physics, autonomous waypoints, battery drain, and sensor detections
 */
export function getDroneTelemetry(sessionId: string): DroneSession | null {
  const session = droneSessions.get(sessionId);
  if (!session) return null;

  const now = Date.now();
  const deltaSeconds = Math.max(0.5, Math.min(4, (now - session.lastUpdateTimestamp) / 1000));
  session.lastUpdateTimestamp = now;
  session.flightDurationSeconds += Math.floor(deltaSeconds);

  // 1. Battery & Power Consumption
  const drainRate = session.flightMode === 'TAKEOFF' ? 0.08 : session.flightMode === 'RTL' ? 0.05 : 0.035;
  session.batteryPercent = Math.max(2.0, +(session.batteryPercent - (drainRate * deltaSeconds)).toFixed(1));
  session.batteryVoltageV = +(21.0 + (session.batteryPercent / 100) * 4.2).toFixed(2);

  // 2. Datalink Link Quality fluctuation
  session.linkRssiDbm = Math.round(-65 + (Math.sin(now / 4000) * 8) - (session.altitudeAglM > 500 ? 5 : 0));
  session.linkQualityPct = Math.max(75, Math.min(100, Math.round(100 + (session.linkRssiDbm + 50) * 0.8)));

  // 3. Flight Mode State Machine & Navigation
  if (session.flightMode === 'TAKEOFF') {
    session.altitudeAglM = Math.min(300, session.altitudeAglM + 25 * deltaSeconds);
    session.climbRateMps = 5.0;
    session.speedKmh = 40;
    if (session.altitudeAglM >= 300) {
      session.flightMode = 'WAYPOINT_PATROL';
      session.climbRateMps = 0;
      session.logHistory.unshift(`[${new Date().toLocaleTimeString()}] Reached operational ceiling (300m AGL). Commencing autonomous search grid.`);
    }
  } else if (session.flightMode === 'WAYPOINT_PATROL') {
    const wp = session.patrolWaypoints[session.currentWaypointIndex];
    const dx = wp.x - session.pos.x;
    const dy = wp.y - session.pos.y;
    const dist = Math.sqrt(dx * dx + dy * dy);

    const targetHeading = ((Math.atan2(dx, -dy) * 180 / Math.PI) + 360) % 360;
    // Smooth heading rotation
    let headingDiff = (targetHeading - session.headingDeg + 540) % 360 - 180;
    session.headingDeg = (session.headingDeg + Math.sign(headingDiff) * Math.min(Math.abs(headingDiff), 25 * deltaSeconds) + 360) % 360;

    session.speedKmh = 58;
    const step = (session.speedKmh * 0.05) * deltaSeconds;

    if (dist < 3.0) {
      session.currentWaypointIndex = (session.currentWaypointIndex + 1) % session.patrolWaypoints.length;
      const nextWp = session.patrolWaypoints[session.currentWaypointIndex];
      session.logHistory.unshift(`[${new Date().toLocaleTimeString()}] Waypoint ${wp.name} reached. Vectoring to ${nextWp.name}.`);
    } else {
      session.pos.x += (dx / dist) * step;
      session.pos.y += (dy / dist) * step;
    }
  } else if (session.flightMode === 'ORBIT_TARGET') {
    const center = session.targetPos || { x: 50, y: 50 };
    const orbitRadius = 12; // 12 grid units
    const currentAngle = (session.flightDurationSeconds * 0.15) % (Math.PI * 2);
    session.pos.x = center.x + Math.cos(currentAngle) * orbitRadius;
    session.pos.y = center.y + Math.sin(currentAngle) * orbitRadius;
    session.headingDeg = ((currentAngle + Math.PI / 2) * 180 / Math.PI + 360) % 360;
    session.speedKmh = 52;
    // Gimbal tracks target center automatically
    session.gimbalYawDeg = ((-session.headingDeg + (Math.atan2(center.x - session.pos.x, -(center.y - session.pos.y)) * 180 / Math.PI)) + 540) % 360 - 180;
  } else if (session.flightMode === 'RTL') {
    const dx = session.homePos.x - session.pos.x;
    const dy = session.homePos.y - session.pos.y;
    const dist = Math.sqrt(dx * dx + dy * dy);

    if (dist < 2.0) {
      session.altitudeAglM = Math.max(0, session.altitudeAglM - 20 * deltaSeconds);
      session.speedKmh = 10;
      if (session.altitudeAglM <= 0) {
        session.flightMode = 'LANDED';
        session.altitudeAglM = 0;
        session.speedKmh = 0;
        session.logHistory.unshift(`[${new Date().toLocaleTimeString()}] Return-to-Launch touchdown verified. Motors disarmed.`);
      }
    } else {
      session.headingDeg = ((Math.atan2(dx, -dy) * 180 / Math.PI) + 360) % 360;
      session.speedKmh = 72;
      const step = (session.speedKmh * 0.05) * deltaSeconds;
      session.pos.x += (dx / dist) * step;
      session.pos.y += (dy / dist) * step;
    }
  }

  // Speed in Knots
  session.speedKnots = +(session.speedKmh * 0.539957).toFixed(1);
  session.altitudeMslM = Math.round(session.altitudeAglM + 35);
  session.pitchDeg = +(Math.sin(now / 1500) * 1.5 - (session.speedKmh > 50 ? 3 : 1)).toFixed(1);
  session.rollDeg = +(Math.sin(now / 2000) * 2.0).toFixed(1);

  // Sync GPS Coordinates
  const gps = gridToGps(session.pos.x, session.pos.y);
  session.lat = gps.lat;
  session.lon = gps.lon;

  // Laser Rangefinder (Trigonometry: Altitude / sin(abs(pitch)))
  const pitchRad = Math.max(0.1, Math.abs(session.gimbalPitchDeg) * Math.PI / 180);
  session.laserRangeM = Math.round(session.altitudeAglM / Math.sin(pitchRad));

  // 4. Computer Vision Detection Generator
  generateSyntheticDetections(session);

  // Keep log size bounded
  session.logHistory = session.logHistory.slice(0, 20);

  return session;
}

/**
 * Generate simulated computer vision target detections in the camera view
 */
function generateSyntheticDetections(session: DroneSession) {
  if (session.flightMode === 'LANDED') {
    session.detectedTargets = [];
    return;
  }

  const targets: DetectedTarget[] = [
    {
      id: 'TGT-VEH-01',
      label: 'SUV (Dark Grey) [MOVING]',
      confidence: 0.94,
      bbox: [32, 40, 18, 14],
      groundCoord: {
        x: session.pos.x + 2.4,
        y: session.pos.y - 1.8,
        ...gridToGps(session.pos.x + 2.4, session.pos.y - 1.8)
      },
      behavior: 'Transit at 38 km/h along sector artery',
    },
    {
      id: 'TGT-PERS-02',
      label: 'Individual (Thermal Anomaly)',
      confidence: 0.88,
      bbox: [58, 62, 10, 12],
      groundCoord: {
        x: session.pos.x - 3.1,
        y: session.pos.y + 2.2,
        ...gridToGps(session.pos.x - 3.1, session.pos.y + 2.2)
      },
      behavior: 'Stationary near perimeter fence',
    }
  ];

  if (session.opticalZoom >= 5) {
    targets.push({
      id: 'TGT-STRUCT-03',
      label: 'Radio Communications Mast',
      confidence: 0.96,
      bbox: [18, 22, 14, 28],
      groundCoord: {
        x: session.pos.x + 5.0,
        y: session.pos.y + 4.5,
        ...gridToGps(session.pos.x + 5.0, session.pos.y + 4.5)
      },
      behavior: 'Active RF Emission Cluster',
    });
  }

  session.detectedTargets = targets;
}

/**
 * Apply operator flight commands & gimbal adjustments
 */
export function controlDroneSession(
  sessionId: string,
  command: {
    action: 'ascend' | 'descend' | 'rotate_cw' | 'rotate_ccw' | 'set_mode' | 'set_sensor' | 'set_zoom' | 'set_gimbal_pitch' | 'set_gimbal_yaw' | 'orbit_pos';
    value?: any;
  }
): DroneSession | null {
  const session = droneSessions.get(sessionId);
  if (!session) return null;

  switch (command.action) {
    case 'ascend':
      session.altitudeAglM = Math.min(1200, session.altitudeAglM + 50);
      session.logHistory.unshift(`[${new Date().toLocaleTimeString()}] Operator command: Climb to ${session.altitudeAglM}m AGL.`);
      break;
    case 'descend':
      session.altitudeAglM = Math.max(100, session.altitudeAglM - 50);
      session.logHistory.unshift(`[${new Date().toLocaleTimeString()}] Operator command: Descend to ${session.altitudeAglM}m AGL.`);
      break;
    case 'rotate_cw':
      session.headingDeg = (session.headingDeg + 15) % 360;
      session.flightMode = 'MANUAL';
      session.logHistory.unshift(`[${new Date().toLocaleTimeString()}] Heading vector adjusted: ${session.headingDeg.toFixed(0)}° (CW).`);
      break;
    case 'rotate_ccw':
      session.headingDeg = (session.headingDeg - 15 + 360) % 360;
      session.flightMode = 'MANUAL';
      session.logHistory.unshift(`[${new Date().toLocaleTimeString()}] Heading vector adjusted: ${session.headingDeg.toFixed(0)}° (CCW).`);
      break;
    case 'set_mode':
      if (['MANUAL', 'WAYPOINT_PATROL', 'ORBIT_TARGET', 'RTL'].includes(command.value)) {
        session.flightMode = command.value as FlightMode;
        session.logHistory.unshift(`[${new Date().toLocaleTimeString()}] Autopilot mode switched to ${session.flightMode}.`);
      }
      break;
    case 'set_sensor':
      if (['EO_COLOR', 'IR_WHITE_HOT', 'IR_BLACK_HOT', 'NVG_GREEN'].includes(command.value)) {
        session.sensorMode = command.value as SensorMode;
        session.logHistory.unshift(`[${new Date().toLocaleTimeString()}] Gimbal sensor payload switched to ${session.sensorMode}.`);
      }
      break;
    case 'set_zoom':
      session.opticalZoom = Math.max(1, Math.min(30, Number(command.value) || 1));
      session.logHistory.unshift(`[${new Date().toLocaleTimeString()}] Optical zoom set to ${session.opticalZoom}x.`);
      break;
    case 'set_gimbal_pitch':
      session.gimbalPitchDeg = Math.max(-90, Math.min(20, Number(command.value) || -45));
      break;
    case 'set_gimbal_yaw':
      session.gimbalYawDeg = Math.max(-180, Math.min(180, Number(command.value) || 0));
      break;
    case 'orbit_pos':
      if (command.value && typeof command.value.x === 'number' && typeof command.value.y === 'number') {
        session.targetPos = { x: command.value.x, y: command.value.y };
        session.flightMode = 'ORBIT_TARGET';
        session.logHistory.unshift(`[${new Date().toLocaleTimeString()}] Orbiting target ground fix (${session.targetPos.x.toFixed(1)}, ${session.targetPos.y.toFixed(1)}).`);
      }
      break;
  }

  return session;
}

/**
 * Recall drone (Return-to-Launch)
 */
export function recallDroneSession(sessionId: string): DroneSession | null {
  const session = droneSessions.get(sessionId);
  if (!session) return null;
  session.flightMode = 'RTL';
  session.logHistory.unshift(`[${new Date().toLocaleTimeString()}] RTL (Return-to-Launch) engaged. Navigating to base coordinates (${session.homePos.x.toFixed(1)}, ${session.homePos.y.toFixed(1)}).`);
  return session;
}

/**
 * Terminate and clear drone session
 */
export function terminateDroneSession(sessionId: string): boolean {
  return droneSessions.delete(sessionId);
}
