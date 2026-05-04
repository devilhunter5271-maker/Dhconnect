import express from "express";
import { createServer } from "http";
import { WebSocketServer, WebSocket } from "ws";
import { createServer as createViteServer } from "vite";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const server = createServer(app);
  const wss = new WebSocketServer({ server });

  const PORT = 3000;

  // Active users mapping: userId -> { ws, name, publicKey }
  const users = new Map<string, { ws: WebSocket; name: string; publicKey?: string }>();

  wss.on("connection", (ws) => {
    let currentUserId: string | null = null;

    ws.on("message", (data) => {
      try {
        const message = JSON.parse(data.toString());
        const { type, payload } = message;

        switch (type) {
          case "join": {
            const { userId, name, publicKey } = payload;
            currentUserId = userId;
            users.set(userId, { ws, name, publicKey });
            broadcastUserList();
            break;
          }

          case "signal": {
            const { targetId, signal, senderId, senderName, senderPublicKey } = payload;
            const target = users.get(targetId);
            if (target) {
              target.ws.send(JSON.stringify({
                type: "signal",
                payload: { senderId, senderName, senderPublicKey, signal }
              }));
            }
            break;
          }

          case "heartbeat": {
            // Keep connection alive
            break;
          }
        }
      } catch (err) {
        console.error("WS error:", err);
      }
    });

    ws.on("close", () => {
      if (currentUserId) {
        users.delete(currentUserId);
        broadcastUserList();
      }
    });
  });

  function broadcastUserList() {
    const userList = Array.from(users.entries()).map(([id, info]) => ({
      id,
      name: info.name,
      publicKey: info.publicKey
    }));

    const message = JSON.stringify({
      type: "user_list",
      payload: userList
    });

    for (const { ws } of users.values()) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(message);
      }
    }
  }

  // Vite integration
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

  server.listen(PORT, "0.0.0.0", () => {
    console.log(`DHconnect server running on http://localhost:${PORT}`);
  });
}

startServer();
