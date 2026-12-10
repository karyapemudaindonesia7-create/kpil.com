
import { Room, RoomEvent, Track } from
"https://cdn.jsdelivr.net/npm/livekit-client/dist/livekit-client.esm.mjs";

const $ = id => document.getElementById(id);

let room = null;
let myName = "";
let myRole = "employee";
let session = "";
let busy = false;

$("role").addEventListener("change", () => {
  $("passwordArea").classList.toggle(
    "hidden",
    $("role").value !== "host"
  );
});

function showError(text) {
  $("message").textContent = text;
}

async function api(path, data = {}, method = "POST") {
  const response = await fetch(path, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(session ? { Authorization: "Bearer " + session } : {})
    },
    ...(method === "GET" ? {} : {
      body: JSON.stringify(data)
    })
  });

  const result = await response.json();

  if (!response.ok) {
    throw new Error(result.error || "Permintaan gagal.");
  }

  return result;
}

async function enterMeeting() {
  if (busy) return;

  const name = $("name").value.trim();
  const role = $("role").value;

  if (!name) return showError("Masukkan nama Anda.");

  busy = true;
  $("joinBtn").disabled = true;
  showError("Sedang menghubungkan...");

  try {
    if (role === "host") {
      const login = await api("/api/host/login", {
        password: $("password").value
      });

      session = login.session;
    }

    const result = await api("/api/token", {
      name,
      role,
      session
    });

    myName = name;
    myRole = result.role;

    room = new Room({
      adaptiveStream: true,
      dynacast: true
    });

    registerEvents();

    await room.connect(result.url, result.token);

    $("home").classList.add("hidden");
    $("meeting").classList.remove("hidden");
    $("adminPanel").classList.toggle(
      "hidden",
      myRole !== "host"
    );

    $("roleLabel").textContent =
      myRole === "host" ? "Ketua / Host" : "Karyawan";

    await room.localParticipant.setCameraEnabled(true);
    await room.localParticipant.setMicrophoneEnabled(true);

    showParticipant(room.localParticipant);

    room.remoteParticipants.forEach(showParticipant);

    if (myRole === "host") {
      await refreshParticipants();
    }

  } catch (error) {
    if (room) {
      await room.disconnect();
      room = null;
    }

    showError(error.message);
  } finally {
    busy = false;
    $("joinBtn").disabled = false;
  }
}

function createTile(identity, name) {
  let tile = document.getElementById(
    "tile-" + CSS.escape(identity)
  );

  if (!tile) {
    tile = document.createElement("div");
    tile.className = "video-tile";
    tile.id = "tile-" + identity;

    const label = document.createElement("span");
    label.className = "participant-name";
    label.textContent = name || identity;

    tile.appendChild(label);
    $("videoGrid").appendChild(tile);
  }

  return tile;
}

function showParticipant(participant) {
  const tile = createTile(
    participant.identity,
    participant.name
  );

  participant.trackPublications.forEach(publication => {
    if (publication.track) {
      attachTrack(
        publication.track,
        participant.identity,
        participant.name,
        tile
      );
    }
  });

  updateCount();
}

