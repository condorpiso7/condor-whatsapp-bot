import fs from "fs";
import path from "path";
import {
  makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion,
} from "@whiskeysockets/baileys";
import pino from "pino";
import { EventEmitter } from "events";

export const whatsappEvents = new EventEmitter();

let sock = null;
let estaConectado = false;
let reconectando = false;
let inicioEnCurso = false;
let ultimoQR = null;

const AUTH_DIR = process.env.BAILEYS_AUTH_DIR || "auth_info_baileys";
const mensajesEnviadosPorBot = new Set();

const esperar = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const registrarIdBot = (resultadoEnvio) => {
  const id = resultadoEnvio?.key?.id;
  if (!id) return;
  mensajesEnviadosPorBot.add(id);
  setTimeout(() => mensajesEnviadosPorBot.delete(id), 60000);
};

export const esMensajeDelBot = (id) => Boolean(id && mensajesEnviadosPorBot.has(id));
export const obtenerUltimoQR = () => ultimoQR;
export const obtenerEstadoConexion = () => estaConectado;

export const iniciarWhatsApp = async () => {
  if (inicioEnCurso) return;
  inicioEnCurso = true;

  try {
    const rutaAbsolutaAuth = path.resolve(AUTH_DIR);
    fs.mkdirSync(rutaAbsolutaAuth, { recursive: true });

    const { state, saveCreds } = await useMultiFileAuthState(rutaAbsolutaAuth);
    const { version } = await fetchLatestBaileysVersion();

    const socketActual = makeWASocket({
      version,
      auth: state,
      logger: pino({ level: "silent" }),
      printQRInTerminal: false,
      connectTimeoutMs: 60000,
      defaultQueryTimeoutMs: 60000,
      keepAliveIntervalMs: 25000,
    });

    sock = socketActual;
    reconectando = false;

    socketActual.ev.on("creds.update", saveCreds);

    socketActual.ev.on("connection.update", async (update) => {
      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        ultimoQR = qr;
        console.log("📱 Nuevo código QR generado. Ábrelo en /qr desde tu dominio público.");
      }

      if (connection === "open") {
        estaConectado = true;
        reconectando = false;
        ultimoQR = null;
        console.log(`✅ ¡WhatsApp conectado y listo en recepción! (Sesión en: ${rutaAbsolutaAuth})`);
      }

      if (connection === "close") {
        estaConectado = false;
        const statusCode =
          lastDisconnect?.error?.output?.statusCode ??
          lastDisconnect?.error?.statusCode ??
          null;

        const esLoggedOut = statusCode === DisconnectReason.loggedOut;

        console.log(
          `Conexión cerrada (código ${statusCode}). Reconectando: ${!esLoggedOut}`
        );

        if (esLoggedOut) {
          ultimoQR = null;
          console.error(
            "⚠️ Sesión cerrada desde WhatsApp (loggedOut). Elimina los archivos de la carpeta de sesión y vuelve a escanear el QR."
          );
          return;
        }

        if (!reconectando) {
          reconectando = true;
          await esperar(3000);
          inicioEnCurso = false;
          reconectando = false;
          iniciarWhatsApp();
        }
      }
    });

    socketActual.ev.on("messages.upsert", async ({ messages, type }) => {
      if (type !== "notify") return;
      for (const msg of messages) {
        whatsappEvents.emit("mensaje", msg);
      }
    });
  } catch (error) {
    console.error("Error iniciando WhatsApp con Baileys:", error);
    if (!reconectando) {
      reconectando = true;
      await esperar(4000);
      inicioEnCurso = false;
      reconectando = false;
      iniciarWhatsApp();
      return;
    }
  } finally {
    if (!reconectando) {
      inicioEnCurso = false;
    }
  }
};

const asegurarSocketListo = async (maxEsperaMs = 8000) => {
  const inicio = Date.now();
  while ((!sock || !estaConectado) && Date.now() - inicio < maxEsperaMs) {
    await esperar(400);
  }
  return Boolean(sock && estaConectado);
};

export const enviarTextoWhatsApp = async (jid, texto) => {
  if (!jid || !texto) return;
  const listo = await asegurarSocketListo();
  if (!listo || !sock) {
    console.warn("⚠️ No se pudo enviar texto: socket de WhatsApp no conectado.");
    return;
  }

  for (let intento = 1; intento <= 2; intento++) {
    try {
      const enviado = await sock.sendMessage(jid, { text: texto });
      registrarIdBot(enviado);
      return;
    } catch (error) {
      console.error(`Error enviando texto WhatsApp (intento ${intento}):`, error);
      if (intento < 2) {
        await esperar(1200);
      }
    }
  }
};

export const enviarImagenWhatsApp = async (jid, imageUrl, caption = "") => {
  if (!jid || !imageUrl) return;
  const listo = await asegurarSocketListo();
  if (!listo || !sock) {
    console.warn("⚠️ No se pudo enviar imagen: socket de WhatsApp no conectado.");
    return;
  }

  for (let intento = 1; intento <= 2; intento++) {
    try {
      const enviado = await sock.sendMessage(jid, {
        image: { url: imageUrl },
        caption,
      });
      registrarIdBot(enviado);
      return;
    } catch (error) {
      console.error(`Error enviando imagen WhatsApp (intento ${intento}):`, error);
      if (intento < 2) {
        await esperar(1200);
      }
    }
  }
};