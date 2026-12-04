import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useState } from "react";
import { API_BASE_URL, ONBOARDING_PRUEBAS } from "./config";

/* =================== DETALLE DE RESPUESTAS (panel admin) =================== */
// Un item por pregunta/elemento del nivel. Convención para todos los niveles:
//  - respuesta: lo que respondió; si tuvo que reintentar, todos los intentos
//    en orden separados por " → " (ej. "Parabrisas → Lateral Delantero").
//  - ok: true solo si acertó al primer intento.
export type DetalleItem = { pregunta: string; respuesta: string; correcta: string; ok: boolean };

/** Envía el detalle del nivel al terminar. No bloquea ni falla el nivel si no hay red. */
export function guardarDetalleRespuestas(usuarioKey: number | null | undefined, nivelKey: number, items: DetalleItem[]) {
  if (!usuarioKey || !items.length) return;
  fetch(`${API_BASE_URL}/api/niveles/detalle`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ usuarioKey, nivelKey, items }),
  }).catch(() => {});
}

/* =================== MODO PRUEBAS (onboarding 404) =================== */
// Se decide por el número de onboarding que tiene el usuario en el servidor.
// Si no se puede consultar, se asume jugador normal.
const cachePruebas = new Map<number, Promise<boolean>>();

export function esPerfilPruebas(usuarioKey: number): Promise<boolean> {
  if (!usuarioKey) return Promise.resolve(false);
  let p = cachePruebas.get(usuarioKey);
  if (!p) {
    p = fetch(`${API_BASE_URL}/api/usuarios/${usuarioKey}`)
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .then((d) => Number(d?.data?.USUARIO_NUMERO_ONBOARDING) === ONBOARDING_PRUEBAS)
      .catch(() => { cachePruebas.delete(usuarioKey); return false; }); // si falla, se vuelve a consultar
    cachePruebas.set(usuarioKey, p);
  }
  return p;
}

async function usuarioActualEsPruebas(): Promise<boolean> {
  const uk = Number(await AsyncStorage.getItem("USUARIO_KEY"));
  return esPerfilPruebas(uk);
}

/** true si el usuario con sesión abierta es del onboarding de pruebas. */
export function usePerfilPruebas(): boolean {
  const [pruebas, setPruebas] = useState(false);
  useEffect(() => {
    let vivo = true;
    usuarioActualEsPruebas().then((v) => { if (vivo) setPruebas(v); });
    return () => { vivo = false; };
  }, []);
  return pruebas;
}

/**
 * Un solo punto para "no registrar avance": todos los niveles guardan su
 * resultado con POST a .../resultado (y HSE además a .../avanzar; el detalle de
 * respuestas a .../detalle). Para el
 * perfil de pruebas esas llamadas no salen al servidor y responden éxito.
 * ponytail: envuelve fetch global en vez de tocar las ~45 pantallas de nivel.
 */