function attachTrack(track, identity, name, tile) {
  tile = tile || createTile(identity, name);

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

function registerEvents() {
  room.on(RoomEvent.TrackSubscribed, (track, publication, participant) => {
    attachTrack(
      track,
      participant.identity,
      participant.name
    );
  });

  room.on(RoomEvent.TrackUnsubscribed, track => {
    track.detach().forEach(element => element.remove());
  });

  room.on(RoomEvent.ParticipantConnected, participant => {
    showParticipant(participant);
    if (myRole === "host") refreshParticipants();
  });

  room.on(RoomEvent.ParticipantDisconnected, participant => {
    document.getElementById(
      "tile-" + CSS.escape(participant.identity)
    )?.remove();

    updateCount();
    if (myRole === "host") refreshParticipants();
  });

  room.on(RoomEvent.LocalTrackPublished, publication => {
    if (publication.track) {
      attachTrack(
        publication.track,
        room.localParticipant.identity,
        myName
      );
    }
  });

  room.on(RoomEvent.DataReceived, payload => {
    try {
      const data = JSON.parse(
        new TextDecoder().decode(payload)
      );

      if (data.type === "chat") {
        addChat(data.name, data.text);
      }
    } catch (error) {
      console.error(error);
    }
  });

  room.on(RoomEvent.Disconnected, () => {
    if (room) {
      room = null;
      resetMeeting();
    }
  });
}

function updateCount() {
  if (!room) return;

  $("count").textContent =
    (room.remoteParticipants.size + 1) + " Peserta";
}

async function refreshParticipants() {
  if (myRole !== "host") return;

  try {
    const list = await api(
      "/api/participants",
      {},
      "GET"
    );

    $("participants").innerHTML = "";

    list.forEach(person => {
      const row = document.createElement("div");
      row.className = "participant-row";

      const name = document.createElement("span");
      name.textContent =
        person.name + (person.isHost ? " (Ketua)" : "");

      row.appendChild(name);

      if (!person.isHost) {
        const remove = document.createElement("button");
        remove.textContent = "Keluarkan";
        remove.className = "remove-btn";

        remove.addEventListener("click", async () => {
          if (!confirm("Keluarkan peserta ini?")) return;

          try {
            await api("/api/host/remove", {
              identity: person.identity
            });

            await refreshParticipants();
          } catch (error) {
            alert(error.message);
          }
        });

        row.appendChild(remove);
      }

      $("participants").appendChild(row);
    });
  } catch (error) {
    console.error(error);
  }
}

$("refreshBtn").addEventListener(
  "click",
  refreshParticipants
);

$("joinBtn").addEventListener("click", enterMeeting);

$("micBtn").addEventListener("click", async () => {
  if (!room) return;

  const enabled = !room.localParticipant.isMicrophoneEnabled;
  await room.localParticipant.setMicrophoneEnabled(enabled);

  $("micBtn").textContent =
    enabled ? "🎙️ Mikrofon" : "🔇 Mic Mati";
});

$("cameraBtn").addEventListener("click", async () => {
  if (!room) return;

  const enabled = !room.localParticipant.isCameraEnabled;
  await room.localParticipant.setCameraEnabled(enabled);

  $("cameraBtn").textContent =
    enabled ? "📷 Kamera" : "🚫 Kamera Mati";
});

$("copyBtn").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(
      window.location.origin
    );

    $("copyBtn").textContent = "Link Tersalin!";
  } catch {
    prompt("Salin link KPLI.COM:", window.location.origin);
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

  const content = document.createElement("p");
  content.textContent = text;

  item.append(sender, content);
  $("chatMessages").appendChild(item);
  $("chatMessages").scrollTop =
    $("chatMessages").scrollHeight;
}

$("chatForm").addEventListener("submit", async event => {
  event.preventDefault();

  if (!room) return;

  const text = $("chatInput").value.trim();
  if (!text) return;

  try {
    await room.localParticipant.publishData(
      new TextEncoder().encode(JSON.stringify({
        type: "chat",
        name: myName,
        text
      })),
      { reliable: true }
    );

    addChat("Anda", text);
    $("chatInput").value = "";
  } catch {
    alert("Pesan gagal dikirim.");
  }
});

function resetMeeting() {
  $("meeting").classList.add("hidden");
  $("home").classList.remove("hidden");
  $("videoGrid").innerHTML = "";
  $("chatMessages").innerHTML = "";
  $("chatPanel").classList.add("hidden");
  $("adminPanel").classList.add("hidden");
  $("password").value = "";
  session = "";
  showError("Koneksi meeting telah berakhir.");
}

$("leaveBtn").addEventListener("click", async () => {
  if (room) await room.disconnect();

  room = null;
  resetMeeting();
});
    
