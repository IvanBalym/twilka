import http from "http";
import path from "path";
import fs from "fs";
import express from "express";
import { Server } from "colyseus";
import { WebSocketTransport } from "@colyseus/ws-transport";
import { validateContent, ZONES } from "@twilka/shared";
import { ZoneRoom } from "./rooms/ZoneRoom";

const PORT = Number(process.env.PORT || 2567);

// Битый контент (опечатка в JSON) — не запускаемся: Render оставит работать прошлую версию
const contentErrors = validateContent();
if (contentErrors.length) {
  console.error(`[twilka] ошибки в игровом контенте (${contentErrors.length}):\n  ${contentErrors.join("\n  ")}`);
  process.exit(1);
}

// Последний рубеж: логируем, а не падаем всем сервером из-за одной необработанной ошибки
process.on("uncaughtException", (e) => console.error("[twilka] uncaughtException", e));
process.on("unhandledRejection", (e) => console.error("[twilka] unhandledRejection", e));

const app = express();

app.get("/health", (_req, res) => {
  res.json({ ok: true, time: Date.now() });
});

// Отдаём собранный клиент (apps/client/dist) с того же домена — один сервис на хостинге
const clientDist = path.resolve(__dirname, "../../client/dist");
if (fs.existsSync(clientDist)) {
  app.use(
    express.static(clientDist, {
      index: false,
      setHeaders: (res: http.ServerResponse, filePath: string) => {
        // модели и хешированные бандлы кэшируем надолго, index.html — нет
        if (filePath.includes(`${path.sep}assets${path.sep}`)) res.setHeader("Cache-Control", "public, max-age=604800");
        else res.setHeader("Cache-Control", "no-cache");
      },
    }),
  );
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
