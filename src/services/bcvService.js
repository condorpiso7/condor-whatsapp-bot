let cacheTasa = {
  valor: null,
  actualizadoEn: 0,
};

const TTL_MS = 30 * 60 * 1000; // 30 minutos

export const obtenerTasaBCV = async () => {
  const ahora = Date.now();
  if (cacheTasa.valor && ahora - cacheTasa.actualizadoEn < TTL_MS) {
    return cacheTasa.valor;
  }

  const endpoints = [
    "https://ve.dolarapi.com/v1/dolares/oficial",
    "https://pydolarve.org/api/v1/dollar?page=bcv",
  ];

  for (const url of endpoints) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(6000) });
      if (!response.ok) continue;

      const data = await response.json();
      const candidata =
        data?.promedio ??
        data?.monitors?.usd?.price ??
        data?.price ??
        null;

      const tasaNumerica = Number(candidata);
      if (Number.isFinite(tasaNumerica) && tasaNumerica > 0) {
        const redondeada = Number(tasaNumerica.toFixed(2));
        cacheTasa = { valor: redondeada, actualizadoEn: ahora };
        return redondeada;
      }
    } catch (error) {
      console.warn(`[BCV] Falló endpoint ${url}:`, error?.message || error);
    }
  }

  // Si ya había una tasa previa en caché, úsala antes que devolver null
  if (cacheTasa.valor) {
    return cacheTasa.valor;
  }

  return null;
};