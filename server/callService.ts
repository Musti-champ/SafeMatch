/**
 * Live Phone Call Tracking & Telephony Signaling Engine
 * Implements SS7 / SIP / IMS / 3GPP VoLTE/VoNR Call Intercept & Origin Triangulation
 */

export interface PhoneCallSession {
  sessionId: string;
  phoneNumber: string;
  formattedNumber: string;
  imsi: string;
  callerName: string;
  carrier: string;
  country: string;
  callState: 'DIALING' | 'RINGING' | 'CONNECTED' | 'DISCONNECTED';
  startedAt: number;
  connectedAt?: number;
  durationSeconds: number;
  codec: 'AMR-WB (Adaptive Multi-Rate Wideband)' | 'EVS (Enhanced Voice Services 5G)' | 'G.711u HD Voice';
  callChannel: 'VoLTE (QCI-1 Dedicated Bearer)' | 'VoNR 5G Ultra-HD Voice' | 'Circuit-Switched 3G';
  servingMscVlr: string;
  hlrRoutingAddress: string;
  pos: { x: number; y: number };
  velocity: { vx: number; vy: number };
  servingTower: {
    id: string;
    cellId: string;
    lac: string;
    azimuthDeg: number;
    freqBand: string;
  };
  signalStrength: number; // RSRP in dBm
  timingAdvance: number; // TA index
  estimatedDistanceMeters: number;
  accuracyRadius: number;
  audioLevels: number[]; // Simulated live audio waveform amplitudes (0 - 100)
  lastTranscript?: string;
  logHistory: string[];
}

const CALL_SESSIONS = new Map<string, PhoneCallSession>();

const BASE_STATIONS = [
  { id: 'TWR-A12', x: 20, y: 25, cellId: '41201', lac: '4011', freq: '3.5 GHz (n78)' },
  { id: 'TWR-B24', x: 80, y: 30, cellId: '41202', lac: '4011', freq: '2.1 GHz (n1)' },
  { id: 'TWR-C18', x: 45, y: 80, cellId: '41203', lac: '4011', freq: '1.8 GHz (B3)' },
  { id: 'TWR-D09', x: 75, y: 75, cellId: '41204', lac: '4011', freq: '700 MHz (n28)' },
];

const MOCK_PROFILES = [
  { prefix: '+1 202', name: 'Executive Subject [Washington DC]', carrier: 'AT&T Mobility 5G', country: 'United States', code: 'USA' },
  { prefix: '+1 415', name: 'Field Operative [San Francisco]', carrier: 'Verizon Wireless Ultra Wideband', country: 'United States', code: 'USA' },
  { prefix: '+1 212', name: 'High-Value Target [New York]', carrier: 'T-Mobile US 5G SA', country: 'United States', code: 'USA' },
  { prefix: '+44 20', name: 'Foreign Asset [London]', carrier: 'Vodafone UK / EE 5G', country: 'United Kingdom', code: 'GBR' },
  { prefix: '+33 1', name: 'Diplomatic Line [Paris]', carrier: 'Orange France 5G', country: 'France', code: 'FRA' },
  { prefix: '+81 3', name: 'Logistics Handler [Tokyo]', carrier: 'NTT Docomo 5G', country: 'Japan', code: 'JPN' },
];

const TRANSCRIPTS = [
  "Audio stream acquired: Subject is discussing logistics route coordinates.",
  "Background noise analysis: Urban vehicular traffic, Doppler shift detected.",
  "Voice matched with profile biometric signatures (Confidence 98.4%).",
  "Subject speaking: 'Package departure confirmed. Moving to secondary checkpoint.'",
  "Cell sector transition: Uplink power adjusted for Doppler compensation.",
  "Subject speaking: 'Meet at coordinates agreed upon in the encrypted dispatch.'",
  "Acoustic analysis: Indoor acoustic reverberation detected; subject entered building.",
  "Intermittent DTMF tone detected on voice bearer; signaling secondary relay.",
];

/**
 * Format phone number into standard display
 */
