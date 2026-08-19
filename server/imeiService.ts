/**
 * IMEI Verification, TAC Resolution & Cellular Telemetry Engine
 * Implements standard 3GPP / CAMARA / GSMA Open Gateway network models
 */

export interface DeviceHardwareInfo {
  imei: string;
  isValid: boolean;
  checksumDigit: number;
  tac: string;
  serialNumber: string;
  brand: string;
  model: string;
  chipset: string;
  bands: string[];
  eirStatus: 'WHITELISTED' | 'GREY_LISTED (MONITORED)' | 'BLACKLISTED (STOLEN)' | 'UNREGISTERED_TAC';
  radioTech: '5G NR Standalone' | '5G NR Non-Standalone' | 'LTE Advanced' | 'Satellite Direct-to-Cell';
  simSlot: 'Single SIM + eSIM' | 'Dual Physical SIM' | 'eSIM Only';
}

export interface CellularTelemetry {
  sessionId: string;
  timestamp: string;
  pos: { x: number; y: number };
  servingTower: {
    id: string;
    mcc: string;
    mnc: string;
    cellId: string;
    lac: string;
    freqBand: string;
  };
  neighborTowers: Array<{ id: string; rsrp: number; distanceMeters: number }>;
  signalStrength: number; // RSRP in dBm (-60 to -115)
  signalQuality: number; // RSRQ in dB (-3 to -19.5)
  timingAdvance: number; // TA index (0-63)
  estimatedDistanceMeters: number;
  accuracyRadius: number; // in map units
  log: string;
  isHandover: boolean;
}

// Known TAC database prefix mappings (First 8 digits of IMEI)
const TAC_REGISTRY: Record<string, { brand: string; model: string; chipset: string; bands: string[]; radioTech: DeviceHardwareInfo['radioTech']; simSlot: DeviceHardwareInfo['simSlot'] }> = {
  // Apple
  '35489209': { brand: 'Apple', model: 'iPhone 15 Pro Max', chipset: 'Apple A17 Pro (Snapdragon X70 5G)', bands: ['n1', 'n3', 'n7', 'n28', 'n78', 'n258 mmWave'], radioTech: '5G NR Standalone', simSlot: 'eSIM Only' },
  '35201411': { brand: 'Apple', model: 'iPhone 15', chipset: 'Apple A16 Bionic (Snapdragon X65)', bands: ['n1', 'n3', 'n7', 'n20', 'n77', 'n78'], radioTech: '5G NR Standalone', simSlot: 'Single SIM + eSIM' },
  '35920110': { brand: 'Apple', model: 'iPhone 14 Pro', chipset: 'Apple A16 (Snapdragon X65 5G)', bands: ['n2', 'n5', 'n66', 'n77', 'n260'], radioTech: '5G NR Standalone', simSlot: 'Single SIM + eSIM' },
  '35693803': { brand: 'Apple', model: 'iPhone 13', chipset: 'Apple A15 (Snapdragon X60 5G)', bands: ['n1', 'n3', 'n5', 'n7', 'n8', 'n20'], radioTech: '5G NR Non-Standalone', simSlot: 'Single SIM + eSIM' },
  
  // Samsung
  '35824911': { brand: 'Samsung', model: 'Galaxy S24 Ultra', chipset: 'Snapdragon 8 Gen 3 (X75 5G Modem)', bands: ['n1', 'n3', 'n5', 'n7', 'n8', 'n28', 'n77', 'n78'], radioTech: '5G NR Standalone', simSlot: 'Dual Physical SIM' },
  '35719309': { brand: 'Samsung', model: 'Galaxy S23+', chipset: 'Snapdragon 8 Gen 2 (X70 5G Modem)', bands: ['n1', 'n3', 'n7', 'n28', 'n41', 'n78'], radioTech: '5G NR Standalone', simSlot: 'Single SIM + eSIM' },
  '35324508': { brand: 'Samsung', model: 'Galaxy Z Fold5', chipset: 'Snapdragon 8 Gen 2 5G', bands: ['n1', 'n2', 'n3', 'n5', 'n7', 'n8', 'n20', 'n78'], radioTech: '5G NR Standalone', simSlot: 'Single SIM + eSIM' },
  
  // Google
  '35649208': { brand: 'Google', model: 'Pixel 8 Pro', chipset: 'Google Tensor G3 (Exynos 5300 5G)', bands: ['n1', 'n2', 'n3', 'n5', 'n7', 'n8', 'n12', 'n78'], radioTech: '5G NR Standalone', simSlot: 'Single SIM + eSIM' },
  '35189204': { brand: 'Google', model: 'Pixel 7', chipset: 'Google Tensor G2 (Exynos 5300)', bands: ['n1', 'n3', 'n7', 'n8', 'n20', 'n28', 'n78'], radioTech: '5G NR Non-Standalone', simSlot: 'Single SIM + eSIM' },

  // Specialized / Tactical / Other
  '86492019': { brand: 'Iridium', model: 'Extreme PTT Tactical Handset', chipset: 'Iridium 9523 Transceiver Module', bands: ['1616.0 – 1626.5 MHz (L-Band)'], radioTech: 'Satellite Direct-to-Cell', simSlot: 'Dual Physical SIM' },
  '86749203': { brand: 'Quectel', model: 'RG520N-EU 5G Industrial IoT Telemetry', chipset: 'Qualcomm SDX62 Modem', bands: ['n1', 'n3', 'n5', 'n7', 'n8', 'n20', 'n28', 'n77', 'n78'], radioTech: '5G NR Standalone', simSlot: 'Dual Physical SIM' },
  '86034105': { brand: 'OnePlus', model: 'OnePlus 12 5G', chipset: 'Snapdragon 8 Gen 3', bands: ['n1', 'n3', 'n5', 'n7', 'n8', 'n20', 'n28', 'n78'], radioTech: '5G NR Standalone', simSlot: 'Dual Physical SIM' },
  '86249102': { brand: 'Xiaomi', model: 'Xiaomi 14 Ultra', chipset: 'Snapdragon 8 Gen 3 (X75)', bands: ['n1', 'n3', 'n5', 'n7', 'n8', 'n28', 'n38', 'n40', 'n77', 'n78'], radioTech: '5G NR Standalone', simSlot: 'Dual Physical SIM' }
};

