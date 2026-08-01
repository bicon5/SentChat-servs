/**
 * SentChat call signaling server.
 *
 * Responsibility: relay WebRTC handshake messages (offer/answer/ICE
 * candidates) and call lifecycle events (invite/accept/reject/end) between
 * exactly two connected clients identified by their SentChat user uid.
 *
 * This server never sees call audio (WebRTC media flows directly between
 * the two phones once connected) and never touches chat messages, user
 * profiles, or authentication — all of that stays in Firebase. This server
 * only exists to help two phones find each other and exchange a handshake.
 *
 * Deploy target: Render (or any Node.js host). Render's free tier spins the
 * service down after ~15 minutes of inactivity and takes ~30-50s to wake on
 * the next request — acceptable for a service that's only needed while a
 * user is actively placing/receiving a call.
 */

const express = require("express");
const http = require("http");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);

const io = new Server(server, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"],
  },
});

// Maps a SentChat user uid -> their current Socket.IO socket id.
// A user can only have one active socket at a time; a new connection
// simply replaces any previous mapping for that uid.
const uidToSocketId = new Map();
// Reverse lookup for cleanup on disconnect.
const socketIdToUid = new Map();

app.get("/", (req, res) => {
  res.status(200).send("SentChat signaling server is running.");
});

// Simple health check endpoint, useful for uptime monitors and for
// deliberately "waking" a sleeping free-tier Render instance ahead of a call.
app.get("/health", (req, res) => {
  res.status(200).json({ status: "ok", connectedUsers: uidToSocketId.size });
});

io.on("connection", (socket) => {
  socket.on("register", (data) => {
    const uid = data && data.uid;
    if (!uid || typeof uid !== "string") return;

    uidToSocketId.set(uid, socket.id);
    socketIdToUid.set(socket.id, uid);
  });

  const relay = (event) => (data) => {
    const toUid = data && data.toUid;
    if (!toUid || typeof toUid !== "string") return;

    const targetSocketId = uidToSocketId.get(toUid);
    if (!targetSocketId) return; // target not currently connected; drop silently

    io.to(targetSocketId).emit(event, data);
  };

  socket.on("call:invite", relay("call:invite"));
  socket.on("call:accept", relay("call:accept"));
  socket.on("call:reject", relay("call:reject"));
  socket.on("call:end", relay("call:end"));
  socket.on("call:offer", relay("call:offer"));
  socket.on("call:answer", relay("call:answer"));
  socket.on("call:ice", relay("call:ice"));

  socket.on("disconnect", () => {
    const uid = socketIdToUid.get(socket.id);
    if (uid) {
      uidToSocketId.delete(uid);
      socketIdToUid.delete(socket.id);
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`SentChat signaling server listening on port ${PORT}`);
});
