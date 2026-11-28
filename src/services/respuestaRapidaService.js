const normalizarTexto = (texto = "") =>
  String(texto)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();

const extraerPrecioBase = (hab) => {
  if (!hab || typeof hab !== "object") return null;

  const claveDinamica = Object.keys(hab).find((k) =>
    /^(tarifa_reg|precio_reg|precio_semana|precio_noche|tarifa_usd|precio_usd|precio$)/i.test(k)
  );
  if (claveDinamica) {
    const num = Number(hab[claveDinamica]);
    if (Number.isFinite(num) && num > 0) return num;
  }
  return null;
};

const extraerPrecioFds = (hab) => {
  if (!hab || typeof hab !== "object") return null;

  const claveDinamica = Object.keys(hab).find((k) =>
    /^(tarifa_fds|precio_fds|precio_fin_semana|tarifa_fin_semana)/i.test(k)
  );
  if (claveDinamica) {
    const num = Number(hab[claveDinamica]);
    if (Number.isFinite(num) && num > 0) return num;
  }
  return null;
};

const extraerCostoAdicional = (hab) => {
  if (!hab || typeof hab !== "object") return 0;

  const claveDinamica = Object.keys(hab).find((k) =>
    /^(costo_adic|precio_adic|adicional|persona_adicional)/i.test(k)
  );
  if (claveDinamica) {
    const num = Number(hab[claveDinamica]);
    if (Number.isFinite(num) && num > 0) return num;
  }

  const claveNorm = normalizarTexto(`${hab?.clave || ""} ${hab?.nombre || ""}`);
  if (/(junior|master)/.test(claveNorm)) {
    return 20;
  }
  return 0;
};

const esJuniorOMaster = (hab) => {
  const texto = normalizarTexto(`${hab?.clave || ""} ${hab?.nombre || ""}`);
  return /(junior|master)/.test(texto);
};

const formatearMonto = (montoUSD, tasaBCV) => {
  const usdTexto = `$${Number(montoUSD).toFixed(2)} USD`;
  const tasa = Number(tasaBCV);
  if (Number.isFinite(tasa) && tasa > 0) {
    const bs = (Number(montoUSD) * tasa).toFixed(2);
    return `${usdTexto} (Bs. ${bs})`;
  }
  return usdTexto;
};

const detectarNoches = (textoNorm) => {
  const matchNoches = textoNorm.match(/(\d+)\s*(noche|noches|dia|dias)/);
  if (matchNoches) {
    const n = Number(matchNoches[1]);
    if (Number.isFinite(n) && n > 0 && n <= 30) return n;
  }
  if (/(fin de semana|fds|viernes.*domingo)/.test(textoNorm)) {
    return 2;
  }
  return 1;
};

const detectarPersonas = (textoNorm) => {
  const matchPersonas = textoNorm.match(
    /(\d+)\s*(persona|personas|adulto|adultos|huesped|huespedes)/
  );
  if (matchPersonas) {
    const p = Number(matchPersonas[1]);
    if (Number.isFinite(p) && p > 0 && p <= 10) return p;
  }
  return null;
};

const detectarHabitacionEspecifica = (textoNorm, habitaciones = []) => {
  for (const hab of habitaciones) {
    const claveNorm = normalizarTexto(hab?.clave || "");
    const nombreNorm = normalizarTexto(hab?.nombre || "");

    if (claveNorm && textoNorm.includes(claveNorm.replace(/_/g, " "))) {
      return hab;
    }
    if (nombreNorm) {
      const palabras = nombreNorm.split(/\s+/).filter((p) => p.length >= 4);
      if (palabras.some((p) => textoNorm.includes(p))) {
        return hab;
      }
    }
  }
  return null;
};

const bloqueServicios = () =>
  [
    "• Planta eléctrica total 100% operativa",
    "• Tanque de agua de gran capacidad (suministro continuo)",
    "• Wi-Fi de alta velocidad en todas las áreas",
    "• Estacionamiento privado con vigilancia 24/7 en Lechería",
  ].join("\n");

