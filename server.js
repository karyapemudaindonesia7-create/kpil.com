
const express = require("express");
const cors = require("cors");
const crypto = require("crypto");
const {
  AccessToken,
  RoomServiceClient
} = require("livekit-server-sdk");
require("dotenv").config();

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static("public"));

const PORT = process.env.PORT || 3000;
const URL = process.env.LIVEKIT_URL;
const KEY = process.env.LIVEKIT_API_KEY;
const SECRET = process.env.LIVEKIT_API_SECRET;
const HOST_PASSWORD = process.env.HOST_PASSWORD;
const SESSION_SECRET = process.env.SESSION_SECRET;
const ROOM = "KPLI-RUANG-KETUA";

if (!URL || !KEY || !SECRET || !HOST_PASSWORD || !SESSION_SECRET) {
  throw new Error("Konfigurasi environment belum lengkap.");
}

const service = new RoomServiceClient(
  URL.replace(/^wss:/, "https:").replace(/^ws:/, "http:"),
  KEY,
  SECRET
);

// Pastikan ruang ketua selalu tersedia.
async function ensureRoom() {
  const rooms = await service.listRooms([ROOM]);

  if (!rooms.length) {
    await service.createRoom({
      name: ROOM,
      maxParticipants: 30,
      emptyTimeout: 86400,
      metadata: JSON.stringify({
        application: "KPLI.COM",
        type: "permanent"
      })
    });
  }
}

// Sesi khusus admin yang ditandatangani server.
function signSession(value) {
  const signature = crypto
    .createHmac("sha256", SESSION_SECRET)
    .update(value)
    .digest("hex");

  return value + "." + signature;
}

function verifySession(token) {
  if (typeof token !== "string") return false;

  const parts = token.split(".");
  if (parts.length !== 2) return false;

  const expected = crypto
    .createHmac("sha256", SESSION_SECRET)
    .update(parts[0])
    .digest("hex");

  const a = Buffer.from(parts[1]);
  const b = Buffer.from(expected);

  return a.length === b.length &&
    crypto.timingSafeEqual(a, b) &&
    Number(parts[0]) > Date.now();
}

function requireHost(req, res, next) {
  const token = (req.headers.authorization || "").replace(
    /^Bearer\s+/i, ""
  );

  if (!verifySession(token)) {
    return res.status(401).json({
      error: "Akses khusus ketua diperlukan."
    });
  }

  next();
}

// Login ketua.
app.post("/api/host/login", (req, res) => {
  const password = req.body.password;

  if (
    typeof password !== "string" ||
    password.length > 200 ||
    !crypto.timingSafeEqual(
      Buffer.from(password.padEnd(200, "\0").slice(0, 200)),
      Buffer.from(HOST_PASSWORD.padEnd(200, "\0").slice(0, 200))
    )
  ) {
    return res.status(401).json({
      error: "Password ketua salah."
    });
  }

  const expires = Date.now() + 8 * 60 * 60 * 1000;

  res.json({
    success: true,
    session: signSession(String(expires)),
    room: ROOM
  });
});

// Token meeting untuk ketua dan karyawan.
app.post("/api/token", async (req, res) => {
  try {
    const { name, role, session } = req.body;

    if (
      typeof name !== "string" ||
      !name.trim() ||
      name.trim().length > 40
    ) {
      return res.status(400).json({
        error: "Nama tidak valid."
      });
    }

    const isHost =
      role === "host" &&
      verifySession(session);

    if (role === "host" && !isHost) {
      return res.status(401).json({
        error: "Silakan login sebagai ketua."
      });
    }

    await ensureRoom();

    const participants = await service.listParticipants(ROOM);

    if (participants.length >= 30) {
      return res.status(403).json({
        error: "Ruang meeting sudah penuh. Maksimal 30 orang."
      });
    }

    const identity = isHost
      ? "KPLI-HOST"
      : "EMP-" + crypto.randomUUID();

    // Hanya satu akun ketua.
    if (
      isHost &&
      participants.some(p => p.identity === "KPLI-HOST")
    ) {
      return res.status(409).json({
        error: "Ketua sudah berada di ruang meeting."
      });
    }

    const token = new AccessToken(KEY, SECRET, {
      identity,
      name: name.trim(),
      ttl: "2h"
    });

    token.addGrant({
      roomJoin: true,
      room: ROOM,
      canPublish: true,
      canSubscribe: true,
      canPublishData: true,
      canUpdateOwnMetadata: true
    });

    res.json({
      success: true,
      url: URL,
      token: await token.toJwt(),
      room: ROOM,
      role: isHost ? "host" : "employee"
    });

  } catch (error) {
    console.error(error);
    res.status(500).json({
      error: "Gagal menghubungkan meeting."
    });
  }
});

// Daftar peserta hanya untuk ketua.
app.get("/api/participants", requireHost, async (req, res) => {
  try {
    const participants = await service.listParticipants(ROOM);

    res.json(participants.map(p => ({
      identity: p.identity,
      name: p.name,
      isHost: p.identity === "KPLI-HOST"
    })));

  } catch (error) {
    res.status(500).json({ error: "Gagal mengambil peserta." });
  }
});

// Ketua dapat mematikan mikrofon peserta.
app.post("/api/host/mute", requireHost, async (req, res) => {
  try {
    const { identity, trackSid } = req.body;

    if (
      typeof identity !== "string" ||
      identity === "KPLI-HOST" ||
      typeof trackSid !== "string"
    ) {
      return res.status(400).json({ error: "Data tidak valid." });
    }

    await service.mutePublishedTrack(
      ROOM,
      identity,
      trackSid,
      true
    );

    res.json({ success: true });

  } catch (error) {
    res.status(500).json({ error: "Gagal mematikan mikrofon." });
  }
});

// Ketua dapat mengeluarkan peserta.
app.post("/api/host/remove", requireHost, async (req, res) => {
  try {
    const { identity } = req.body;

    if (
      typeof identity !== "string" ||
      identity === "KPLI-HOST"
    ) {
      return res.status(400).json({ error: "Peserta tidak valid." });
    }

    await service.removeParticipant(ROOM, identity);

    res.json({ success: true });

  } catch (error) {
    res.status(500).json({ error: "Gagal mengeluarkan peserta." });
  }
});

app.get("/api/health", (req, res) => {
  res.json({ status: "OK", application: "KPLI.COM" });
});

ensureRoom()
  .then(() => {
    app.listen(PORT, () => {
      console.log("KPLI.COM aktif pada port " + PORT);
    });
  })
  .catch(error => {
    console.error("Gagal menyiapkan ruang ketua:", error);
    process.exit(1);
  });
