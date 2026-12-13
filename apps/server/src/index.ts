import http from "http";
import path from "path";
import fs from "fs";
import express from "express";
import { Server } from "colyseus";
import { WebSocketTransport } from "@colyseus/ws-transport";
import { ZONES } from "@twilka/shared";
import { ZoneRoom } from "./rooms/ZoneRoom";

const PORT = Number(process.env.PORT || 2567);

const app = express();
app.use(express.json());

app.get("/health", (_req, res) => {
  res.json({ ok: true, time: Date.now() });
});

// Отдаём собранный клиент (apps/client/dist) с того же домена — один сервис на хостинге
const clientDist = path.resolve(__dirname, "../../client/dist");
if (fs.existsSync(clientDist)) {
  app.use(express.static(clientDist, { maxAge: "1h", index: false }));
  app.get("*", (req, res, next) => {
    if (req.path.startsWith("/matchmake")) return next();
    res.sendFile(path.join(clientDist, "index.html"));
  });
} else {
  app.get("/", (_req, res) => {
    res.send("Twilka RPG server is running. Client build not found — run `npm run build`.");
  });
}

const httpServer = http.createServer(app);
const gameServer = new Server({
  transport: new WebSocketTransport({ server: httpServer }),
});

// Одна комната на зону. Инстансные зоны (данж) клиент создаёт через client.create()
for (const zone of Object.values(ZONES)) {
  gameServer.define(zone.id, ZoneRoom, { zoneId: zone.id });
}

gameServer.listen(PORT).then(() => {
  console.log(`[twilka] listening on :${PORT}`);
});