const construirMenuBienvenida = (tasaBCV) => {
  const lineas = [
    "¡Hola! Bienvenido a **Hotel Condor Suites** en Lechería 🏨✨",
    "Garantizamos *planta eléctrica total 100% operativa*, suministro continuo de agua, Wi-Fi de alta velocidad y estacionamiento privado vigilado 24/7.",
  ];

  if (Number.isFinite(Number(tasaBCV)) && Number(tasaBCV) > 0) {
    lineas.push(`_Tasa referencial BCV hoy: Bs. ${Number(tasaBCV).toFixed(2)} por USD_`);
  }

  lineas.push(
    "",
    "Responde con el **número** de la opción que deseas:",
    "*1.* Ver **tarifas vigentes** (lunes a jueves y fin de semana)",
    "*2.* Conocer **tipos de habitaciones y fotos** (*Single*, *Junior* y *Master Suite*)",
    "*3.* **Cotizador rápido** de estadía (calcula noches, personas adicionales y desayuno)",
    "*4.* **Planes de fin de semana** (viernes, sábado y domingo)",
    "*5.* Hablar con **recepción / reservar**",
    "",
    "💡 _También puedes escribir directo: \"Master 2 noches 3 personas fin de semana\" y te calculo el total al instante._"
  );

  return {
    texto: lineas.join("\n"),
    tagsImagen: [],
  };
};

