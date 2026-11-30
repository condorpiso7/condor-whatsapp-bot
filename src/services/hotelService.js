import { supabase } from "../config/supabase.js";

const TTL_CATALOGO_MS = 45 * 1000; // 45 segundos
let cacheCatalogo = {
  data: null,
  actualizadoEn: 0,
};

export const obtenerCatalogoHotel = async (forzarRefresco = false) => {
  const ahora = Date.now();
  if (!forzarRefresco && cacheCatalogo.data && ahora - cacheCatalogo.actualizadoEn < TTL_CATALOGO_MS) {
    return cacheCatalogo.data;
  }

  const [{ data: habitaciones, error: errHab }, { data: promociones, error: errPromo }] =
    await Promise.all([
      supabase.from("bot_tipos_habitacion").select("*").eq("activa", true),
      supabase.from("bot_promociones").select("*").eq("activa", true),
    ]);

  console.log(
    "[Catalogo] habitaciones:",
    habitaciones?.length ?? 0,
    "errHab:",
    errHab?.message || null
  );
  console.log(
    "[Catalogo] promociones:",
    promociones?.length ?? 0,
    "errPromo:",
    errPromo?.message || null
  );

  if ((errHab || errPromo) && cacheCatalogo.data) {
    return cacheCatalogo.data;
  }

  const resultado = {
    habitaciones: habitaciones || [],
    promociones: promociones || [],
  };

  if (!errHab && !errPromo) {
    cacheCatalogo = {
      data: resultado,
      actualizadoEn: ahora,
    };
  }

  return resultado;
};

export const asegurarConversacion = async (telefono, nombreCliente = "Huésped") => {
  const { data: existente } = await supabase
    .from("bot_conversaciones")
    .select("*")
    .eq("telefono", telefono)
    .maybeSingle();

  if (existente) {
    const actualizarNombre = Boolean(nombreCliente && !existente.nombre_cliente);
    const { data: actualizada } = await supabase
      .from("bot_conversaciones")
      .update({
        ultimo_mensaje: new Date().toISOString(),
        ...(actualizarNombre ? { nombre_cliente: nombreCliente } : {}),
      })
      .eq("telefono", telefono)
      .select()
      .maybeSingle();

    return actualizada || existente;
  }

  const { data: creada, error } = await supabase
    .from("bot_conversaciones")
    .insert({
      telefono,
      nombre_cliente: nombreCliente,
      modo_humano: false,
      estado_flujo: "explorando",
    })
    .select()
    .single();

  if (error) console.error("Error creando conversación:", error);
  return creada || { telefono, modo_humano: false, estado_flujo: "explorando" };
};

export const guardarMensaje = async (telefono, rol, contenido, tipoMedia = "texto") => {
  const { error } = await supabase.from("bot_mensajes").insert({
    telefono,
    rol,
    contenido,
    tipo_media: tipoMedia,
  });
  if (error) console.error("Error guardando mensaje:", error);
};

export const obtenerHistorialGemini = async (telefono, limite = 12) => {
  const { data, error } = await supabase
    .from("bot_mensajes")
    .select("rol, contenido")
    .eq("telefono", telefono)
    .in("rol", ["user", "model"])
    .order("creado_en", { ascending: false })
    .limit(limite);

  if (error) {
    console.error("Error obteniendo historial:", error);
    return [];
  }

  // Gemini requiere que el historial empiece con rol 'user' y alterne roles
  const ordenados = (data || []).reverse();
  const historialLimpio = [];

  for (const msg of ordenados) {
    if (historialLimpio.length === 0 && msg.rol !== "user") continue;
    const ultimo = historialLimpio[historialLimpio.length - 1];
    if (ultimo && ultimo.role === msg.rol) {
      ultimo.parts[0].text += `\n${msg.contenido}`;
    } else {
      historialLimpio.push({
        role: msg.rol,
        parts: [{ text: msg.contenido }],
      });
    }
  }

  return historialLimpio;
};

export const activarModoHumano = async (telefono) => {
  const { error } = await supabase
    .from("bot_conversaciones")
    .update({ modo_humano: true, estado_flujo: "esperando_recepcion" })
    .eq("telefono", telefono);

  if (error) console.error("Error activando modo humano:", error);
};

export const desactivarModoHumano = async (telefono) => {
  const { error } = await supabase
    .from("bot_conversaciones")
    .update({ modo_humano: false, estado_flujo: "explorando" })
    .eq("telefono", telefono);

  if (error) console.error("Error desactivando modo humano:", error);
};