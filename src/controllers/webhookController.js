import { generarRespuestaRecepcion } from "../config/gemini.js";
import { obtenerTasaBCV } from "../services/bcvService.js";
import { resolverRespuestaRapida } from "../services/respuestaRapidaService.js";
import {
  obtenerCatalogoHotel,
  asegurarConversacion,
  guardarMensaje,
  obtenerHistorialGemini,
  activarModoHumano,
} from "../services/hotelService.js";
import { enviarTextoWhatsApp, enviarImagenWhatsApp } from "../services/whatsappService.js";

const extraerContenidoMensaje = (msg) => {
  const contenido =
    msg.message?.ephemeralMessage?.message ||
    msg.message?.viewOnceMessage?.message ||
    msg.message;

  if (!contenido) {
    return { textoUsuario: "", tipoMedia: "texto" };
  }

  if (typeof contenido.conversation === "string" && contenido.conversation.trim()) {
    return { textoUsuario: contenido.conversation.trim(), tipoMedia: "texto" };
  }

  if (
    typeof contenido.extendedTextMessage?.text === "string" &&
    contenido.extendedTextMessage.text.trim()
  ) {
    return { textoUsuario: contenido.extendedTextMessage.text.trim(), tipoMedia: "texto" };
  }

  const claveMedia = Object.keys(contenido)[0] || "multimedia";
  return {
    tipoMedia: claveMedia,
    textoUsuario: `El huésped envió un archivo (${claveMedia}). Indícale amablemente que por ahora procesas mensajes de texto y que si desea enviar notas de voz, fotos o comprobantes un agente de recepción puede asistirle.`,
  };
};

const limpiarHistorialActual = (historial, textoUsuario) => {
  if (!Array.isArray(historial) || historial.length === 0) return [];
  const ultimo = historial[historial.length - 1];
  if (
    ultimo?.role === "user" &&
    typeof ultimo?.parts?.[0]?.text === "string" &&
    ultimo.parts[0].text.trim() === textoUsuario
  ) {
    return historial.slice(0, -1);
  }
  return historial;
};

export const procesarMensajeBaileys = async (msg) => {
  try {
    if (!msg?.message || msg.key?.fromMe) return;

    const jid = msg.key.remoteJid;
    if (!jid || jid === "status@broadcast" || jid.endsWith("@g.us")) return;

    const telefonoLimpio = jid.split("@")[0].split(":")[0].trim();
    if (!telefonoLimpio) return;

    const nombreCliente = msg.pushName || "Huésped";
    const { textoUsuario, tipoMedia } = extraerContenidoMensaje(msg);

    if (!textoUsuario) return;

    const conversacion = await asegurarConversacion(telefonoLimpio, nombreCliente);
    await guardarMensaje(telefonoLimpio, "user", textoUsuario, tipoMedia);

    if (conversacion?.modo_humano) {
      return;
    }

    const [{ habitaciones = [], promociones = [] }, historialRaw, tasaBCV] = await Promise.all([
      obtenerCatalogoHotel(),
      obtenerHistorialGemini(telefonoLimpio, 13),
      obtenerTasaBCV(),
    ]);

    const historial = limpiarHistorialActual(historialRaw, textoUsuario);
    const esPrimerContacto = !Array.isArray(historialRaw) || historialRaw.length <= 1;

    const solicitaHumanoDirecto =
      /(hablar con.*(humano|persona|agente|recepcion|asesor)|comunicarme con.*recepcion|reclamo|queja|descuento)/i.test(
        textoUsuario
      );

    let respuestaIA = "";

    const rapida = !solicitaHumanoDirecto
      ? resolverRespuestaRapida({
          mensajeUsuario: textoUsuario,
          habitaciones,
          promociones,
          tasaBCV,
          esPrimerContacto,
        })
      : null;

    if (rapida) {
      respuestaIA = `${rapida.texto}\n${rapida.tagsImagen.join(" ")}`.trim();
    } else {
      respuestaIA = await generarRespuestaRecepcion({
        mensajeUsuario: textoUsuario,
        historial,
        habitacionesDisponibles: habitaciones,
        tasaBCV,
      });

      if (/alto volumen de consultas|alta demanda/i.test(respuestaIA)) {
        const fallbackRapido =
          resolverRespuestaRapida({
            mensajeUsuario: textoUsuario,
            habitaciones,
            promociones,
            tasaBCV,
            esPrimerContacto,
          }) ||
          resolverRespuestaRapida({
            mensajeUsuario: "tarifas habitaciones servicios",
            habitaciones,
            promociones,
            tasaBCV,
            esPrimerContacto: false,
          });

        if (fallbackRapido) {
          respuestaIA = `${fallbackRapido.texto}\n${fallbackRapido.tagsImagen.join(" ")}`.trim();
        }
      }
    }

    const tagsImagen = [...respuestaIA.matchAll(/\[ENVIAR_IMG:([a-zA-Z0-9_]+)\]/g)].map(
      (m) => m[1]
    );
    const transferirHumano = respuestaIA.includes("[TRANSFERIR_HUMANO]");

    const textoLimpio = respuestaIA
      .replace(/\[ENVIAR_IMG:[a-zA-Z0-9_]+\]/g, "")
      .replace(/\[TRANSFERIR_HUMANO\]/g, "")
      .trim();

    if (textoLimpio) {
      await enviarTextoWhatsApp(jid, textoLimpio);
      await guardarMensaje(telefonoLimpio, "model", textoLimpio, "texto");
    }

    const clavesUnicas = [...new Set(tagsImagen)];
    for (const clave of clavesUnicas) {
      if (clave === "plan_fds") {
        const promo = promociones.find((p) => p.clave === "plan_fds");
        if (promo?.imagen_url) {
          await enviarImagenWhatsApp(jid, promo.imagen_url, promo.titulo);
        }
      } else {
        const hab = habitaciones.find((h) => h.clave === clave);
        if (hab?.imagen_url) {
          await enviarImagenWhatsApp(jid, hab.imagen_url, hab.nombre);
        }
      }
    }

    if (transferirHumano) {
      await activarModoHumano(telefonoLimpio);
      console.log(
        `[ALERTA RECEPCIÓN] Chat transferido a humano: ${telefonoLimpio} (${nombreCliente})`
      );
    }
  } catch (error) {
    console.error("Error procesando mensaje Baileys:", error);
  }
};