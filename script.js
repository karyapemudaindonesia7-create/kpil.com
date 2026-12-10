
import { Room, RoomEvent, Track } from
  "https://cdn.jsdelivr.net/npm/livekit-client/dist/livekit-client.esm.mjs";

const $ = id => document.getElementById(id);

let room = null;
let myName = "";
let currentRoom = "";

const home = $("home");
const meeting = $("meeting");
const videoGrid = $("videoGrid");

function message(text) {
  $("homeMessage").textContent = text;
}

function participantTile(identity, name) {
  let tile = document.getElementById("tile-" + CSS.escape(identity));

  if (!tile) {
    tile = document.createElement("div");
    tile.className = "video-tile";
    tile.id = "tile-" + identity;

    const label = document.createElement("div");
    label.className = "participant-name";
    label.textContent = name || identity;

    tile.appendChild(label);
    videoGrid.appendChild(tile);
  }

  return tile;
}

function attachTrack(track, identity, name) {
  const tile = participantTile(identity, name);
  const element = track.attach();

  if (track.kind === Track.Kind.Video) {
    element.autoplay = true;
    element.playsInline = true;
    element.muted = identity === room.localParticipant.identity;
    tile.querySelectorAll("video").forEach(v => v.remove());
    tile.prepend(element);
  } else {
    element.autoplay = true;
    element.muted = false;
    document.body.appendChild(element);
  }
}

function showParticipant(participant) {
  participantTile(
    participant.identity,
    participant.name || participant.identity
  );

  participant.trackPublications.forEach(publication => {
    if (publication.track) {
      attachTrack(
        publication.track,
        participant.identity,
        participant.name
      );
    }
  });
}

function removeParticipant(identity) {
  const tile = document.getElementById("tile-" + CSS.escape(identity));
  if (tile) tile.remove();
}

async function createMeeting() {
  const name = $("name").value.trim();

  if (!name) {
    message("Masukkan nama Anda terlebih dahulu.");
    return;
  }

  $("createBtn").disabled = true;
  message("Membuat ruangan...");

  try {
    const response = await fetch("/api/rooms", {
      method: "POST"
    });

    const data = await response.json();

    if (!response.ok) throw new Error(data.error);

    $("roomCode").value = data.room;
    await joinMeeting(data.room, name);

  } catch (error) {
    message(error.message || "Gagal membuat meeting.");
  } finally {
    $("createBtn").disabled = false;
  }
}

async function joinMeeting(code, name) {
  if (!code || !name) {
    message("Nama dan kode ruangan harus diisi.");
    return;
  }

  message("Menghubungkan ke meeting...");

  try {
    const response = await fetch("/api/token", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        room: code,
        name: name
      })
    });

    const data = await response.json();

    if (!response.ok) throw new Error(data.error);

    myName = name;
    currentRoom = code;

    room = new Room({
      adaptiveStream: true,
      dynacast: true
    });

    registerRoomEvents();

    await room.connect(data.url, data.token);

    await room.localParticipant.setCameraEnabled(true);
    await room.localParticipant.setMicrophoneEnabled(true);

    home.classList.add("hidden");
    meeting.classList.remove("hidden");

    $("roomLabel").textContent = "Ruangan: " + currentRoom;

    room.remoteParticipants.forEach(showParticipant);

    showParticipant(room.localParticipant);

    room.localParticipant.videoTrackPublications.forEach(publication => {
      if (publication.track) {
        attachTrack(
          publication.track,
          room.localParticipant.identity,
          myName
        );
      }
    });

    const invite = new URL(window.location.href);
    invite.searchParams.set("room", currentRoom);
    history.replaceState({}, "", invite);

  } catch (error) {
    if (room) {
      await room.disconnect();
      room = null;
    }

    message(error.message || "Tidak dapat bergabung ke meeting.");
  }
}

