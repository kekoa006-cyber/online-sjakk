const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const { Chess } = require("chess.js");
const crypto = require("crypto");

const app = express();
const server = http.createServer(app);
const io = new Server(server);
const PORT = process.env.PORT || 3000;
const rooms = new Map();

app.use(express.static("public"));
app.get("/health", (_req, res) => res.json({ ok: true }));

function makeCode() {
  let code;
  do {
    code = crypto.randomBytes(3).toString("hex").toUpperCase();
  } while (rooms.has(code));
  return code;
}

function publicState(room) {
  return {
    code: room.code,
    fen: room.game.fen(),
    history: room.game.history(),
    players: room.players.map(p => p ? { name: p.name } : null),
    myColor: null,
    mode: room.mode,
    clocks: { w: Math.ceil(room.clocks.w / 1000), b: Math.ceil(room.clocks.b / 1000) },
    started: room.started,
    turn: room.game.turn(),
    status: room.status,
    result: room.result
  };
}

function sendRoom(room) {
  for (const p of room.players) {
    if (!p) continue;
    const socket = io.sockets.sockets.get(p.id);
    if (socket) socket.emit("state", { ...publicState(room), myColor: p.color });
  }
}

function stopRoom(room, status, result) {
  room.started = false;
  room.status = status;
  room.result = result;
  if (room.timer) clearInterval(room.timer);
  room.timer = null;
  sendRoom(room);
}

function tick(room) {
  if (!room.started || room.status !== "playing") return;
  const now = Date.now();
  const elapsed = now - room.lastTick;
  room.lastTick = now;
  const turn = room.game.turn();
  room.clocks[turn] = Math.max(0, room.clocks[turn] - elapsed);
  if (room.clocks[turn] <= 0) {
    const winner = turn === "w" ? "Svart" : "Hvit";
    stopRoom(room, "finished", `${winner} vinner på tid`);
  } else {
    sendRoom(room);
  }
}

function startRoom(room) {
  if (room.players[0] && room.players[1] && !room.started) {
    room.started = true;
    room.status = "playing";
    room.lastTick = Date.now();
    room.timer = setInterval(() => tick(room), 1000);
    sendRoom(room);
  }
}

io.on("connection", socket => {
  socket.on("createRoom", ({ name, mode }, callback) => {
    const code = makeCode();
    const minutes = mode === "bullet" ? 1 : 10;
    const room = {
      code,
      game: new Chess(),
      players: [{ id: socket.id, name: cleanName(name), color: "w" }, null],
      mode: mode === "bullet" ? "bullet" : "rapid",
      clocks: { w: minutes * 60 * 1000, b: minutes * 60 * 1000 },
      started: false,
      status: "waiting",
      result: "",
      lastTick: Date.now(),
      timer: null
    };
    rooms.set(code, room);
    socket.join(code);
    if (callback) callback({ ok: true, code });
    sendRoom(room);
  });

  socket.on("joinRoom", ({ code, name }, callback) => {
    code = String(code || "").trim().toUpperCase();
    const room = rooms.get(code);
    if (!room) return callback && callback({ ok: false, error: "Fant ikke rommet. Sjekk romkoden." });
    if (room.players[1]) return callback && callback({ ok: false, error: "Dette rommet er fullt." });
    room.players[1] = { id: socket.id, name: cleanName(name), color: "b" };
    socket.join(code);
    if (callback) callback({ ok: true, code });
    startRoom(room);
  });

  socket.on("move", ({ code, from, to, promotion }, callback) => {
    const room = rooms.get(String(code || "").toUpperCase());
    if (!room || room.status !== "playing") return callback && callback({ ok: false, error: "Partiet er ikke aktivt." });
    const player = room.players.find(p => p && p.id === socket.id);
    if (!player || player.color !== room.game.turn()) return callback && callback({ ok: false, error: "Det er ikke din tur." });
    try {
      const move = room.game.move({ from, to, promotion: promotion || "q" });
      if (room.game.isCheckmate()) {
        const winner = room.game.turn() === "w" ? "Svart" : "Hvit";
        stopRoom(room, "finished", `Sjakkmatt – ${winner} vinner`);
      } else if (room.game.isDraw()) {
        stopRoom(room, "finished", "Remis");
      } else {
        room.lastTick = Date.now();
        sendRoom(room);
      }
      if (callback) callback({ ok: true, san: move.san });
    } catch (_err) {
      if (callback) callback({ ok: false, error: "Ulovlig trekk." });
    }
  });

  socket.on("disconnect", () => {
    for (const room of rooms.values()) {
      const idx = room.players.findIndex(p => p && p.id === socket.id);
      if (idx !== -1 && room.status === "playing") {
        stopRoom(room, "paused", `${room.players[idx].name} mistet forbindelsen. Opprett et nytt rom for å spille igjen.`);
      }
    }
  });
});

function cleanName(name) {
  const value = String(name || "Spiller").trim().slice(0, 18);
  return value || "Spiller";
}

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Online-sjakk kjører på port ${PORT}`);
});