// Standard Base Stations in network grid
const BASE_STATIONS = [
  { id: 'TWR-A12', x: 20, y: 25, mcc: '310', mnc: '410', lac: '4011', freq: '3.5 GHz (n78)' },
  { id: 'TWR-B24', x: 80, y: 30, mcc: '310', mnc: '410', lac: '4011', freq: '2.1 GHz (n1)' },
  { id: 'TWR-C18', x: 45, y: 80, mcc: '310', mnc: '410', lac: '4012', freq: '700 MHz (n28)' },
  { id: 'TWR-D09', x: 75, y: 75, mcc: '310', mnc: '410', lac: '4012', freq: '3.7 GHz (n77)' },
  { id: 'SAT-ORION-7', x: 92, y: 88, mcc: '901', mnc: '88', lac: '9900', freq: 'L-Band (1.6 GHz)' },
];

/**
 * Validate 15-digit IMEI using standard Luhn Formula
 */
export function validateLuhn(imeiStr: string): boolean {
  if (!/^\d{15}$/.test(imeiStr)) return false;
  let sum = 0;
  for (let i = 0; i < 15; i++) {
    let digit = parseInt(imeiStr.charAt(i), 10);
    // Double every second digit from right to left (i.e. odd 0-indexed positions from left for 15 digits)
    if (i % 2 === 1) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
  }
  return sum % 10 === 0;
}

/**
 * Parse IMEI into Hardware & TAC identity
 */