export function instalarModoPruebas() {
  const fetchOriginal = globalThis.fetch;
  if ((fetchOriginal as any).__modoPruebas) return;
  const envuelto = async (input: any, init?: any) => {
    const url = typeof input === "string" ? input : input?.url ?? String(input);
    const metodo = String(init?.method || input?.method || "GET").toUpperCase();
    if (metodo !== "GET" && /\/(resultado|avanzar|detalle)(\?|$)/.test(url) && (await usuarioActualEsPruebas())) {
      return new Response(JSON.stringify({ success: true, modoPruebas: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    return fetchOriginal(input, init);
  };
  (envuelto as any).__modoPruebas = true;
  globalThis.fetch = envuelto as typeof fetch;
}

// Mapa local (1-5, el que usan las pantallas de isla) -> prefijo de las
// claves de AsyncStorage. Mismo orden en las 9 islas: Visual, Lectura,
// Recordemos, Social, Evaluacion.
const PREFIJOS: Record<number, string> = {
  1: "visual",
  2: "lectura",
  3: "recordemos",
  4: "social",
  5: "evaluacion",
};

// Cada isla tiene exactamente 5 niveles y las NIVELES_KEY son consecutivas
// por isla (isla 1 = 1-5, isla 2 = 6-10, isla 3 = 11-15, ...), verificado
// contra el catalogo real de Azure. Con eso se calcula la llave real sin
// tener que tocar cada pantalla de nivel para que la reporte.
function nivelKeyReal(islaKey: number, nivelIdLocal: number): number {
  return (islaKey - 1) * 5 + nivelIdLocal;
}

// Numero de nivel con el que cada pantalla guarda sus marcas locales
// (isla{I}_nivel{N}_{tipo}_done). Todas las islas usan la NIVELES_KEY real
// (p.ej. isla7_nivel31_visual_done) salvo HSE (isla 2), cuyas pantallas y mapa
// usan el numero local 1-5 (isla2_nivel1_visual_done).
function nivelEnClaveLocal(islaKey: number, nivelIdLocal: number): number {
  return islaKey === 2 ? nivelIdLocal : nivelKeyReal(islaKey, nivelIdLocal);
}

/**
 * Si el administrador habilito el reintento para este nivel, lo consume
 * (no vuelve a quedar habilitado solo), borra el resultado guardado local
 * (done/score) para que la pantalla del nivel se muestre como si nunca se
 * hubiera jugado, y devuelve true para que el llamador deje pasar al
 * usuario. El conteo de intentos (INTENTO) no se toca aqui - lo incrementa
 * el propio nivel al guardar el resultado nuevo.
 *
 * Devuelve false si no hay reintento habilitado (o si algo fallo al
 * consultar) - en ese caso el llamador debe mantener el bloqueo normal de
 * "nivel ya completado".
 */
export async function intentarConsumirReintento(
  usuarioKey: number,
  islaKey: number,
  nivelIdLocal: number
): Promise<boolean> {
  const nivelKey = nivelKeyReal(islaKey, nivelIdLocal);

  // Perfil de pruebas: siempre puede repetir; solo se limpia la marca local.
  if (await esPerfilPruebas(usuarioKey)) {
    const prefijo = PREFIJOS[nivelIdLocal] || "visual";
    const base = `u:${usuarioKey}:isla${islaKey}_nivel${nivelEnClaveLocal(islaKey, nivelIdLocal)}_${prefijo}`;
    await AsyncStorage.multiRemove([`${base}_done`, `${base}_score`]);
    return true;
  }

  try {
    const res = await fetch(
      `${API_BASE_URL}/api/niveles/evaluacionFinal/resultado/${usuarioKey}/${nivelKey}`
    );
    if (!res.ok) return false;
    const data = await res.json();
    const habilitado = Boolean(data?.data?.reintentoHabilitado);
    if (!habilitado) return false;

    const consumo = await fetch(
      `${API_BASE_URL}/api/niveles/evaluacionFinal/reintento/consumir`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ usuarioKey, nivelKey }),
      }
    );
    if (!consumo.ok) return false;

    const prefijo = PREFIJOS[nivelIdLocal] || "visual";
    const nivelClave = nivelEnClaveLocal(islaKey, nivelIdLocal);
    const doneKey = `u:${usuarioKey}:isla${islaKey}_nivel${nivelClave}_${prefijo}_done`;
    const scoreKey = `u:${usuarioKey}:isla${islaKey}_nivel${nivelClave}_${prefijo}_score`;
    await AsyncStorage.multiRemove([doneKey, scoreKey]);

    return true;
  } catch (e) {
    console.log("intentarConsumirReintento: error", e);
    return false;
  }
}

/**
 * Trae del servidor los niveles que el usuario ya completo en esta isla y
 * deja sus marcas locales (done/score), para que el mapa los muestre aunque
 * se haya cambiado de dispositivo, reinstalado la app o borrado el
 * almacenamiento. Solo agrega: nunca borra marcas locales, asi un nivel recien
 * terminado no se pierde si el servidor aun no lo refleja. Sin conexion no
 * hace nada y el mapa sigue con lo que haya en el dispositivo.
 */
export async function sincronizarProgresoIsla(usuarioKey: number, islaKey: number): Promise<void> {
  try {
    const res = await fetch(`${API_BASE_URL}/api/islas/${usuarioKey}/resultados`);
    if (!res.ok) return;
    const resultados = (await res.json())?.resultados ?? {};

    const marcas: [string, string][] = [];
    for (let nivelIdLocal = 1; nivelIdLocal <= 5; nivelIdLocal++) {
      const nivelKey = nivelKeyReal(islaKey, nivelIdLocal);
      const r = resultados[`nivel_${nivelKey}`];
      if (!r) continue;
      const base = `u:${usuarioKey}:isla${islaKey}_nivel${nivelEnClaveLocal(islaKey, nivelIdLocal)}_${PREFIJOS[nivelIdLocal]}`;
      marcas.push([`${base}_done`, "true"], [`${base}_score`, String(r.puntaje ?? 0)]);
    }
    if (marcas.length) await AsyncStorage.multiSet(marcas);
  } catch (e) {
    console.log("sincronizarProgresoIsla: error", e);
  }
}
