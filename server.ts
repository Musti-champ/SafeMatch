import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import {
  parseImeiIdentity,
  startImeiTrackingSession,
  getImeiSessionTelemetry,
} from "./server/imeiService.ts";
import {
  initiateCallTracking,
  getCallTelemetry,
  terminateCallSession,
} from "./server/callService.ts";
import {
  launchDroneSession,
  getDroneTelemetry,
  controlDroneSession,
  recallDroneSession,
} from "./server/droneService.ts";

async function startServer() {
  const app = express();
  const PORT = 3000;

  // JSON request body parser
  app.use(express.json());

  // Health check endpoint
  app.get("/api/health", (req, res) => {
    res.json({ status: "ok", timestamp: new Date().toISOString() });
  });

  // IMEI Fast Validation & TAC Specs Lookup
  app.post("/api/tracker/imei/validate", (req, res) => {
    const { imei } = req.body;
    if (!imei || typeof imei !== 'string') {
      return res.status(400).json({ error: "Missing or invalid 'imei' string parameter" });
    }
    const deviceInfo = parseImeiIdentity(imei);
    res.json({ deviceInfo });
  });

  // IMEI Session Initiation (Registers cellular context, attaches to EIR/HLR, returns initial telemetry)
  app.post("/api/tracker/imei/initiate", (req, res) => {
    const { imei } = req.body;
    if (!imei || typeof imei !== 'string') {
      return res.status(400).json({ error: "Missing or invalid 'imei' parameter" });
    }

    try {
      const sessionResult = startImeiTrackingSession(imei);
      res.json({
        success: true,
        sessionId: sessionResult.sessionId,
        device: sessionResult.device,
        telemetry: sessionResult.initialTelemetry,
        baseStations: sessionResult.baseStations,
      });
    } catch (err: any) {
      console.error("Error starting IMEI session:", err);
      res.status(500).json({ error: "Failed to initiate IMEI tracking session", details: err.message });
    }
  });

  // IMEI Live Telemetry Polling Endpoint (Computes updated multilateration, handoffs, and RF signal)
  app.get("/api/tracker/imei/:sessionId/telemetry", (req, res) => {
    const { sessionId } = req.params;
    const telemetry = getImeiSessionTelemetry(sessionId);
    if (!telemetry) {
      return res.status(404).json({ error: "Session expired or not found" });
    }
    res.json({ success: true, telemetry });
  });

  // Live Phone Call Tracking: Dial Endpoint (Places SS7 / SIP call and starts tracking session)
  app.post("/api/tracker/call/dial", (req, res) => {
    const { phoneNumber } = req.body;
    if (!phoneNumber || typeof phoneNumber !== "string") {
      return res.status(400).json({ error: "Missing or invalid 'phoneNumber' parameter" });
    }

    try {
      const session = initiateCallTracking(phoneNumber);
      res.json({
        success: true,
        session,
      });
    } catch (err: any) {
      console.error("Error initiating phone call tracking:", err);
      res.status(500).json({ error: "Failed to initiate call tracking", details: err.message });
    }
  });

  // Live Phone Call Telemetry & Audio Stream Polling
  app.get("/api/tracker/call/:sessionId/telemetry", (req, res) => {
    const { sessionId } = req.params;
    const session = getCallTelemetry(sessionId);
    if (!session) {
      return res.status(404).json({ error: "Call session not found or terminated" });
    }
    res.json({ success: true, session });
  });

  // Live Phone Call Hangup Endpoint
  app.post("/api/tracker/call/:sessionId/hangup", (req, res) => {
    const { sessionId } = req.params;
    const success = terminateCallSession(sessionId);
    res.json({ success });
  });

  // Drone Surveillance: Launch Mission
  app.post("/api/tracker/drone/launch", (req, res) => {
    try {
      const { launchSector, targetPos, callsign, modelIndex } = req.body || {};
      const session = launchDroneSession({ launchSector, targetPos, callsign, modelIndex });
      res.json({ success: true, session });
    } catch (err: any) {
      console.error("Error launching drone session:", err);
      res.status(500).json({ error: "Failed to launch drone session", details: err.message });
    }
  });

  // Drone Surveillance: Telemetry Stream Polling
  app.get("/api/tracker/drone/:sessionId/telemetry", (req, res) => {
    const { sessionId } = req.params;
    const session = getDroneTelemetry(sessionId);
    if (!session) {
      return res.status(404).json({ error: "Drone session not found or terminated" });
    }
    res.json({ success: true, session });
  });

  // Drone Surveillance: Command & Control
  app.post("/api/tracker/drone/:sessionId/control", (req, res) => {
    const { sessionId } = req.params;
    const { action, value } = req.body || {};
    if (!action) {
      return res.status(400).json({ error: "Missing 'action' parameter" });
    }
    const session = controlDroneSession(sessionId, { action, value });
    if (!session) {
      return res.status(404).json({ error: "Drone session not found" });
    }
    res.json({ success: true, session });
  });

  // Drone Surveillance: Recall (Return-to-Launch)
  app.post("/api/tracker/drone/:sessionId/recall", (req, res) => {
    const { sessionId } = req.params;
    const session = recallDroneSession(sessionId);
    if (!session) {
      return res.status(404).json({ error: "Drone session not found" });
    }
    res.json({ success: true, session });
  });

  // Mount Vite Middleware in Development, Static Serving in Production
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Trackme 2.0 Server active on http://0.0.0.0:${PORT}`);
  });
}

startServer();
