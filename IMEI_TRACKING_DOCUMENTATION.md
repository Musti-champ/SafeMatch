# Trackme 2.0: IMEI Cellular Tracking System Documentation

## 1. Overview & Architecture

Trackme 2.0 implements a full-stack **3GPP-compliant IMEI (International Mobile Equipment Identity) Identification and Cellular Triangulation Subsystem**. This engine connects client-side coordination vector commands directly with an Express backend service that resolves hardware identities, queries simulated or real Equipment Identity Registers (EIR), computes multilateration across base stations, and streams real-time radio telemetry.

```
+-------------------------------------------------------------------------------+
|                             TRACKME 2.0 FRONTEND                              |
|   - Vector Type: IMEI (15-digit)                                              |
|   - Real-time Map Visualizer (Base Stations, Uncertainty Radius, Trajectory)  |
|   - 3GPP Hardware & EIR Analysis Panel                                        |
|   - Cellular Telemetry Event Feed                                             |
+-------------------------------------------------------------------------------+
                                      |  ^
                POST /initiate        |  |  GET /:sessionId/telemetry
                                      v  |
+-------------------------------------------------------------------------------+
|                             EXPRESS REST BACKEND                              |
|   - /server.ts & /server/imeiService.ts                                       |
|   - Luhn Checksum & Structure Validation                                      |
|   - TAC (Type Allocation Code) Resolution Engine                              |
|   - EIR Status Verifier (WHITELISTED / MONITORED / BLACKLISTED)               |
|   - Stateful Multilateration & RF Telemetry Generator (RSRP, RSRQ, TA, LAC)   |
+-------------------------------------------------------------------------------+
                                      |  ^
                                      v  |
+-------------------------------------------------------------------------------+
|                   CELLULAR NETWORK & HARDWARE INTERCONNECT                    |
|   - CAMARA / GSMA Open Gateway & Telco GMLC/SMLC Location APIs                |
|   - Open RAN / Open5GS / srsRAN Base Station Clusters                         |
|   - Software Defined Radios (SDR) & GPSDO Timing Clocks                       |
+-------------------------------------------------------------------------------+
```

---

## 2. API Endpoints & Data Model

### A. Endpoints

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `POST` | `/api/tracker/imei/validate` | Validates 15-digit Luhn checksum and returns device hardware specifications. |
| `POST` | `/api/tracker/imei/initiate` | Initiates an active tracking session, attaches to EIR/HLR, and starts radio telemetry. |
| `GET` | `/api/tracker/imei/:sessionId/telemetry` | Polls real-time RF telemetry (RSRP, RSRQ, Timing Advance, serving/neighbor cells). |

### B. Hardware & Telemetry Data Schema

```typescript
export interface DeviceHardwareInfo {
  imei: string;
  isValid: boolean;
  checksumDigit: number;
  tac: string;               // 8-digit Type Allocation Code
  serialNumber: string;      // 6-digit Device Serial Number
  brand: string;             // e.g. Apple, Samsung, Google, Iridium
  model: string;             // e.g. iPhone 15 Pro Max, Galaxy S24 Ultra
  chipset: string;           // Baseband modem (e.g. Snapdragon X75 5G)
  bands: string[];           // Supported RF bands (e.g. n1, n3, n78, mmWave)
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
    mcc: string;             // Mobile Country Code (e.g., 310)
    mnc: string;             // Mobile Network Code (e.g., 410)
    cellId: string;          // Cell Identifier
    lac: string;             // Location Area Code
    freqBand: string;        // Carrier frequency band (e.g., 3.5 GHz n78)
  };
  neighborTowers: Array<{ id: string; rsrp: number; distanceMeters: number }>;
  signalStrength: number;     // RSRP in dBm (-60 to -115)
  signalQuality: number;      // RSRQ in dB (-3 to -19.5)
  timingAdvance: number;      // 3GPP TA index (0 - 63)
  estimatedDistanceMeters: number;
  accuracyRadius: number;     // Uncertainty radius in map units
  log: string;                // Real-time engineering log
  isHandover: boolean;        // Indicates cell tower handover
}
```

---

## 3. Physical Hardware Requirements for Real-World Deployment

To transition from the current development/simulation stack to a live, production-grade or tactical field tracking deployment, the following hardware components and interconnects are required:

### A. Radio Frequency (RF) & Software-Defined Radio (SDR) Hardware
1. **High-Performance SDR Transceivers**:
   - **Ettus USRP B210 / X310 / N320**: Full-duplex RF transceiver with wide frequency coverage (70 MHz to 6 GHz) capable of decoding 5G NR and LTE downlink/uplink signaling bands (B1, B3, B7, B20, B28, n77, n78).
   - **bladeRF 2.0 micro xA9 / HackRF One**: Portable Sub-6 GHz monitoring and signal capture devices for field mobile deployments.
2. **Precision Clock Synchronization (GPSDO)**:
   - **GPS-Disciplined Oscillators (e.g., Jackson Labs / Ettus GPSDO)**: Essential for sub-nanosecond clock synchronization across multiple receiver stations to perform **Time Difference of Arrival (TDoA)** multilateration accurately.