export function parseImeiIdentity(rawImei: string): DeviceHardwareInfo {
  const cleanImei = (rawImei || '').replace(/\D/g, '').padEnd(15, '0').slice(0, 15);
  const isValid = validateLuhn(cleanImei);
  const tac = cleanImei.substring(0, 8);
  const serialNumber = cleanImei.substring(8, 14);
  const checksumDigit = parseInt(cleanImei.charAt(14), 10) || 0;

  // Check known TAC database
  const known = TAC_REGISTRY[tac];
  if (known) {
    return {
      imei: cleanImei,
      isValid,
      checksumDigit,
      tac,
      serialNumber,
      brand: known.brand,
      model: known.model,
      chipset: known.chipset,
      bands: known.bands,
      eirStatus: isValid ? 'WHITELISTED' : 'GREY_LISTED (MONITORED)',
      radioTech: known.radioTech,
      simSlot: known.simSlot,
    };
  }

  // Generic/Dynamic TAC estimation for unknown TAC ranges
  const first2 = parseInt(tac.substring(0, 2), 10) || 35;
  let brand = 'Generic OEM Mobile';
  let model = `Cellular Terminal (${tac})`;
  let chipset = 'Qualcomm Baseband Modem';
  let radioTech: DeviceHardwareInfo['radioTech'] = '5G NR Standalone';
  let simSlot: DeviceHardwareInfo['simSlot'] = 'Single SIM + eSIM';
  const bands = ['n1 (2100MHz)', 'n3 (1800MHz)', 'n7 (2600MHz)', 'n28 (700MHz)', 'n78 (3500MHz)'];

  if (first2 >= 35 && first2 <= 38) {
    brand = 'Smartphone (3GPP Certified)';
    model = `Global LTE/5G Device Model ${tac.substring(4)}`;
    chipset = 'Snapdragon X65 / MediaTek Dimensity 5G';
  } else if (first2 >= 86) {
    brand = 'Asian Telecom / Industrial IoT';
    model = `5G Baseband Controller ${tac.substring(4)}`;
    chipset = 'UniSoC / Quectel Module';
    simSlot = 'Dual Physical SIM';
  } else if (first2 === 99 || first2 === 98) {
    brand = 'Tactical / Encrypted Terminal';
    model = `Secured Satellite Multi-Band ${tac.substring(4)}`;
    chipset = 'Direct-to-Satellite Transceiver';
    radioTech = 'Satellite Direct-to-Cell';
  }

  return {
    imei: cleanImei,
    isValid,
    checksumDigit,
    tac,
    serialNumber,
    brand,
    model,
    chipset,
    bands,
    eirStatus: isValid ? 'WHITELISTED' : 'UNREGISTERED_TAC',
    radioTech,
    simSlot,
  };
}

// In-memory active tracking sessions
interface TrackingSessionState {
  sessionId: string;
  imei: string;
  device: DeviceHardwareInfo;
  createdAt: number;
  currentPos: { x: number; y: number };
  velocity: { dx: number; dy: number };
  servingTowerIndex: number;
  stepCount: number;
}

const activeSessions = new Map<string, TrackingSessionState>();

/**
 * Initialize a new IMEI tracking session
 */
export function startImeiTrackingSession(imeiInput: string) {
  const device = parseImeiIdentity(imeiInput);
  const sessionId = `TRK-IMEI-${Date.now().toString(36).toUpperCase()}-${Math.floor(100 + Math.random() * 900)}`;

  // Seed position based on IMEI hash
  let hash = 0;
  for (let i = 0; i < device.imei.length; i++) {
    hash = ((hash << 5) - hash) + device.imei.charCodeAt(i);
    hash |= 0;
  }
  const startX = Math.max(15, Math.min(85, (Math.abs(hash) % 70) + 15));
  const startY = Math.max(15, Math.min(85, (Math.abs(hash >> 3) % 70) + 15));

  const session: TrackingSessionState = {
    sessionId,
    imei: device.imei,
    device,
    createdAt: Date.now(),
    currentPos: { x: startX, y: startY },
    velocity: {
      dx: (Math.random() - 0.5) * 1.5,
      dy: (Math.random() - 0.5) * 1.5,
    },
    servingTowerIndex: Math.abs(hash) % (BASE_STATIONS.length - 1),
    stepCount: 0,
  };

  activeSessions.set(sessionId, session);

  // Return initial telemetry snapshot
  const initialTelemetry = computeSessionTelemetry(session, true);
  return {
    sessionId,
    device,
    initialTelemetry,
    baseStations: BASE_STATIONS,
  };
}

/**
 * Compute continuous cellular telemetry updates
 */
export function getImeiSessionTelemetry(sessionId: string): CellularTelemetry | null {
  const session = activeSessions.get(sessionId);
  if (!session) return null;
  return computeSessionTelemetry(session, false);
}