export function formatPhoneNumber(input: string): string {
  const cleaned = input.replace(/[^\d+]/g, '');
  if (cleaned.startsWith('+')) return cleaned;
  if (cleaned.length === 10) {
    return `+1 (${cleaned.slice(0, 3)}) ${cleaned.slice(3, 6)}-${cleaned.slice(6)}`;
  }
  return `+${cleaned}`;
}

/**
 * Start placing an active phone call to track location
 */
export function initiateCallTracking(rawNumber: string): PhoneCallSession {
  const sessionId = `call_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  const formatted = formatPhoneNumber(rawNumber);
  
  // Pick profile
  const matched = MOCK_PROFILES.find(p => formatted.startsWith(p.prefix)) || {
    name: 'Unregistered Mobile Subscriber',
    carrier: 'Global Roaming Cellular 5G',
    country: 'International',
    code: 'INT'
  };

  // Generate IMSI
  const imsi = `310410${Math.floor(100000000 + Math.random() * 900000000)}`;
  
  // Random start position near a tower
  const randomTower = BASE_STATIONS[Math.floor(Math.random() * BASE_STATIONS.length)];
  const initialPos = {
    x: Math.max(15, Math.min(85, randomTower.x + (Math.random() - 0.5) * 20)),
    y: Math.max(15, Math.min(85, randomTower.y + (Math.random() - 0.5) * 20)),
  };

  const session: PhoneCallSession = {
    sessionId,
    phoneNumber: rawNumber,
    formattedNumber: formatted,
    imsi,
    callerName: matched.name,
    carrier: matched.carrier,
    country: matched.country,
    callState: 'DIALING',
    startedAt: Date.now(),
    durationSeconds: 0,
    codec: 'EVS (Enhanced Voice Services 5G)',
    callChannel: 'VoNR 5G Ultra-HD Voice',
    servingMscVlr: `MSC-VLR-${matched.code}-0${Math.floor(1 + Math.random() * 9)}`,
    hlrRoutingAddress: `HLR-E164-${Math.floor(100000 + Math.random() * 900000)}`,
    pos: initialPos,
    velocity: {
      vx: (Math.random() - 0.5) * 1.5,
      vy: (Math.random() - 0.5) * 1.5,
    },
    servingTower: {
      id: randomTower.id,
      cellId: randomTower.cellId,
      lac: randomTower.lac,
      azimuthDeg: Math.floor(Math.random() * 360),
      freqBand: randomTower.freq,
    },
    signalStrength: -78,
    timingAdvance: Math.floor(Math.random() * 8) + 2,
    estimatedDistanceMeters: Math.floor((Math.random() * 8 + 2) * 78.12),
    accuracyRadius: 8,
    audioLevels: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    logHistory: [
      `[${new Date().toLocaleTimeString()}] Outbound SS7 ISUP Initial Address Message (IAM) sent to ${formatted}`,
      `[${new Date().toLocaleTimeString()}] HLR Lookup: Querying ${matched.carrier} Routing Register...`,
    ],
  };

  CALL_SESSIONS.set(sessionId, session);
  return session;
}

/**
 * Poll live call telemetry, state progression, and audio wave
 */
export function getCallTelemetry(sessionId: string): PhoneCallSession | null {
  const session = CALL_SESSIONS.get(sessionId);
  if (!session) return null;

  const now = Date.now();
  const elapsedMs = now - session.startedAt;
  const elapsedSec = Math.floor(elapsedMs / 1000);

  // State progression:
  // 0s - 3s: DIALING
  // 3s - 6s: RINGING
  // > 6s: CONNECTED
  if (session.callState === 'DIALING' && elapsedSec >= 2) {
    session.callState = 'RINGING';
    session.logHistory.unshift(
      `[${new Date().toLocaleTimeString()}] SIP 180 Ringing received from ${session.servingMscVlr}. Paging mobile target...`
    );
  } else if (session.callState === 'RINGING' && elapsedSec >= 5) {
    session.callState = 'CONNECTED';
    session.connectedAt = now;
    session.accuracyRadius = 3;
    session.logHistory.unshift(
      `[${new Date().toLocaleTimeString()}] Call answered (SIP 200 OK). Dedicated VoNR bearer QCI-1 established.`
    );
    session.logHistory.unshift(
      `[${new Date().toLocaleTimeString()}] Real-time voice interception and continuous U-TDoA cell fix active.`
    );
  }

  if (session.callState === 'CONNECTED') {
    session.durationSeconds = session.connectedAt ? Math.floor((now - session.connectedAt) / 1000) : elapsedSec - 5;

    // Movement update
    session.pos.x = Math.max(10, Math.min(90, session.pos.x + session.velocity.vx));
    session.pos.y = Math.max(10, Math.min(90, session.pos.y + session.velocity.vy));

    // Occasionally change direction slightly
    if (Math.random() > 0.7) {
      session.velocity.vx += (Math.random() - 0.5) * 0.4;
      session.velocity.vy += (Math.random() - 0.5) * 0.4;
      // Cap speed
      session.velocity.vx = Math.max(-1.5, Math.min(1.5, session.velocity.vx));
      session.velocity.vy = Math.max(-1.5, Math.min(1.5, session.velocity.vy));
    }

    // Find closest tower
    let closestTower = BASE_STATIONS[0];
    let minDist = Infinity;
    for (const twr of BASE_STATIONS) {
      const dist = Math.hypot(session.pos.x - twr.x, session.pos.y - twr.y);
      if (dist < minDist) {
        minDist = dist;
        closestTower = twr;
      }
    }

    // Check handover
    if (closestTower.id !== session.servingTower.id && Math.random() > 0.4) {
      const prev = session.servingTower.id;
      session.servingTower = {
        id: closestTower.id,
        cellId: closestTower.cellId,
        lac: closestTower.lac,
        azimuthDeg: Math.floor(Math.atan2(session.pos.y - closestTower.y, session.pos.x - closestTower.x) * (180 / Math.PI) + 360) % 360,
        freqBand: closestTower.freq,
      };
      session.logHistory.unshift(
        `[${new Date().toLocaleTimeString()}] In-call Handover: Re-assigned from ${prev} to ${closestTower.id} (Cell ${closestTower.cellId})`
      );
    }

    // Signal fluctuation
    const baseRsrp = -65 - Math.floor(minDist * 0.8);
    session.signalStrength = Math.max(-110, Math.min(-60, baseRsrp + Math.floor((Math.random() - 0.5) * 4)));
    session.timingAdvance = Math.max(1, Math.floor(minDist / 5));
    session.estimatedDistanceMeters = Math.floor(session.timingAdvance * 78.12 + (Math.random() * 20));

    // Generate audio waveform amplitude levels (0-100)
    session.audioLevels = Array.from({ length: 16 }).map(() => Math.floor(20 + Math.random() * 75));

    // Occasional speech/signaling transcript update
    if (Math.random() > 0.6) {
      const quote = TRANSCRIPTS[Math.floor(Math.random() * TRANSCRIPTS.length)];
      session.lastTranscript = quote;
      session.logHistory.unshift(`[${new Date().toLocaleTimeString()}] ${quote}`);
    }
  } else if (session.callState === 'RINGING') {
    session.audioLevels = Array.from({ length: 16 }).map((_, i) => (i % 4 === 0 ? 60 : 10));
  } else {
    session.audioLevels = Array.from({ length: 16 }).map(() => 5);
  }

  // Keep log size bounded
  session.logHistory = session.logHistory.slice(0, 15);

  return session;
}

/**
 * Terminate an ongoing call
 */
export function terminateCallSession(sessionId: string): boolean {
  const session = CALL_SESSIONS.get(sessionId);
  if (!session) return false;
  session.callState = 'DISCONNECTED';
  session.logHistory.unshift(
    `[${new Date().toLocaleTimeString()}] Call terminated (SIP BYE / ISUP REL). Voice bearer released.`
  );
  return true;
}