### B. Antenna & RF Front-End Systems
1. **Directional Log-Periodic & Patch Antennas**:
   - 698 MHz – 6000 MHz ultra-wideband directional antennas for **Angle of Arrival (AoA)** measurement and bearing resolution.
2. **Omnidirectional High-Gain Mobile Antennas**:
   - Multi-band cellular whips (0.5 – 6 GHz) with Low-Loss RG-400 / LMR-400 coaxial cabling.
3. **RF Amplification & Filtering**:
   - Low-Noise Amplifiers (LNA) with +20 dB gain and low noise figure (< 1.2 dB) to intercept weak edge-of-cell signals.
   - Cavity bandpass filters for specific cellular uplink bands (e.g., UL 832–862 MHz / 1710–1785 MHz).

### C. Base Station Emulation & Open RAN Core Servers
1. **Processing Nodes / Edge Compute Servers**:
   - Ruggedized rackmount or tactical edge computing servers (minimum 16-core Intel Xeon / AMD EPYC, 64GB ECC RAM, NVMe storage).
2. **Open RAN Software Stacks**:
   - **Open5GS**: 5G Core (5GC) & EPC core network supporting EIR, HSS, UDM, and AMF functions.
   - **srsRAN 4G/5G / OpenAirInterface (OAI)**: Open-source radio access software to operate private or test eNodeB / gNodeB cells.
   - **Amarisoft Callbox Classic / Pro**: Commercial-grade 4G/5G base station emulation test set.

### D. Telecommunications Gateway Hardware (Carrier-Grade Lawful Intercept)
For legal, authorized carrier-level tracking without field SDR sensors:
1. **CAMARA / GSMA Open Gateway Appliances**:
   - Secure HTTPS/TLS 1.3 edge gateways interfacing with Carrier **Location Verification** and **Device Status** APIs.
2. **GMLC (Gateway Mobile Location Centre) & SMLC (Serving Mobile Location Centre)**:
   - Signaling hardware interfaces communicating over **SIGTRAN (SS7-over-IP)** or **Diameter Routing Agents (DRA)** with core network operators.
3. **Hardware Security Modules (HSM)**:
   - FIPS 140-2 Level 3 HSM (e.g., Thales Luna, YubiHSM 2) to store carrier API certificates and authentication tokens.

### E. Tactical Field Deployment Hardware (Vehicular & UAS/Drone Payloads)
1. **Vehicular Mast Mounts**:
   - Pneumatic telescopic masts (6m to 12m) with pan-tilt directional antenna rotators for triangulating distant handsets.
2. **Surveillance Drone Airborne Pods**:
   - Lightweight RF sensor payload (< 850g) mounted on UAV platforms (e.g., DJI Matrice 350 RTK) connected via telemetry datalink (as represented by the drone surveillance mode in the UI).

---

## 4. Telemetry Calculation Principles

### 1. Timing Advance (TA) Distance Formula
In 3GPP LTE and 5G networks, the base station assigns a Timing Advance value to offset propagation delays. The distance $d$ from the serving cell tower is calculated as:
$$d \approx \text{TA} \times \frac{c \times T_s}{2} \approx \text{TA} \times 78.12 \text{ meters}$$
*(where $c$ is the speed of light and $T_s$ is the basic time unit of $32.55\text{ ns}$ for LTE).*

### 2. Multi-Cell Multilateration (TDoA)
When the mobile station is in range of 3 or more cell towers ($T_1, T_2, T_3$), hyperbolic multilateration determines position $(x, y)$ by solving:
$$\sqrt{(x - x_i)^2 + (y - y_i)^2} - \sqrt{(x - x_1)^2 + (y - y_1)^2} = c \cdot \Delta t_{i,1}$$
where $\Delta t_{i,1}$ is the measured time difference between station $i$ and reference station $1$.

### 3. Signal Metrics
- **RSRP (Reference Signal Received Power)**: Measures received signal strength in dBm (Typical range: $-60\text{ dBm}$ [Excellent] to $-115\text{ dBm}$ [Cell Edge]).
- **RSRQ (Reference Signal Received Quality)**: Measures interference and signal-to-noise ratio in dB (Typical range: $-3\text{ dB}$ [Clean] to $-19.5\text{ dB}$ [High Interference]).

---

## 5. Usage in Trackme 2.0

1. Navigate to the **Global Tracking & Coordination** section on the main dashboard.
2. Select **Vector Type**: `IMEI (Cellular 3GPP)`.
3. Enter any 15-digit valid IMEI (or click one of the quick presets like **iPhone 15 Pro**, **Galaxy S24 Ultra**, **Pixel 8 Pro**, or **Iridium Tactical**).
4. Click **Initiate**.
5. The application establishes the session with the Express backend, resolves hardware specs, displays the **3GPP Hardware & EIR** analysis card, and dynamically updates the geographic map, signal metrics, and engineering logs.
6. Click **Export Case File** to push the complete telemetry dossier to active case files.