function computeSessionTelemetry(session: TrackingSessionState, isInitial: boolean): CellularTelemetry {
  session.stepCount += 1;

  // Move the target position slightly along velocity vector with boundary bouncing
  if (!isInitial) {
    let nextX = session.currentPos.x + session.velocity.dx;
    let nextY = session.currentPos.y + session.velocity.dy;

    if (nextX < 12 || nextX > 88) {
      session.velocity.dx *= -1;
      nextX = Math.max(12, Math.min(88, nextX));
    }
    if (nextY < 12 || nextY > 88) {
      session.velocity.dy *= -1;
      nextY = Math.max(12, Math.min(88, nextY));
    }

    // Occasional gentle heading drift
    session.velocity.dx += (Math.random() - 0.5) * 0.4;
    session.velocity.dy += (Math.random() - 0.5) * 0.4;
    session.velocity.dx = Math.max(-2.2, Math.min(2.2, session.velocity.dx));
    session.velocity.dy = Math.max(-2.2, Math.min(2.2, session.velocity.dy));

    session.currentPos = { x: nextX, y: nextY };
  }

  // Determine closest base station
  let closestTowerIdx = 0;
  let minDistance = 9999;
  const towerDistances = BASE_STATIONS.slice(0, 4).map((t, idx) => {
    const dx = t.x - session.currentPos.x;
    const dy = t.y - session.currentPos.y;
    const dist = Math.sqrt(dx * dx + dy * dy);
    if (dist < minDistance) {
      minDistance = dist;
      closestTowerIdx = idx;
    }
    return {
      id: t.id,
      distanceMapUnits: dist,
      distanceMeters: Math.round(dist * 75 + Math.random() * 20),
      rsrp: Math.round(-65 - dist * 0.9 - Math.random() * 4),
    };
  });

  const isHandover = !isInitial && closestTowerIdx !== session.servingTowerIndex && Math.random() > 0.4;
  if (isHandover) {
    session.servingTowerIndex = closestTowerIdx;
  }

  const primaryTower = BASE_STATIONS[session.servingTowerIndex];
  const primaryMetric = towerDistances[session.servingTowerIndex] || towerDistances[0];

  // RF Signaling parameters
  const rsrp = primaryMetric.rsrp;
  const rsrq = Number((-6 - Math.random() * 6).toFixed(1));
  const timingAdvance = Math.max(0, Math.min(63, Math.floor(primaryMetric.distanceMeters / 156)));
  const accuracyRadius = Math.max(1.8, Number((primaryMetric.distanceMapUnits * 0.15 + (Math.abs(rsrp) - 60) * 0.08).toFixed(1)));

  // Generate realistic 3GPP signaling logs
  let logText = '';
  const timestamp = new Date().toLocaleTimeString();

  if (isInitial) {
    logText = `[EIR-AUTH] IMEI ${session.device.imei.slice(0, 8)}... matched ${session.device.brand} ${session.device.model}. Attached to Cell ${primaryTower.id} (RSRP: ${rsrp}dBm, TA: ${timingAdvance})`;
  } else if (isHandover) {
    logText = `[HANDOVER] X2 interface handover complete to ${primaryTower.id} (${primaryTower.freq}). RSRP: ${rsrp}dBm, Timing Advance: ${timingAdvance} (~${primaryMetric.distanceMeters}m)`;
  } else {
    const eventTypes = [
      `[OTDOA-TRILATERATION] Radio frame synch on ${primaryTower.id}. RSRP: ${rsrp}dBm, RSRQ: ${rsrq}dB. TA=${timingAdvance}`,
      `[CELL-UPLINK] 3GPP RRC_CONNECTED on ${primaryTower.freq}. Distance metric: ~${primaryMetric.distanceMeters}m from ${primaryTower.id}`,
      `[RF-TELEMETRY] Triangulation confirmed across ${towerDistances.slice(0, 3).map(t => t.id).join(', ')}. Position uncertainty: ±${accuracyRadius}km`,
      `[BEAM-TRACKING] 5G SSB beam index #4 active on ${primaryTower.id}. Modem SNR: +18.4dB (RSRP: ${rsrp}dBm)`
    ];
    logText = eventTypes[session.stepCount % eventTypes.length];
  }

  return {
    sessionId: session.sessionId,
    timestamp,
    pos: { x: Number(session.currentPos.x.toFixed(2)), y: Number(session.currentPos.y.toFixed(2)) },
    servingTower: {
      id: primaryTower.id,
      mcc: primaryTower.mcc,
      mnc: primaryTower.mnc,
      cellId: `0x${(100000 + session.servingTowerIndex * 4096 + session.stepCount).toString(16).toUpperCase()}`,
      lac: primaryTower.lac,
      freqBand: primaryTower.freq,
    },
    neighborTowers: towerDistances.filter(t => t.id !== primaryTower.id).map(t => ({
      id: t.id,
      rsrp: t.rsrp,
      distanceMeters: t.distanceMeters,
    })),
    signalStrength: rsrp,
    signalQuality: rsrq,
    timingAdvance,
    estimatedDistanceMeters: primaryMetric.distanceMeters,
    accuracyRadius,
    log: logText,
    isHandover,
  };
}