export const resolverRespuestaRapida = ({
  mensajeUsuario,
  habitaciones = [],
  promociones = [],
  tasaBCV = null,
  esPrimerContacto = false,
}) => {
  const textoNorm = normalizarTexto(mensajeUsuario);
  if (!textoNorm) return null;

  // 1. Opciones numéricas del menú principal
  if (textoNorm === "1" || /^opcion\s*1\b/.test(textoNorm)) {
    return resolverRespuestaRapida({
      mensajeUsuario: "tarifas habitaciones",
      habitaciones,
      promociones,
      tasaBCV,
      esPrimerContacto: false,
    });
  }

  if (textoNorm === "2" || /^opcion\s*2\b/.test(textoNorm)) {
    if (habitaciones.length > 0) {
      const lineas = [
        "Estas son nuestras **suites disponibles** en **Hotel Condor Suites** (Lechería):",
        "",
      ];
      const tags = [];
      for (const hab of habitaciones) {
        let item = `• *${hab.nombre}*`;
        if (hab.descripcion) item += `: ${hab.descripcion}`;
        if (esJuniorOMaster(hab)) {
          const adic = extraerCostoAdicional(hab) || 20;
          item += ` _(Incluye desayuno para 2 personas; adicional ${formatearMonto(adic, tasaBCV)} c/u)_`;
        }
        lineas.push(item);
        if (hab.clave) tags.push(`[ENVIAR_IMG:${hab.clave}]`);
      }
      lineas.push(
        "",
        "Responde *1* para ver las tarifas detalladas, escribe el nombre de la suite que te gustó o responde *5* para reservar con recepción."
      );
      return { texto: lineas.join("\n"), tagsImagen: tags };
    }
  }

  if (textoNorm === "3" || /^opcion\s*3\b/.test(textoNorm)) {
    return {
      texto: [
        "🧮 **Cotizador Express — Hotel Condor Suites**",
        "Envíame en un solo mensaje:",
        "• Tipo de suite (*Single*, *Junior* o *Master*)",
        "• Cantidad de noches",
        "• Cantidad de personas (recuerda que *Junior* y *Master* incluyen 2 personas con desayuno; cada adicional son $20.00 USD/noche)",
        "• Si es *lunes a jueves* o *fin de semana (viernes, sábado y domingo)*",
        "",
        "📌 _Ejemplo: \"Master Suite 2 noches 3 personas fin de semana\"_",
      ].join("\n"),
      tagsImagen: [],
    };
  }

  if (textoNorm === "4" || /^opcion\s*4\b/.test(textoNorm)) {
    return resolverRespuestaRapida({
      mensajeUsuario: "plan fin de semana",
      habitaciones,
      promociones,
      tasaBCV,
      esPrimerContacto: false,
    });
  }

  if (textoNorm === "5" || /^opcion\s*5\b/.test(textoNorm)) {
    return resolverRespuestaRapida({
      mensajeUsuario: "reservar con recepcion",
      habitaciones,
      promociones,
      tasaBCV,
      esPrimerContacto: false,
    });
  }

  // 2. Saludo inicial o primer contacto sin pregunta específica
  const esSoloSaludo =
    /^(hola|buenas|buenos dias|buenas tardes|buenas noches|saludos|menu|inicio|info|informacion|que tal|epa)[!.?\s]*$/.test(
      textoNorm
    );

  if (
    esSoloSaludo ||
    (esPrimerContacto &&
      textoNorm.split(/\s+/).length <= 3 &&
      !detectarHabitacionEspecifica(textoNorm, habitaciones))
  ) {
    return construirMenuBienvenida(tasaBCV);
  }

  // 3. Consultas de pago o reserva -> transferencia directa a recepción
  const esConsultaPagoOReserva =
    /(pago|pagar|transferencia|pago movil|reserva|reservar|deposito|recepcion|asesor|humano)/.test(
      textoNorm
    ) && !/(precio|precios|tarifa|tarifas|costo|costos|cuanto|vale|valen)/.test(textoNorm);

  if (esConsultaPagoOReserva) {
    return {
      texto: [
        "Para gestionar el **pago o confirmación de tu reserva** en **Hotel Condor Suites** (Lechería), te conectamos directamente con nuestro equipo de recepción para validar disponibilidad y enviarte los datos de pago vigentes (Pago Móvil, transferencia o efectivo).",
        "",
        "Si aún no nos los has indicado, por favor compártenos:",
        "• Tipo de habitación (*Single*, *Junior* o *Master Suite*)",
        "• Fecha de entrada y salida",
        "• Cantidad de personas",
        "",
        "Un asesor de recepción te atenderá en breve. [TRANSFERIR_HUMANO]",
      ].join("\n"),
      tagsImagen: [],
    };
  }

  const habEspecifica = detectarHabitacionEspecifica(textoNorm, habitaciones);
  const pidePlanFds = /(fin de semana|fds|plan_fds|promocion|promo)/.test(textoNorm);
  const noches = detectarNoches(textoNorm);
  const personas = detectarPersonas(textoNorm);

  if (pidePlanFds && promociones.length > 0 && !habEspecifica) {
    const promo = promociones.find((p) => p.clave === "plan_fds") || promociones[0];
    const lineas = [
      `¡Hola! En **Hotel Condor Suites** (Lechería) contamos con *${promo.titulo || "nuestros planes de fin de semana (viernes, sábado y domingo)"}*.`,
      promo.descripcion ? `${promo.descripcion}` : null,
      "• Aplica para estadías de *viernes, sábado y domingo*.",
      `• En *Junior Suite* y *Master Suite*, la tarifa base incluye *2 personas con desayuno*; cada persona adicional tiene un costo de *${formatearMonto(20, tasaBCV)}* por noche.`,
      bloqueServicios(),
      "",
      "Responde *1* para ver las tarifas por suite o *5* para reservar con recepción.",
    ].filter(Boolean);

    return {
      texto: lineas.join("\n"),
      tagsImagen: promo.clave ? [`[ENVIAR_IMG:${promo.clave}]`] : [],
    };
  }

  if (habEspecifica) {
    const base = extraerPrecioBase(habEspecifica);
    const fds = extraerPrecioFds(habEspecifica);
    const costoAdic = extraerCostoAdicional(habEspecifica);
    const admiteAdicionales = esJuniorOMaster(habEspecifica);
    const esFds = /(fin de semana|fds|viernes|sabado|domingo)/.test(textoNorm);
    const tarifaUnitaria = esFds && fds ? fds : base;

    const personasExtra = admiteAdicionales && personas && personas > 2 ? personas - 2 : 0;
    const recargoPorNoche = personasExtra * costoAdic;

    const lineas = [`*${habEspecifica.nombre}* — **Hotel Condor Suites** (Lechería)`];

    if (habEspecifica.descripcion) {
      lineas.push(habEspecifica.descripcion);
    }

    if (base) {
      lineas.push(`• Tarifa regular (lunes a jueves): ${formatearMonto(base, tasaBCV)} / noche`);
    }
    if (fds) {
      lineas.push(
        `• Tarifa fin de semana (viernes, sábado y domingo): ${formatearMonto(fds, tasaBCV)} / noche`
      );
    }

    if (admiteAdicionales) {
      lineas.push(
        `• Ocupación incluida: *2 personas con desayuno incluido*. Persona adicional: *${formatearMonto(costoAdic || 20, tasaBCV)}* por persona / noche.`
      );
    }

    if (esFds && fds) {
      lineas.push(
        `• Tarifa base aplicable para fin de semana: *${formatearMonto(fds, tasaBCV)}* / noche`
      );
    }

    if (tarifaUnitaria && (noches > 1 || personasExtra > 0)) {
      const totalPorNoche = tarifaUnitaria + recargoPorNoche;
      const detallePersonas =
        personasExtra > 0
          ? ` (incluye ${personasExtra} ${personasExtra === 1 ? "persona adicional" : "personas adicionales"})`
          : "";
      lineas.push(
        `• *Total estimado por ${noches} ${noches === 1 ? "noche" : "noches"}${detallePersonas}: ${formatearMonto(totalPorNoche * noches, tasaBCV)}*`
      );
    }

    if (Number.isFinite(Number(tasaBCV)) && Number(tasaBCV) > 0) {
      lineas.push(`_Tasa referencial BCV: Bs. ${Number(tasaBCV).toFixed(2)} por USD_`);
    }

    lineas.push("", bloqueServicios());
    lineas.push(
      "",
      "¿Deseas reservar esta suite? Responde *5* (o *recepción*) para conectarte con un asesor."
    );

    return {
      texto: lineas.join("\n"),
      tagsImagen: habEspecifica.clave ? [`[ENVIAR_IMG:${habEspecifica.clave}]`] : [],
    };
  }

  const pideTarifas =
    /(precio|precios|tarifa|tarifas|costo|costos|cuanto|vale|valen|cotiz|habitacion|habitaciones|disponibilidad|plan|promo)/.test(
      textoNorm
    );

  if (pideTarifas) {
    if (habitaciones.length > 0) {
      const lineas = [
        "Estas son nuestras **tarifas vigentes** en **Hotel Condor Suites** (Lechería):",
        "",
      ];

      const tags = [];
      for (const hab of habitaciones) {
        const base = extraerPrecioBase(hab);
        const fds = extraerPrecioFds(hab);
        let detalle = `• *${hab.nombre}*`;
        if (base) {
          detalle += `: ${formatearMonto(base, tasaBCV)} / noche (lunes a jueves)`;
        }
        if (fds) {
          detalle += ` | Fin de semana (viernes, sábado y domingo): ${formatearMonto(fds, tasaBCV)} / noche`;
        }
        if (esJuniorOMaster(hab)) {
          const adic = extraerCostoAdicional(hab) || 20;
          detalle += ` — _Tarifa para 2 personas con desayuno incluido (persona adicional: ${formatearMonto(adic, tasaBCV)} c/u)_`;
        }
        lineas.push(detalle);
        if (hab.clave) {
          tags.push(`[ENVIAR_IMG:${hab.clave}]`);
        }
      }

      if (Number.isFinite(Number(tasaBCV)) && Number(tasaBCV) > 0) {
        lineas.push("", `_Tasa BCV: Bs. ${Number(tasaBCV).toFixed(2)} por USD_`);
      }

      lineas.push("", bloqueServicios());
      lineas.push(
        "",
        "Responde *3* para calcular tu estadía exacta o *5* para reservar con recepción."
      );

      return {
        texto: lineas.join("\n"),
        tagsImagen: tags,
      };
    }

    const lineasSinCatalogo = [
      "¡Hola! Bienvenido a **Hotel Condor Suites** en Lechería.",
      "Para enviarte la cotización exacta de habitaciones y tarifas al instante, indícanos por favor:",
      "• Tipo de habitación o cantidad de personas",
      "• Fecha de entrada y salida (o cantidad de noches)",
    ];

    if (Number.isFinite(Number(tasaBCV)) && Number(tasaBCV) > 0) {
      lineasSinCatalogo.push(
        `• Tasa referencial BCV del día: *Bs. ${Number(tasaBCV).toFixed(2)} por USD*`
      );
    }

    lineasSinCatalogo.push("", bloqueServicios());
    lineasSinCatalogo.push(
      "",
      "Si prefieres atención directa, escribe *recepción* para comunicarte con un agente."
    );

    return {
      texto: lineasSinCatalogo.join("\n"),
      tagsImagen: [],
    };
  }

  const pideServicios =
    /(planta|electrica|luz|agua|wifi|wi-fi|internet|estacionamiento|parking|ubicacion|donde quedan|direccion|check)/.test(
      textoNorm
    );

  if (pideServicios) {
    return {
      texto: [
        "En **Hotel Condor Suites** (Lechería) garantizamos:",
        "",
        bloqueServicios(),
        "",
        "Responde *1* para ver tarifas, *2* para ver habitaciones o *5* para hablar con recepción.",
      ].join("\n"),
      tagsImagen: [],
    };
  }

  return null;
};