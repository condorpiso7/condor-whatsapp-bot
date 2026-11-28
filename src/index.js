import express from "express";
import dotenv from "dotenv";
import { iniciarWhatsApp, whatsappEvents } from "./services/whatsappService.js";
import { procesarMensajeBaileys } from "./controllers/webhookController.js";

dotenv.config();

const app = express();
app.use(express.json());

app.get("/", (req, res) => {
  res.status(200).send("Bot Recepción Hotel Condor Suites (Baileys QR) activo.");
});

app.get("/health", (req, res) => {
  res.status(200).json({ status: "ok", servicio: "condor-whatsapp-bot" });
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