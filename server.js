import express from "express";
import http from "http";
import { Server } from "socket.io";
import multer from "multer";
import path from "path";
import fs from "fs";
import crypto from "crypto";

const app = express();
app.set("trust proxy", 1);

const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });

const uploadDir = path.join(process.cwd(), "uploads");
fs.mkdirSync(uploadDir, { recursive: true });

const upload = multer({
  storage: multer.diskStorage({
    destination: (_, __, cb) => cb(null, uploadDir),
    filename: (_, file, cb) => {
      const id = crypto.randomBytes(12).toString("hex");
      const ext = path.extname(file.originalname) || ".jpg";
      cb(null, `${id}${ext}`);
    },
  }),
  limits: { fileSize: 8 * 1024 * 1024 },
});

app.use("/uploads", express.static(uploadDir));
app.use(express.static(path.join(process.cwd(), "public")));

app.post("/upload", upload.single("image"), (req, res) => {
  res.json({ url: `/uploads/${req.file.filename}` });
});

const roomMembers = new Map();

io.on("connection", (socket) => {
  socket.on("join", ({ roomCode, name }) => {
    if (!roomCode || typeof roomCode !== "string" || roomCode.length < 12) {
      socket.emit("join_denied", { reason: "Code zu kurz (min. 12 Zeichen)" });
      return;
    }

    const members = roomMembers.get(roomCode) || new Set();
    if (members.size >= 2) {
      socket.emit("join_denied", { reason: "Schon 2 Personen drin" });
      return;
    }

    socket.data.roomCode = roomCode;
    socket.data.name = (name || "Unbekannt").slice(0, 32);

    members.add(socket.id);
    roomMembers.set(roomCode, members);
    socket.join(roomCode);

    socket.emit("join_ok", { roomCode });
    io.to(roomCode).emit("status", {
      msg: `${socket.data.name} online (${members.size}/2)`,
    });
  });

  socket.on("msg", ({ text }) => {
    const roomCode = socket.data.roomCode;
    if (!roomCode) return;

    io.to(roomCode).emit("msg", {
      from: socket.data.name,
      text: String(text || "").slice(0, 2000),
      ts: Date.now(),
    });
  });

  socket.on("img", ({ url, caption }) => {
    const roomCode = socket.data.roomCode;
    if (!roomCode) return;

    io.to(roomCode).emit("img", {
      from: socket.data.name,
      url,
      caption: String(caption || "").slice(0, 200),
      ts: Date.now(),
    });
  });

  socket.on("disconnect", () => {
    const roomCode = socket.data.roomCode;
    if (!roomCode) return;

    const members = roomMembers.get(roomCode);
    if (!members) return;

    members.delete(socket.id);
    if (members.size === 0) roomMembers.delete(roomCode);
    else roomMembers.set(roomCode, members);

    io.to(roomCode).emit("status", {
      msg: `${socket.data.name} offline (${members.size}/2)`,
    });
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log("Server läuft auf Port", PORT));