function registerRoomEvents() {
  room.on(RoomEvent.TrackSubscribed, (track, publication, participant) => {
    attachTrack(
      track,
      participant.identity,
      participant.name
    );
  });

  room.on(RoomEvent.TrackUnsubscribed, (track) => {
    track.detach().forEach(element => element.remove());
  });

  room.on(RoomEvent.ParticipantConnected, participant => {
    showParticipant(participant);
  });

  room.on(RoomEvent.ParticipantDisconnected, participant => {
    removeParticipant(participant.identity);
  });

  room.on(RoomEvent.LocalTrackPublished, (publication) => {
    if (publication.track) {
      attachTrack(
        publication.track,
        room.localParticipant.identity,
        myName
      );
    }
  });

  room.on(RoomEvent.DataReceived, (payload, participant) => {
    try {
      const data = JSON.parse(new TextDecoder().decode(payload));

      if (data.type === "chat") {
        addChat(data.name, data.text);
      }
    } catch (error) {
      console.error("Pesan tidak dapat dibaca", error);
    }
  });

  room.on(RoomEvent.Disconnected, () => {
    if (!meeting.classList.contains("hidden")) {
      alert("Koneksi meeting terputus.");
      leaveMeeting(false);
    }
  });
}

async function leaveMeeting(disconnect = true) {
  if (disconnect && room) {
    await room.disconnect();
  }

  room = null;
  videoGrid.innerHTML = "";
  meeting.classList.add("hidden");
  home.classList.remove("hidden");
  $("chatPanel").classList.add("hidden");

  history.replaceState({}, "", window.location.pathname);
  message("Anda telah keluar dari meeting.");
}

$("createBtn").addEventListener("click", createMeeting);

$("joinBtn").addEventListener("click", () => {
  joinMeeting(
    $("roomCode").value.trim(),
    $("name").value.trim()
  );
});

$("leaveBtn").addEventListener("click", () => leaveMeeting());

$("micBtn").addEventListener("click", async () => {
  if (!room) return;

  const enabled = !room.localParticipant.isMicrophoneEnabled;
  await room.localParticipant.setMicrophoneEnabled(enabled);

  $("micBtn").classList.toggle("off", !enabled);
  $("micBtn").querySelector("span").textContent =
    enabled ? "Mic" : "Mic Mati";
});

$("cameraBtn").addEventListener("click", async () => {
  if (!room) return;

  const enabled = !room.localParticipant.isCameraEnabled;
  await room.localParticipant.setCameraEnabled(enabled);

  $("cameraBtn").classList.toggle("off", !enabled);
  $("cameraBtn").querySelector("span").textContent =
    enabled ? "Kamera" : "Kamera Mati";
});

$("copyBtn").addEventListener("click", async () => {
  const url = new URL(window.location.href);
  url.searchParams.set("room", currentRoom);

  try {
    await navigator.clipboard.writeText(url.toString());
    $("copyBtn").textContent = "Link Tersalin!";
  } catch {
    prompt("Salin link meeting ini:", url.toString());
  }
});

$("chatBtn").addEventListener("click", () => {
  $("chatPanel").classList.toggle("hidden");
});

$("closeChat").addEventListener("click", () => {
  $("chatPanel").classList.add("hidden");
});

function addChat(name, text) {
  const item = document.createElement("div");
  item.className = "chat-item";

  const sender = document.createElement("strong");
  sender.textContent = name;

  const content = document.createElement("div");
  content.textContent = text;

  item.append(sender, content);
  $("chatMessages").appendChild(item);
  $("chatMessages").scrollTop = $("chatMessages").scrollHeight;
}

$("chatForm").addEventListener("submit", async event => {
  event.preventDefault();

  if (!room) return;

  const text = $("chatInput").value.trim();
  if (!text) return;

  const payload = new TextEncoder().encode(JSON.stringify({
    type: "chat",
    name: myName,
    text: text
  }));

  try {
    await room.localParticipant.publishData(payload, {
      reliable: true
    });

    addChat("Anda", text);
    $("chatInput").value = "";
  } catch {
    alert("Pesan gagal dikirim.");
  }
});

// Isi kode ruangan otomatis dari link undangan.
const params = new URLSearchParams(location.search);
const invitedRoom = params.get("room");

if (invitedRoom) {
  $("roomCode").value = invitedRoom;
      }
                              
