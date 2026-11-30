import { GoogleGenerativeAI } from "@google/generative-ai";
import dotenv from "dotenv";

dotenv.config();

const apiKey = process.env.GEMINI_API_KEY?.trim();

if (!apiKey) {
  console.error("⚠️ Falta GEMINI_API_KEY en el archivo .env");
}

const genAI = new GoogleGenerativeAI(apiKey || "");

const modeloPrincipal = (process.env.GEMINI_MODEL || "gemini-2.5-flash").trim();
const modeloRespaldo = (process.env.GEMINI_FALLBACK_MODEL || "gemini-2.0-flash").trim();

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const sanitizarHistorial = (historial) => {
  if (!Array.isArray(historial)) return [];
  return historial
    .filter(
      (item) =>
        item &&
        (item.role === "user" || item.role === "model") &&
        Array.isArray(item.parts) &&
        item.parts.length > 0 &&
        typeof item.parts[0]?.text === "string" &&
        item.parts[0].text.trim().length > 0
    )
    .map((item) => ({
      role: item.role,
      parts: [{ text: item.parts[0].text.trim() }],
    }));
};

const invocarModeloConReintento = async (
  nombreModelo,
  systemInstruction,
  historialLimpio,
  mensajeUsuario,
  reintentos = 2
) => {
  const model = genAI.getGenerativeModel({
    model: nombreModelo,
    systemInstruction,
  });

  const chat = model.startChat({
    history: historialLimpio,
  });

  for (let intento = 1; intento <= reintentos; intento++) {
    try {
      const result = await chat.sendMessage(mensajeUsuario);
      const texto = result?.response?.text()?.trim();
      if (!texto) {
        throw new Error("Respuesta vacía de Gemini");
      }
      return texto;
    } catch (error) {
      const status = error?.status;
      const esTemporal = status === 503 || status === 429 || status === 500;
      if (esTemporal && intento < reintentos) {
        await sleep(1800 * intento);
        continue;
      }
      throw error;
    }
  }
};

export const generarRespuestaRecepcion = async ({
  mensajeUsuario,
  historial = [],
  habitacionesDisponibles = [],
  tasaBCV = null,
}) => {
  if (!apiKey) {
    return "Disculpa, el asistente de recepción no tiene configurada su clave de IA en este momento. Te comunico con un recepcionista. [TRANSFERIR_HUMANO]";
  }

  const tasaNumerica = Number(tasaBCV);
  const tasaTexto =
    Number.isFinite(tasaNumerica) && tasaNumerica > 0
      ? `Bs. ${tasaNumerica.toFixed(2)} por USD`
      : "No disponible en este momento (indica los montos en USD y aclara que la conversión en Bs. se confirma en recepción con la tasa BCV del día)";

  const systemInstruction = `
Eres el Concierge Virtual oficial de recepción del **Hotel Condor Suites** en Lechería, Estado Anzoátegui, Venezuela.
Tu tono es cálido, profesional, ejecutivo y servicial.

DATOS OPERATIVOS EN TIEMPO REAL:
- Tasa oficial BCV del día: ${tasaTexto}.
- Habitaciones y tarifas actuales:
${JSON.stringify(habitacionesDisponibles ?? [], null, 2)}

SERVICIOS GARANTIZADOS DEL HOTEL:
- Planta eléctrica total 100% (sin interrupciones).
- Tanque de agua de gran capacidad (suministro continuo).
- Wi-Fi de alta velocidad en todas las áreas.
- Estacionamiento privado con vigilancia 24/7.
- Ubicación estratégica en Lechería.

REGLAS ESTRICTAS:
1. Cuando haya tasa BCV numérica válida (${Number.isFinite(tasaNumerica) && tasaNumerica > 0 ? tasaNumerica.toFixed(2) : "N/A"}), cotiza siempre indicando el monto en USD y su equivalente exacto en Bolívares multiplicado por la tasa BCV, redondeado a 2 decimales. Si no hay tasa numérica disponible, no inventes un cálculo en Bolívares.
2. Nunca inventes tipos de habitaciones ni tarifas fuera de la lista proporcionada.
3. Si el cliente pide hablar con un humano, tiene un reclamo o pide un descuento especial, responde amablemente que estás transfiriendo su solicitud a un agente de recepción e incluye al final de tu mensaje la etiqueta exacta: [TRANSFERIR_HUMANO].
4. Mantén las respuestas claras, bien estructuradas y directas (ideales para leer rápido en WhatsApp).
`.trim();

  const historialLimpio = sanitizarHistorial(historial);
  const mensajeLimpio = String(mensajeUsuario ?? "").trim();

  if (!mensajeLimpio) {
    return "¡Hola! Bienvenido a **Hotel Condor Suites** en Lechería. ¿En qué podemos ayudarte hoy con tu reserva o consulta?";
  }

  try {
    return await invocarModeloConReintento(
      modeloPrincipal,
      systemInstruction,
      historialLimpio,
      mensajeLimpio,
      2
    );
  } catch (errorPrincipal) {
    console.warn(
      `[Gemini] Falló ${modeloPrincipal} (${errorPrincipal?.status || errorPrincipal?.message}), intentando respaldo ${modeloRespaldo}...`
    );
    try {
      return await invocarModeloConReintento(
        modeloRespaldo,
        systemInstruction,
        historialLimpio,
        mensajeLimpio,
        2
      );
    } catch (errorRespaldo) {
      console.error(
        "[Gemini] Respaldo tampoco disponible:",
        errorRespaldo?.status || errorRespaldo?.message
      );
      const mensajesContingencia = [
        "Disculpa, en este momento tenemos un alto volumen de consultas y el sistema está tardando un poco más de lo normal. Por favor indícanos qué tipo de habitación buscas y en qué fechas para asistirte enseguida.",
        "¡Hola! Estamos presentando una alta demanda en este instante. Si nos indicas habitación, cantidad de personas y fechas, te respondemos a la brevedad.",
      ];
      return mensajesContingencia[Math.floor(Math.random() * mensajesContingencia.length)];
    }
  }
};