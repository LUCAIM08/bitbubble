import express from "express";
import WebSocket, { WebSocketServer } from "ws";

const app = express();
const PORT = 3000;

app.use(express.static("public"));

app.listen(PORT, () => {
  console.log(`Server HTTP attivo su http://localhost:${PORT}`);
});

/* ================================
   WebSocket Binance (trade real-time)
================================ */

let binanceWS;
let currentSymbol = "btcusdt";

// WebSocket server locale
const wss = new WebSocketServer({ port: 3001 });
const clients = new Set();

function connectBinance(symbol) {
  if (binanceWS) binanceWS.close();

  binanceWS = new WebSocket(
    `wss://stream.binance.com:9443/ws/${symbol}@trade`
  );

  binanceWS.on("message", msg => {
    const trade = msg.toString();
    clients.forEach(client => {
      if (client.readyState === WebSocket.OPEN) {
        client.send(trade);
      }
    });
  });
}

connectBinance(currentSymbol);

/* ================================
   Client WebSocket
================================ */

wss.on("connection", client => {
  clients.add(client);

  client.on("message", msg => {
    currentSymbol = msg.toString();
    connectBinance(currentSymbol);
  });

  client.on("close", () => {
    clients.delete(client);
  });
});