import express from "express";
import dotenv from "dotenv";
import QRCode from "qrcode";
import {
  iniciarWhatsApp,
  whatsappEvents,
  obtenerUltimoQR,
  obtenerEstadoConexion,
} from "./services/whatsappService.js";
import { procesarMensajeBaileys } from "./controllers/webhookController.js";

dotenv.config();

const app = express();
app.use(express.json());

app.get("/", (req, res) => {
  res.status(200).send("Bot Recepción Hotel Condor Suites (Baileys QR) activo.");
});

app.get("/health", (req, res) => {
  res.status(200).json({
    status: "ok",
    servicio: "condor-whatsapp-bot",
    whatsappConectado: obtenerEstadoConexion(),
  });
});

app.get("/qr", async (req, res) => {
  if (obtenerEstadoConexion()) {
    return res
      .status(200)
      .send("<h2>✅ WhatsApp de Hotel Condor Suites conectado y listo en recepción.</h2>");
  }

  const qrActual = obtenerUltimoQR();
  if (!qrActual) {
    return res
      .status(404)
      .send("<h2>⏳ Aún no hay código QR disponible. Espera unos segundos y recarga.</h2>");
  }

  try {
    const dataUrl = await QRCode.toDataURL(qrActual, { width: 320, margin: 2 });
    return res.status(200).send(`
      <!DOCTYPE html>
      <html lang="es">
      <head>
        <meta charset="UTF-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        <title>Vincular WhatsApp - Hotel Condor Suites</title>
      </head>
      <body style="background:#111318;color:#f3f4f6;display:flex;flex-direction:column;align-items:center;justify-content:center;min-height:100vh;margin:0;font-family:system-ui,sans-serif;text-align:center;padding:16px;">
        <h2 style="margin-bottom:8px;">Hotel Condor Suites — Vincular WhatsApp</h2>
        <p style="color:#9ca3af;margin-top:0;margin-bottom:20px;">Abre WhatsApp en el teléfono de recepción &gt; Dispositivos vinculados &gt; Vincular dispositivo</p>
        <img src="${dataUrl}" alt="Código QR de WhatsApp" style="background:#fff;padding:10px;border-radius:14px;max-width:90vw;" />
        <p style="color:#9ca3af;font-size:14px;margin-top:18px;">Si el QR vence, recarga esta página (F5).</p>
      </body>
      </html>
    `);
  } catch (error) {
    console.error("Error generando imagen QR:", error);
    return res.status(500).send("<h2>Error generando el código QR.</h2>");
  }
});

whatsappEvents.on("mensaje", procesarMensajeBaileys);
iniciarWhatsApp();

const PORT = process.env.PORT || 3000;
const server = app.listen(PORT, () => {
  console.log(`Servidor corriendo en puerto ${PORT}`);
});

const apagarLimpiamente = (senal) => {
  console.log(`Recibida señal ${senal}. Cerrando servidor...`);
  server.close(() => {
    process.exit(0);
  });
};

process.on("SIGTERM", () => apagarLimpiamente("SIGTERM"));
process.on("SIGINT", () => apagarLimpiamente("SIGINT"));