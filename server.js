
const express = require("express");
const cors = require("cors");
const { randomUUID } = require("crypto");
const { AccessToken, RoomServiceClient } =
  require("livekit-server-sdk");

require("dotenv").config();

const app = express();

app.use(cors());
app.use(express.json());
app.use(express.static("public"));

const PORT = process.env.PORT || 3000;
const API_KEY = process.env.LIVEKIT_API_KEY;
const API_SECRET = process.env.LIVEKIT_API_SECRET;
const LIVEKIT_URL = process.env.LIVEKIT_URL;

if (!API_KEY || !API_SECRET || !LIVEKIT_URL) {
  throw new Error("Konfigurasi LiveKit belum lengkap.");
}

const livekitHost = LIVEKIT_URL.replace(/^wss:/, "https:")
  .replace(/^ws:/, "http:");

const roomService = new RoomServiceClient(
  livekitHost,
  API_KEY,
  API_SECRET
);

// Membuat ruangan baru.
app.post("/api/rooms", async (req, res) => {
  try {
    const roomName = "KPLI-" +
      randomUUID().replace(/-/g, "").slice(0, 10).toUpperCase();

    await roomService.createRoom({
      name: roomName,
      maxParticipants: 30,
      emptyTimeout: 600,
      metadata: JSON.stringify({
        application: "KPLI.COM"
      })
    });

    res.json({
      success: true,
      room: roomName
    });

  } catch (error) {
    console.error(error);
    res.status(500).json({
      error: "Gagal membuat ruangan meeting."
    });
  }
});

// Membuat token untuk peserta.
app.post("/api/token", async (req, res) => {
  try {
    const { room, name } = req.body;

    if (
      typeof room !== "string" ||
      !/^KPLI-[A-F0-9]{10}$/.test(room)
    ) {
      return res.status(400).json({
        error: "Kode ruangan tidak valid."
      });
    }

    if (
      typeof name !== "string" ||
      !name.trim() ||
      name.trim().length > 40
    ) {
      return res.status(400).json({
        error: "Nama peserta tidak valid."
      });
    }

    const participants = await roomService.listParticipants(room);

    if (participants.length >= 30) {
      return res.status(403).json({
        error: "Ruangan sudah penuh. Maksimal 30 peserta."
      });
    }

    const identity = "user-" +
      randomUUID().replace(/-/g, "").slice(0, 16);

    const token = new AccessToken(
      API_KEY,
      API_SECRET,
      {
        identity,
        name: name.trim(),
        ttl: "2h"
      }
    );

    token.addGrant({
      roomJoin: true,
      room: room,
      canPublish: true,
      canSubscribe: true,
      canPublishData: true
    });

    const jwt = await token.toJwt();

    res.json({
      success: true,
      token: jwt,
      url: LIVEKIT_URL
    });

  } catch (error) {
    console.error(error);
    res.status(500).json({
      error: "Tidak dapat bergabung. Periksa kode ruangan."
    });
  }
});

app.get("/api/health", (req, res) => {
  res.json({
    status: "OK",
    application: "KPLI.COM"
  });
});

app.listen(PORT, () => {
  console.log("KPLI.COM berjalan pada port " + PORT);
});
      
