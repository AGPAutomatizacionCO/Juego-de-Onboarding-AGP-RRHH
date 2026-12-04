import { useFonts } from "expo-font";
import { useRouter } from "expo-router";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as ImagePicker from "expo-image-picker";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";
import {
  Alert,
  Dimensions,
  Image,
  ImageBackground,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { scaleDP } from "./scale";
import { API_BASE_URL } from "./config";
import { useToast } from "./Toast";

/* ===== RESPONSIVE HELPER ===== */
const { width: SW, height: SH, width: screenWidth } = Dimensions.get("window");
const isPhone = Math.min(SW, SH) < 600;
const BASE_W = isPhone ? 375 : 1280;
const BASE_H = isPhone ? 667 : 800;
const RS = Math.max(Math.min(SW / BASE_W, SH / BASE_H), isPhone ? 0.85 : 0.55);
const sp = (v: number) => RS * v; // scale points - responsive

/* ===== TIPOS ===== */

type MenuOption = "panel" | "edicion" | "reporte";

interface Nivel {
  id: string;
  nombre: string;
  porcentaje?: number;
}

interface Isla {
  id: string;
  nombre: string;
  niveles: Nivel[];
}

type VisualPair = {
  id?: number | string;
  imagen: string;
  imagenRespuesta: string;
};

type LecturaItem = {
  id?: number | string;
  antes: string;
  despues: string;
  respuestas: string[];
  correcta: string;
};

type LecturaHseVfItem = {
  id?: number | string;
  texto: string;
  correcta: boolean;
};

type LecturaHseArrItem = {
  id?: number | string;
  texto: string;
  correcta: "RIESGO" | "PELIGRO";
};

type RecordemosEditItem = {
  id?: number | string;
  concepto: string;
  descripcion: string;
};

type SocialCasoEdit = {
  id?: number | string;
  caso: string;
  opcionA: string;
  opcionB: string;
  opcionC: string;
  correcta: "a" | "b" | "c";
  explicacion: string;
};

type EvaluacionEditItem = {
  id?: number | string;
  pregunta: string;
  opcionA: string;
  opcionB: string;
  opcionC: string;
  opcionD: string;
  correcta: "a" | "b" | "c" | "d";
};

type EditorKind =
  | "visual"
  | "lectura"
  | "lecturaHse"
  | "recordemos"
  | "social"
  | "evaluacion"
  | "generico";

interface EditorData {
  titulo: string;
  descripcion: string;
  preguntas: string[];
  respuestas: string[];
  imagenes: string[];
  visualPairs?: VisualPair[];
  lecturaItems?: LecturaItem[];
  lecturaHseVf?: LecturaHseVfItem[];
  lecturaHseArrastre?: LecturaHseArrItem[];
  recordemosItems?: RecordemosEditItem[];
  socialCasos?: SocialCasoEdit[];
  evaluacionItems?: EvaluacionEditItem[];
}

function emptyEditorData(): EditorData {
  return {
    titulo: "",
    descripcion: "",
    preguntas: [],
    respuestas: [],
    imagenes: [],
    visualPairs: [],
    lecturaItems: [],
    lecturaHseVf: [],
    lecturaHseArrastre: [],
    recordemosItems: [],
    socialCasos: [],
    evaluacionItems: [],
  };
}

function lecturaPayloadFromHse(
  vf: LecturaHseVfItem[] | undefined,
  arr: LecturaHseArrItem[] | undefined
): LecturaItem[] {
  const rows: LecturaItem[] = [];
  for (const x of vf || []) {
    rows.push({
      antes: String(x?.texto ?? ""),
      despues: "",
      respuestas: Array(10).fill(""),
      correcta: x?.correcta ? "true" : "false",
    });
  }
  for (const x of arr || []) {
    rows.push({
      antes: String(x?.texto ?? ""),
      despues: "",
      respuestas: Array(10).fill(""),
      correcta: x?.correcta === "PELIGRO" ? "PELIGRO" : "RIESGO",
    });
  }
  return rows;
}

interface ReporteCohorte {
  numeroOnboarding: number;
  participantes: number;
  promedioAvance: number | null;
}

interface ReporteNivelCell {
  nivelKey: number;
  nivelNombre: string;
  puntaje: number | null;
}

interface ReporteIslaDetalle {
  islaKey: number;
  islaNombre: string;
  promedio: number | null;
  niveles: ReporteNivelCell[];
}

interface ReporteParticipanteFila {
  usuarioKey: number;
  nombre: string;
  cedula: string;
  numeroOnboarding: number;
  promedioGeneral: number | null;
  porIsla: ReporteIslaDetalle[];
}

interface ReporteIslaCatalogo {
  islaKey: number;
  islaNombre: string;
  niveles: { nivelKey: number; nivelNombre: string }[];
}

interface ReporteCompletoData {
  generado: string;
  cohortes: ReporteCohorte[];
  participantes: ReporteParticipanteFila[];
  islas: ReporteIslaCatalogo[];
}

function nivelesCompletados(p: ReporteParticipanteFila) {
  let completados = 0;
  let total = 0;
  for (const isla of p.porIsla || []) {
    for (const nv of isla.niveles || []) {
      total += 1;
      if (nv.puntaje != null) completados += 1;
    }
  }
  return { completados, total };
}

// Fechas del panel y del PDF en hora de Bogota, sin importar la zona horaria
// del dispositivo. El servidor guarda y envia las fechas en UTC (Azure). Bogota
// es UTC-5 todo el año (sin horario de verano), asi que se resta el desfase a
// mano en vez de depender de Intl/timeZone, que no todos los motores soportan.
function fechaBogota(valor: string | null | undefined) {
  if (!valor) return "";
  let d = new Date(valor);
  if (Number.isNaN(d.getTime())) {
    // El detalle por nivel llega como "Wed Oct 07 2026 21:56:44 GMT+0000 (...)",
    // formato que no todos los motores saben leer.
    const m = String(valor).match(/(\w{3}) (\d{1,2}) (\d{4}) (\d{2}):(\d{2}):(\d{2}) GMT([+-])(\d{2})(\d{2})/);
    const MESES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    if (!m || MESES.indexOf(m[1]) < 0) return String(valor);
    const desfase = (m[7] === "-" ? -1 : 1) * (Number(m[8]) * 60 + Number(m[9]));
    d = new Date(Date.UTC(+m[3], MESES.indexOf(m[1]), +m[2], +m[4], +m[5], +m[6]) - desfase * 60 * 1000);
  }
  const b = new Date(d.getTime() - 5 * 60 * 60 * 1000);
  const p2 = (n: number) => String(n).padStart(2, "0");
  return `${p2(b.getUTCDate())}/${p2(b.getUTCMonth() + 1)}/${b.getUTCFullYear()} ${p2(b.getUTCHours())}:${p2(b.getUTCMinutes())}`;
}

function htmlEsc(s: string) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// Encabezado y estilos comunes de los PDF, con la marca AGP sGlass (guia de
// marca): aguamarina 8FC6D0/95CBD6, azul 3894E0 para el promedio destacado,
// gris 4C4C4C y Plus Jakarta Sans. Sin naranja: solo las notas llevan color.
function pdfDocumento(titulo: string, generado: string, cuerpo: string, estilosExtra = "") {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"/>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;700;800&display=swap"/>
<style>
@page{size:A4 landscape;margin:8mm;}
body{font-family:'Plus Jakarta Sans',system-ui,sans-serif;font-size:10px;color:#4C4C4C;margin:12px;}
table{border-collapse:collapse;width:100%;}
th,td{border:1px solid #8995A6;padding:3px 5px;}
th{background:#8FC6D0;color:#2B2B2B;font-size:9px;font-weight:700;}
td{font-size:9px;}
td.num{text-align:center;}
h1{font-size:18px;font-weight:800;color:#4C4C4C;margin:0;}
h2{font-size:12px;font-weight:700;color:#4C4C4C;margin:12px 0 6px;padding-bottom:2px;border-bottom:2px solid #8FC6D0;}
p{color:#4C4C4C;font-size:10px;margin:0;}
.marca{height:4px;margin:6px 0 4px;background:#8FC6D0;}
${estilosExtra}
</style></head><body>
<h1>${htmlEsc(titulo)}</h1>
<div class="marca"></div>
<p>AGP sGlass · Generado: ${htmlEsc(fechaBogota(generado))} (hora de Bogotá)</p>
${cuerpo}
</body></html>`;
}

function tituloDeGrupo(data: ReporteCompletoData, nombre: string) {
  const solo = (data.cohortes || []).length === 1 ? data.cohortes[0].numeroOnboarding : null;
  return solo != null ? `${nombre} - Onboarding #${solo}` : nombre;
}

// "Descargar PDF": una tarjeta por isla, con una fila por participante y una
// columna por nivel. Sirve igual para un grupo que para una sola persona.
// Antes era una sola tabla de 46 columnas que no cabia en la hoja y se cortaba
// desde la isla 7.
function buildReportPdfHtml(data: ReporteCompletoData, tituloOverride?: string) {
  const colorDe = (v: number | null | undefined) =>
    v == null ? "#999" : v >= 70 ? "#16A34A" : v >= 40 ? "#D97706" : "#DC2626";
  const pct = (v: number | null | undefined) => (v != null ? `${v}%` : "—");
  const participantes = data.participantes || [];

  const cohortRows = (data.cohortes || [])
    .map((c) => `<tr><td>${c.numeroOnboarding}</td><td class="num">${c.participantes}</td><td class="num">${pct(c.promedioAvance)}</td></tr>`)
    .join("");

  const resumenRows = participantes
    .map((p) => {
      const { completados, total } = nivelesCompletados(p);
      return `<tr><td>${htmlEsc(p.nombre)}</td><td>${htmlEsc(p.cedula)}</td><td class="num">${p.numeroOnboarding}</td><td class="num" style="color:${colorDe(p.promedioGeneral)};font-weight:bold">${pct(p.promedioGeneral)}</td><td class="num">${completados}/${total}</td></tr>`;
    })
    .join("");

  const tarjetas = (data.islas || [])
    .map((isla) => {
      const promedios = participantes
        .map((p) => p.porIsla?.find((x) => x.islaKey === isla.islaKey)?.promedio)
        .filter((v): v is number => v != null);
      const promIsla = promedios.length ? Math.round(promedios.reduce((a, b) => a + b, 0) / promedios.length) : null;

      let thead = "<tr><th>Participante</th>";
      for (const nv of isla.niveles || []) thead += `<th>${htmlEsc(nv.nivelNombre)}</th>`;
      thead += "<th>Prom. isla</th></tr>";

      let body = "";
      for (const p of participantes) {
        const bloque = p.porIsla?.find((x) => x.islaKey === isla.islaKey);
        body += `<tr><td>${htmlEsc(p.nombre)}</td>`;
        for (const nv of isla.niveles || []) {
          const v = bloque?.niveles?.find((n) => n.nivelKey === nv.nivelKey)?.puntaje;
          body += `<td class="num" style="color:${colorDe(v)};font-weight:bold">${pct(v)}</td>`;
        }
        body += `<td class="num" style="color:${colorDe(bloque?.promedio)};font-weight:bold">${pct(bloque?.promedio)}</td></tr>`;
      }

      return `<div class="card"><div class="card-head"><span>I${isla.islaKey} · ${htmlEsc(isla.islaNombre)}</span><span class="kpi">Promedio ${pct(promIsla)}</span></div><div class="card-body"><table><thead>${thead}</thead><tbody>${body}</tbody></table></div></div>`;
    })
    .join("");

  const cuerpo = `<div class="resumen">
<div><h2>Resumen por numero de onboarding</h2><table><thead><tr><th># Onboarding</th><th>Participantes</th><th>Promedio avance</th></tr></thead><tbody>${cohortRows}</tbody></table></div>
<div><h2>Participantes</h2><table><thead><tr><th>Participante</th><th>Cédula</th><th># Onb.</th><th>Promedio</th><th>Niveles</th></tr></thead><tbody>${resumenRows}</tbody></table></div>
</div>
<h2>Detalle por isla y nivel (%)</h2>
<div class="tarjetas">${tarjetas}</div>`;

  return pdfDocumento(tituloOverride ?? tituloDeGrupo(data, "Reporte por Isla"), data.generado, cuerpo, `
.resumen{display:flex;gap:16px;align-items:flex-start;}
.resumen > div{flex:1;}
.resumen > div:first-child{flex:0 0 260px;}
.tarjetas{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;}
.card{border:1px solid #95CBD6;border-radius:6px;overflow:hidden;break-inside:avoid;page-break-inside:avoid;}
.card-head{display:flex;justify-content:space-between;align-items:center;background:#E6F4F6;padding:5px 8px;font-size:11px;font-weight:700;color:#4C4C4C;}
.card-body{padding:6px;}
.kpi{background:#FFFFFF;border:1px solid #8FC6D0;color:#4C4C4C;border-radius:4px;padding:1px 8px;font-weight:800;}`);
}

// "Resumen": una sola tabla, una fila por participante y una columna por isla
// con la nota de su evaluacion final (el ultimo nivel de cada isla).
function buildResumenPdfHtml(data: ReporteCompletoData, tituloOverride?: string) {
  const islas = data.islas || [];
  const notaDe = (p: ReporteParticipanteFila, isla: ReporteIslaCatalogo) => {
    const ultimo = isla.niveles?.[isla.niveles.length - 1];
    const bloque = p.porIsla?.find((x) => x.islaKey === isla.islaKey);
    const v = bloque?.niveles?.find((n) => n.nivelKey === ultimo?.nivelKey)?.puntaje;
    return v != null ? `${v}%` : "—";
  };

  // Columnas de islas del mismo ancho y todo centrado: antes los anchos salian
  // del largo de cada nombre (HSE quedaba angosta) y titulos y notas se alineaban distinto.
  const colgroup = `<colgroup><col class="col-nombre"/>${islas.map(() => "<col/>").join("")}</colgroup>`;
  const thead = `<tr><th class="nombre">Participante</th>${islas.map((is) => `<th>${htmlEsc(is.islaNombre)}</th>`).join("")}</tr>`;
  const body = (data.participantes || [])
    .map((p) => `<tr><td class="nombre">${htmlEsc(p.nombre)}</td>${islas.map((is) => `<td>${notaDe(p, is)}</td>`).join("")}</tr>`)
    .join("");

  return pdfDocumento(
    tituloOverride ?? tituloDeGrupo(data, "Resumen de evaluaciones finales"),
    data.generado,
    `<table class="consolidado" style="margin-top:16px">${colgroup}<thead>${thead}</thead><tbody>${body}</tbody></table>`,
    `
.consolidado{table-layout:fixed;}
.consolidado col.col-nombre{width:22%;}
.consolidado th{font-size:10px;line-height:1.3;text-align:center;vertical-align:middle;padding:8px 6px;}
.consolidado td{font-size:11px;text-align:center;vertical-align:middle;padding:9px 6px;}
.consolidado th.nombre,.consolidado td.nombre{text-align:left;}
.consolidado td.nombre{background:#E6F4F6;color:#2B2B2B;font-weight:700;}
.consolidado tr{break-inside:avoid;page-break-inside:avoid;}`
  );
}

// Entrega el reporte como PDF. En el celular/tablet se genera el archivo y se
// comparte. En el navegador, expo-print ignora el html y solo imprime la
// pantalla que se esta viendo (window.print), asi que alli se imprime el html
// del reporte en un marco oculto: el cuadro de impresion permite "Guardar como PDF".
async function entregarPdf(html: string) {
  if (Platform.OS === "web") {
    const iframe = document.createElement("iframe");
    iframe.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;";
    document.body.appendChild(iframe);
    const win = iframe.contentWindow;
    if (!win) throw new Error("No se pudo preparar la impresion.");
    win.document.open();
    win.document.write(html);
    win.document.close();
    const imprimir = () => {
      win.focus();
      win.print();
      setTimeout(() => iframe.remove(), 5000);
    };
    // Espera a que cargue la tipografia de la marca (con tope de 2 s si no hay internet)
    const fuentes = (win.document as any).fonts?.ready;
    if (fuentes) Promise.race([fuentes, new Promise((r) => setTimeout(r, 2000))]).then(() => setTimeout(imprimir, 100));
    else setTimeout(imprimir, 300);
    return;
  }
  const { uri } = await Print.printToFileAsync({ html, width: 842, height: 595 });
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(uri, { mimeType: "application/pdf", dialogTitle: "Compartir o guardar reporte PDF" });
  } else {
    Alert.alert("PDF generado", `Archivo en:\n${uri}`);
  }
}

interface Pregunta {
  id: number;
  pregunta: string;
  respuesta: string;
  esperada?: string; // respuesta correcta (se muestra cuando falló)
  correcta: boolean;
}

type UsuarioEncontrado = {
  usuarioKey: number;
  nombre: string;
  cedula: string;
};

type ResultadoNivelMeta = {
  puntaje: number;
  mismatches: number | null;
  livesLeft: number | null;
  aprobado: boolean;
  intento: number | null;
  fecha: string | null;
  reintentoHabilitado: boolean;
};

function filasResumenResultadoNivel(meta: ResultadoNivelMeta | null) {
  if (!meta) return [] as { k: string; label: string; value: string }[];
  const rows: { k: string; label: string; value: string }[] = [];
  if (meta.mismatches != null && !Number.isNaN(meta.mismatches)) {
    rows.push({ k: "mm", label: "Errores / intentos fallidos", value: String(meta.mismatches) });
  }
  if (meta.livesLeft != null && !Number.isNaN(meta.livesLeft)) {
    rows.push({ k: "lv", label: "Vidas restantes", value: String(meta.livesLeft) });
  }
  rows.push({ k: "ap", label: "Aprobo", value: meta.aprobado ? "Si" : "No" });
  if (meta.intento != null && !Number.isNaN(meta.intento)) {
    rows.push({ k: "in", label: "Intento N.", value: String(meta.intento) });
  }
  if (meta.fecha) {
    rows.push({ k: "fe", label: "Fecha (hora de Bogotá)", value: fechaBogota(meta.fecha) });
  }
  return rows;
}

/* ===== HELPERS API ===== */

function normalizeBaseUrl(url: string) {
  const u = String(url || "").trim();
  if (!u) return "";
  return u.endsWith("/") ? u.slice(0, -1) : u;
}

// Llave de sesión del login de admin; el servidor la exige en /api/admin/*.
// Vive solo en memoria: recargar la app pide iniciar sesión otra vez.
let tokenAdmin = "";
let alVencerSesion: (() => void) | null = null;
const conLlave = (h: Record<string, string> = {}) => (tokenAdmin ? { ...h, Authorization: `Bearer ${tokenAdmin}` } : h);

async function apiJson(
  url: string,
  options?: RequestInit & { timeoutMs?: number }
) {
  const controller = new AbortController();
  const timeoutMs = options?.timeoutMs ?? 30000;
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      ...options,
      signal: controller.signal,
      headers: conLlave({
        "Content-Type": "application/json",
        ...((options?.headers as Record<string, string>) || {}),
      }),
    });
    const text = await res.text();
    let data: any = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    if (res.status === 401 && data?.sesionVencida) { tokenAdmin = ""; alVencerSesion?.(); }
    if (!res.ok) {
      const msg = data?.message || data?.error || `Error HTTP ${res.status}`;
      throw new Error(msg);
    }
    return data;
  } catch (err: any) {
    if (err?.name === "AbortError") {
      throw new Error("Tiempo de espera agotado. Verifica que la API este encendida y que estes en la misma red WiFi.");
    }
    if (String(err?.message || "").toLowerCase().includes("network request failed")) {
      throw new Error("No se pudo conectar al API. Revisa: 1) API encendida, 2) IP correcta, 3) mismo WiFi, 4) puerto permitido.");
    }
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}

// Islas 2..9 (la 1 siempre está abierta), para "Abrir islas fuera de orden".
const NOMBRES_ISLAS = ["HSE", "Procesos", "Conceptos", "Manipulación", "Metrología", "Lectura OF", "Calidad", "Evaluación final"];

/* ===== FALLBACK NIVELES ===== */
const NIVELES_FIJOS: Nivel[] = [
  { id: "1", nombre: "NIVEL 1 - Visual" },
  { id: "2", nombre: "NIVEL 2 - Lectura" },
  { id: "3", nombre: "NIVEL 3 - Recordemos" },
  { id: "4", nombre: "NIVEL 4 - Social" },
  { id: "5", nombre: "EVALUACION FINAL" },
];

function completarNiveles(nivelesBD: Nivel[], islaKey: number): Nivel[] {
  const mapa = new Map<string, Nivel>();
  for (const n of nivelesBD) {
    mapa.set(String(n.id), { id: String(n.id), nombre: String(n.nombre || ""), porcentaje: n.porcentaje });
  }

  // Calcular offset de niveles por isla (isla 1 = keys 1-5, isla 2 = keys 6-10, isla 3 = keys 11-15)
  const offset = (islaKey - 1) * 5;

  const resultado = NIVELES_FIJOS.map((base, idx) => {
    const expectedKey = String(offset + idx + 1);
    const desdeBD = mapa.get(expectedKey) || mapa.get(base.id);
    return {
      id: desdeBD?.id || expectedKey,
      nombre: desdeBD?.nombre?.trim() ? desdeBD.nombre : base.nombre,
      porcentaje: desdeBD?.porcentaje,
    };
  });

  // Si la BD tiene mas niveles mapeados que no estan en NIVELES_FIJOS, agregarlos
  if (nivelesBD.length > 0 && nivelesBD.length <= 5) {
    return nivelesBD.map((n, idx) => ({
      id: String(n.id),
      nombre: n.nombre?.trim() ? n.nombre : NIVELES_FIJOS[idx]?.nombre || `NIVEL ${idx + 1}`,
      porcentaje: n.porcentaje,
    }));
  }

  return resultado;
}

/* ===== COMPONENTE PRINCIPAL ===== */

export default function AdminPanel() {
  const router = useRouter();
  const { showToast, ToastView } = useToast();

  const API_URL = useMemo(() => {
    const raw = API_BASE_URL;
    return normalizeBaseUrl(raw);
  }, []);

  const [showLogin, setShowLogin] = useState<boolean>(true);
  const [adminUser, setAdminUser] = useState<string>("");
  const [adminPass, setAdminPass] = useState<string>("");

  const [menu, setMenu] = useState<MenuOption>("panel");

  const [islas, setIslas] = useState<Isla[]>([]);
  const [loadingIslas, setLoadingIslas] = useState<boolean>(false);

  // PANEL state
  const [selectedIslaPanel, setSelectedIslaPanel] = useState<Isla | null>(null);
  const [selectedNivelPanel, setSelectedNivelPanel] = useState<Nivel | null>(null);
  const [searchCC, setSearchCC] = useState<string>("");
  const [selectedUser, setSelectedUser] = useState<string | null>(null);
  const [selectedUserObj, setSelectedUserObj] = useState<UsuarioEncontrado | null>(null);
  const [expandedNiveles, setExpandedNiveles] = useState<Set<string>>(new Set());

  const [detalleNivel, setDetalleNivel] = useState<Pregunta[] | null>(null);
  const [puntajeNivel, setPuntajeNivel] = useState<number | null>(null);
  const [resultadoNivelMeta, setResultadoNivelMeta] = useState<ResultadoNivelMeta | null>(null);
  const [loadingDetalle, setLoadingDetalle] = useState<boolean>(false);
  const [detalleCache, setDetalleCache] = useState<Map<string, { preguntas: Pregunta[]; puntaje: number | null; meta: ResultadoNivelMeta | null }>>(new Map());

  // EDICION state
  const [selectedIslaEdit, setSelectedIslaEdit] = useState<Isla | null>(null);
  const [selectedNivelEdit, setSelectedNivelEdit] = useState<Nivel | null>(null);
  const [editorData, setEditorData] = useState<EditorData>(emptyEditorData);
  const [editorKind, setEditorKind] = useState<EditorKind>("generico");
  const [loadingEditor, setLoadingEditor] = useState<boolean>(false);

  // REPORTE state
  const [reporteCompleto, setReporteCompleto] = useState<ReporteCompletoData | null>(null);
  const [loadingReporte, setLoadingReporte] = useState<boolean>(false);
  const [exportandoPdf, setExportandoPdf] = useState<boolean>(false);
  // Mismo patron de seleccion que Isla/Nivel en el Panel: primero se elige el
  // onboarding, y el reporte (pantalla + PDF) solo muestra ese grupo - no el
  // listado completo de todos los onboardings mezclados.
  const [selectedOnboardingReporte, setSelectedOnboardingReporte] = useState<number | null>(null);
  // Filtros del reporte: tres campos separados (nombre, cedula, # de onboarding)
  // que se combinan con "y". Antes era una sola caja que mezclaba todo: buscar
  // "1" traia el onboarding 1, el 10, el 11 y cualquier cedula con un 1.
  const [filtroNombre, setFiltroNombre] = useState<string>("");
  const [filtroCedula, setFiltroCedula] = useState<string>("");
  const [filtroOnb, setFiltroOnb] = useState<string>("");
  // Participante abierto en el reporte individual (null = lista o grupo).
  const [selectedParticipanteReporte, setSelectedParticipanteReporte] = useState<number | null>(null);
  const hayFiltros = !!(filtroNombre.trim() || filtroCedula.trim() || filtroOnb.trim());
  const limpiarFiltros = () => { setFiltroNombre(""); setFiltroCedula(""); setFiltroOnb(""); };

  const normalizarTexto = (s: string) =>
    s
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .trim();

  // nombre: contiene (sin tildes ni mayusculas) · cedula: contiene (solo digitos)
  // · onboarding: el numero exacto. conOnb=false lo ignora (dentro de un grupo).
  const coincideFiltros = (p: ReporteParticipanteFila, conOnb: boolean) => {
    const nombre = normalizarTexto(filtroNombre);
    const cedula = filtroCedula.replace(/\D/g, "");
    const onb = filtroOnb.replace(/\D/g, "");
    if (nombre && !normalizarTexto(p.nombre || "").includes(nombre)) return false;
    if (cedula && !String(p.cedula || "").replace(/\D/g, "").includes(cedula)) return false;
    if (conOnb && onb && String(p.numeroOnboarding) !== onb) return false;
    return true;
  };

  const participantesFiltrados = useMemo(
    () => (reporteCompleto?.participantes || []).filter((p) => coincideFiltros(p, true)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [reporteCompleto, filtroNombre, filtroCedula, filtroOnb]
  );

  const participanteReporte = useMemo(
    () => (reporteCompleto?.participantes || []).find((p) => p.usuarioKey === selectedParticipanteReporte) ?? null,
    [reporteCompleto, selectedParticipanteReporte]
  );

  const reporteFiltrado = useMemo<ReporteCompletoData | null>(() => {
    if (!reporteCompleto || selectedOnboardingReporte == null) return null;
    return {
      ...reporteCompleto,
      cohortes: (reporteCompleto.cohortes || []).filter((c) => c.numeroOnboarding === selectedOnboardingReporte),
      participantes: (reporteCompleto.participantes || []).filter((p) => p.numeroOnboarding === selectedOnboardingReporte),
    };
  }, [reporteCompleto, selectedOnboardingReporte]);

  /* ============ ISLAS ABIERTAS FUERA DE ORDEN (por onboarding) ============ */
  // Abren una isla a todo el onboarding (presentes y futuros) sin seguir el orden
  // lineal ni tocar puntajes. La isla 1 siempre está abierta.
  const [islasExtra, setIslasExtra] = useState<number[]>([]);
  const [islasExtraGuardadas, setIslasExtraGuardadas] = useState<number[]>([]);
  const [islasExtraEstado, setIslasExtraEstado] = useState<"cargando" | "listo" | "guardando" | "error">("listo");

  useEffect(() => {
    if (selectedOnboardingReporte == null) return;
    let vivo = true;
    setIslasExtraEstado("cargando");
    apiJson(`${API_URL}/api/admin/onboarding/${selectedOnboardingReporte}/islas-extra`, { method: "GET" })
      .then((r) => {
        if (!vivo) return;
        const lista: number[] = r?.data?.islas || [];
        setIslasExtra(lista); setIslasExtraGuardadas(lista); setIslasExtraEstado("listo");
      })
      .catch(() => { if (vivo) setIslasExtraEstado("error"); });
    return () => { vivo = false; };
  }, [API_URL, selectedOnboardingReporte]);

  const guardarIslasExtra = useCallback(async () => {
    if (selectedOnboardingReporte == null) return;
    setIslasExtraEstado("guardando");
    try {
      const r = await apiJson(`${API_URL}/api/admin/onboarding/${selectedOnboardingReporte}/islas-extra`, {
        method: "PUT", body: JSON.stringify({ islas: islasExtra }),
      });
      const lista: number[] = r?.data?.islas || islasExtra;
      setIslasExtra(lista); setIslasExtraGuardadas(lista); setIslasExtraEstado("listo");
      showToast(lista.length
        ? `Onboarding #${selectedOnboardingReporte}: islas ${lista.join(", ")} abiertas para todos.`
        : `Onboarding #${selectedOnboardingReporte}: solo el orden normal.`);
    } catch (e: any) {
      setIslasExtraEstado("listo");
      showToast(e?.message || "No se pudieron guardar las islas.");
    }
  }, [API_URL, selectedOnboardingReporte, islasExtra, showToast]);

  const participantesGrupo = useMemo(
    () => (reporteFiltrado?.participantes || []).filter((p) => coincideFiltros(p, false)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [reporteFiltrado, filtroNombre, filtroCedula]
  );

  const [loaded] = useFonts({
    "PlusJakartaSans-Regular": require("../assets/fonts/PlusJakartaSans-Regular.ttf"),
    "PlusJakartaSans-Bold": require("../assets/fonts/PlusJakartaSans-Bold.ttf"),
  });

  const fondo = require("../assets/islas/fondogeneral.png");

  if (!loaded) {
    return (
      <View style={styles.cargando}>
        <Text>Cargando fuentes...</Text>
      </View>
    );
  }

  /* ========================= PICK + UPLOAD ========================= */

  const pickImageFromDevice = useCallback(async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert("Permiso requerido", "Necesito permiso para acceder a tus fotos.");
      return null;
    }
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 0.85,
    });
    if (res.canceled) return null;
    return res.assets?.[0]?.uri ?? null;
  }, []);

  const uploadImageToServer = useCallback(
    async (localUri: string) => {
      const filename = localUri.split("/").pop() || `img_${Date.now()}.jpg`;
      const ext = filename.split(".").pop()?.toLowerCase();
      const type = ext === "png" ? "image/png" : "image/jpeg";
      const form = new FormData();
      form.append("image", { uri: localUri, name: filename, type } as any);
      const res = await fetch(`${API_URL}/api/admin/uploads/image`, { method: "POST", body: form, headers: conLlave() });
      if (res.status === 401) { tokenAdmin = ""; alVencerSesion?.(); }
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) throw new Error(json?.message || `Error subiendo imagen (HTTP ${res.status})`);
      const rel = String(json.url || "");
      return rel.startsWith("http") ? rel : `${API_URL}${rel}`;
    },
    [API_URL]
  );

  const reemplazarImagenVisual = useCallback(
    async (pairIdx: number, side: "imagen" | "imagenRespuesta") => {
      try {
        const uri = await pickImageFromDevice();
        if (!uri) return;
        const url = await uploadImageToServer(uri);
        setEditorData((prev) => {
          const visualPairs = [...(prev.visualPairs || [])];
          const current = visualPairs[pairIdx] || { imagen: "", imagenRespuesta: "" };
          visualPairs[pairIdx] = { ...current, [side]: url } as VisualPair;
          return { ...prev, visualPairs };
        });
        Alert.alert("Imagen actualizada", "Recuerda pulsar Guardar cambios para persistir en la base de datos.");
      } catch (e: any) {
        Alert.alert("Error", e?.message || "No se pudo subir/reemplazar la imagen.");
      }
    },
    [pickImageFromDevice, uploadImageToServer]
  );

  /* ========================= LABEL DE NIVEL ========================= */

  const labelNivel = useCallback((n: any) => {
    const nombre = String(n?.NIVELES_NOMBRE || n?.nombre || "").toLowerCase();
    if (nombre.includes("visual")) return "NIVEL 1 - Visual";
    if (nombre.includes("lectura")) return "NIVEL 2 - Lectura";
    if (nombre.includes("record")) return "NIVEL 3 - Recordemos";
    if (nombre.includes("social")) return "NIVEL 4 - Social";
    if (nombre.includes("evalu")) return "EVALUACION FINAL";
    return String(n?.NIVELES_TITULO || n?.NIVELES_NOMBRE || "NIVEL");
  }, []);

  /* ========================= CARGA ISLAS ========================= */

  const cargarTodasLasIslas = useCallback(async () => {
    if (!API_URL) {
      Alert.alert("Error", "API_URL esta vacio. Revisa EXPO_PUBLIC_API_URL.");
      return;
    }
    setLoadingIslas(true);
    try {
      const cat = await apiJson(`${API_URL}/api/islas/catalogo`, { method: "GET", timeoutMs: 30000 });
      const lista = Array.isArray(cat?.data) ? cat.data : Array.isArray(cat) ? cat : [];
      const islasCargadas: Isla[] = [];

      for (const islaBD of lista) {
        const islaKey = Number(islaBD?.ISLAS_KEY);
        if (!islaKey || Number.isNaN(islaKey)) continue;
        const nombreIsla = String(islaBD?.ISLAS_NOMBRE ?? `Isla ${islaKey}`);
        try {
          const niv = await apiJson(`${API_URL}/api/islas/${islaKey}/niveles`, { method: "GET", timeoutMs: 30000 });
          const nivelesBD = Array.isArray(niv?.data) ? niv.data : Array.isArray(niv) ? niv : [];
          const nivelesMapeados = nivelesBD.map((n: any) => ({
            id: String(n?.NIVELES_KEY),
            nombre: labelNivel(n),
          }));
          islasCargadas.push({
            id: String(islaKey),
            nombre: `ISLA ${islaKey} - ${nombreIsla}`,
            niveles: nivelesMapeados.length >= 5 ? nivelesMapeados : completarNiveles(nivelesMapeados, islaKey),
          });
        } catch (e) {
          console.warn(`Error cargando niveles de Isla ${islaKey}:`, e);
        }
      }
      setIslas(islasCargadas.length > 0 ? islasCargadas : []);
    } catch (e: any) {
      console.error(e);
      Alert.alert("Error", e?.message || "No se pudieron cargar las islas");
      setIslas([]);
    } finally {
      setLoadingIslas(false);
    }
  }, [API_URL, labelNivel]);

  useEffect(() => {
    if (!showLogin) cargarTodasLasIslas();
  }, [showLogin, cargarTodasLasIslas]);

  /* ========================= REPORTE ========================= */

  const cargarReporteCompleto = useCallback(async () => {
    setLoadingReporte(true);
    try {
      const r = await apiJson(`${API_URL}/api/admin/reportes/completo`, { method: "GET", timeoutMs: 60000 });
      const d = r?.data;
      setReporteCompleto(d && typeof d === "object" ? (d as ReporteCompletoData) : null);
    } catch (e: any) {
      Alert.alert("Error", e?.message || "No se pudo cargar el reporte.");
      setReporteCompleto(null);
    } finally {
      setLoadingReporte(false);
    }
  }, [API_URL]);

  useEffect(() => {
    if (!showLogin && menu === "reporte") cargarReporteCompleto();
  }, [showLogin, menu, cargarReporteCompleto]);

  // Al buscar una persona, refresca contra el servidor (con un pequeno
  // debounce) en vez de filtrar el reporte ya cargado - asi si acaba de
  // completar un nivel, se ve reflejado sin tener que tocar "Actualizar
  // datos" a mano.
  useEffect(() => {
    if (!hayFiltros) return;
    const t = setTimeout(() => {
      cargarReporteCompleto();
    }, 500);
    return () => clearTimeout(t);
  }, [filtroNombre, filtroCedula, filtroOnb, cargarReporteCompleto]);

  // soloEvaluacion = boton "Resumen": la tabla de evaluaciones finales de todo el grupo.
  const exportarReportePdf = useCallback(async (soloEvaluacion: boolean) => {
    if (selectedOnboardingReporte == null) {
      Alert.alert("Selecciona un onboarding", "Elige primero el numero de onboarding para el que quieres el PDF.");
      return;
    }
    if (!reporteFiltrado) {
      Alert.alert("Sin datos", "Actualiza el reporte antes de exportar.");
      return;
    }
    setExportandoPdf(true);
    try {
      await entregarPdf(soloEvaluacion ? buildResumenPdfHtml(reporteFiltrado) : buildReportPdfHtml(reporteFiltrado));
    } catch (e: any) {
      Alert.alert("PDF", e?.message || "No se pudo generar el PDF.");
    } finally {
      setExportandoPdf(false);
    }
  }, [reporteFiltrado, selectedOnboardingReporte]);

  // PDF de un solo participante: mismas tarjetas del reporte, con una sola fila.
  // soloEvaluacion = boton "Resumen": la nota de la evaluacion final de cada isla.
  const exportarReporteUsuarioPdf = useCallback(async (soloEvaluacion: boolean) => {
    if (!reporteCompleto || !participanteReporte) {
      Alert.alert("Sin datos", "Actualiza el reporte antes de exportar.");
      return;
    }
    setExportandoPdf(true);
    try {
      const cohorte = (reporteCompleto.cohortes || []).filter((c) => c.numeroOnboarding === participanteReporte.numeroOnboarding);
      const datos = { ...reporteCompleto, cohortes: cohorte, participantes: [participanteReporte] };
      const sufijo = `${participanteReporte.nombre} (Onboarding #${participanteReporte.numeroOnboarding})`;
      await entregarPdf(
        soloEvaluacion
          ? buildResumenPdfHtml(datos, `Resumen de evaluaciones finales - ${sufijo}`)
          : buildReportPdfHtml(datos, `Reporte individual - ${sufijo}`)
      );
    } catch (e: any) {
      Alert.alert("PDF", e?.message || "No se pudo generar el PDF.");
    } finally {
      setExportandoPdf(false);
    }
  }, [reporteCompleto, participanteReporte]);

  /* ========================= LOGIN ========================= */

  // Si el servidor dice que la llave venció, volver al login.
  useEffect(() => {
    alVencerSesion = () => { setShowLogin(true); showToast("Tu sesión de administrador venció. Inicia sesión de nuevo."); };
    return () => { alVencerSesion = null; };
  }, [showToast]);

  // Cerrar sesión: el servidor invalida la llave y se vuelve al login.
  const cerrarSesionAdmin = useCallback(() => {
    if (tokenAdmin) fetch(`${API_URL}/api/admin/logout`, { method: "POST", headers: conLlave() }).catch(() => {});
    tokenAdmin = "";
    setAdminPass("");
    setShowLogin(true);
  }, [API_URL]);

  const validarAdmin = useCallback(async () => {
    if (!adminUser.trim() || !adminPass.trim()) {
      showToast("Ingresa usuario y contraseña.");
      return;
    }
    const url = `${API_URL}/admin/auth/login`;
    try {
      const resp = await apiJson(url, {
        method: "POST",
        body: JSON.stringify({ user: adminUser.trim(), pass: adminPass.trim() }),
        timeoutMs: 30000,
      });
      if (resp?.success) { tokenAdmin = String(resp?.token || ""); setShowLogin(false); return; }
      showToast(resp?.message || "Usuario o contraseña incorrectos.");
    } catch (e: any) {
      // apiJson lanza el mensaje real del backend (p.ej. "Credenciales
      // invalidas - contrasena incorrecta") cuando la API respondio pero con
      // error de autenticacion; solo reformula el mensaje para fallos de red
      // reales (timeout / sin conexion). Antes se mostraba SIEMPRE el aviso
      // de "revisa tu WiFi", incluso cuando el usuario simplemente escribio
      // mal la contrasena.
      const msg = String(e?.message || "");
      const esErrorDeRed =
        msg.startsWith("Tiempo de espera agotado") ||
        msg.toLowerCase().includes("no se pudo conectar al api");
      if (esErrorDeRed) {
        Alert.alert("Error de conexión", `${msg}\n\nVerifica que:\n1. El backend este encendido\n2. Estes en la misma red WiFi`);
      } else {
        showToast(msg || "Usuario o contraseña incorrectos.");
      }
    }
  }, [API_URL, adminUser, adminPass, showToast]);

  /* ========================= PORCENTAJES ========================= */

  const cargarPorcentajesUsuario = useCallback(
    async (usuarioKey: number, islaId?: string) => {
      try {
        const targetIsla = islaId || selectedIslaPanel?.id || "1";
        const r = await apiJson(
          `${API_URL}/api/admin/resultados/resumen?usuarioKey=${usuarioKey}&islaKey=${targetIsla}`,
          { method: "GET", timeoutMs: 30000 }
        );
        const arr = Array.isArray(r?.data) ? r.data : Array.isArray(r) ? r : [];
        const map = new Map<string, number>();
        arr.forEach((x: any) => {
          const k = String(x?.nivelKey ?? x?.NIVELES_KEY ?? x?.nivel ?? "");
          const p = Number(x?.porcentaje ?? x?.PORCENTAJE ?? x?.puntaje ?? NaN);
          if (k && !Number.isNaN(p)) map.set(k, Math.max(0, Math.min(100, Math.round(p))));
        });
        setIslas((prev) =>
          prev.map((isla) =>
            isla.id !== targetIsla
              ? isla
              : { ...isla, niveles: isla.niveles.map((n) => ({ ...n, porcentaje: map.get(n.id) })) } // sin resultado = "--" (no arrastrar el % de otro usuario)
          )
        );
      } catch {}
    },
    [API_URL, selectedIslaPanel]
  );

  /* ========================= BUSCAR USUARIO ========================= */

  const buscarUsuarioPorCC = useCallback(async () => {
    try {
      const cc = searchCC.trim();
      if (!cc) { Alert.alert("Dato faltante", "Ingresa una cedula."); return; }
      let r: any = null;
      try {
        r = await apiJson(`${API_URL}/api/usuarios/buscar?cedula=${encodeURIComponent(cc)}`, { method: "GET", timeoutMs: 30000 });
      } catch {
        r = await apiJson(`${API_URL}/api/usuarios/login`, { method: "POST", body: JSON.stringify({ cedula: cc }), timeoutMs: 30000 });
      }
      const u = r?.data || r?.usuario || r;
      if (!u) { setSelectedUser("No encontrado"); setSelectedUserObj(null); return; }
      const usuarioKey = Number(u.USUARIO_KEY ?? u.usuarioKey ?? u.id);
      if (!usuarioKey || Number.isNaN(usuarioKey)) { setSelectedUser("No encontrado"); setSelectedUserObj(null); return; }
      const nombre = String(u.USUARIO_NOMBRE ?? u.nombre ?? "");
      const cedula = String(u.USUARIO_CEDULA ?? u.cedula ?? cc);
      setSelectedUserObj({ usuarioKey, nombre, cedula });
      setSelectedUser(`${nombre} - CC ${cedula}`);
      setExpandedNiveles(new Set());
      setDetalleCache(new Map());
      if (selectedIslaPanel) await cargarPorcentajesUsuario(usuarioKey, selectedIslaPanel.id);
    } catch (e: any) {
      setSelectedUserObj(null);
      setSelectedUser(null);
      Alert.alert("Error", e?.message || "No se pudo buscar el usuario.");
    }
  }, [API_URL, searchCC, cargarPorcentajesUsuario, selectedIslaPanel?.id]);

  /* ========================= DETALLE DEL NIVEL (para panel inline) ========================= */

  const cargarDetalleNivelInline = useCallback(
    async (nivel: Nivel) => {
      if (!selectedUserObj) {
        Alert.alert("Primero busca un usuario", "Ingresa la cedula y busca.");
        return;
      }
      // Toggle expand
      setExpandedNiveles((prev) => {
        const next = new Set(prev);
        if (next.has(nivel.id)) { next.delete(nivel.id); } else { next.add(nivel.id); }
        return next;
      });
      // Load if not cached
      if (detalleCache.has(nivel.id)) return;
      try {
        const r = await apiJson(
          `${API_URL}/api/admin/resultados/detalle?usuarioKey=${selectedUserObj.usuarioKey}&nivelKey=${nivel.id}`,
          { method: "GET", timeoutMs: 30000 }
        );
        const data: Pregunta[] = Array.isArray(r?.data) ? r.data : [];
        const rawMeta = r?.resultadoNivel;
        const meta: ResultadoNivelMeta | null = rawMeta
          ? {
              puntaje: Number(rawMeta.puntaje ?? 0),
              mismatches: rawMeta.mismatches != null ? Number(rawMeta.mismatches) : null,
              livesLeft: rawMeta.livesLeft != null ? Number(rawMeta.livesLeft) : null,
              aprobado: Boolean(rawMeta.aprobado),
              intento: rawMeta.intento != null ? Number(rawMeta.intento) : null,
              fecha: rawMeta.fecha != null ? String(rawMeta.fecha) : null,
              reintentoHabilitado: Boolean(rawMeta.reintentoHabilitado),
            }
          : null;
        const p = r?.puntajeFinal;
        let puntaje: number | null = null;
        if (typeof p === "number" && !Number.isNaN(p)) puntaje = Math.round(p);
        else if (rawMeta?.puntaje != null) puntaje = Math.round(Number(rawMeta.puntaje));
        else if (data.length > 0) {
          const ok = data.filter((x) => x.correcta).length;
          puntaje = Math.round((ok / data.length) * 100);
        }
        setDetalleCache((prev) => {
          const next = new Map(prev);
          next.set(nivel.id, { preguntas: data, puntaje, meta });
          return next;
        });
      } catch (e: any) {
        // Silently fail - the expand will show "sin datos"
      }
    },
    [API_URL, selectedUserObj, detalleCache]
  );

  /* ========================= REINTENTO ========================= */

  const [reintentoLoading, setReintentoLoading] = useState<string | null>(null);

  const toggleReintento = useCallback(
    async (nivel: Nivel, habilitar: boolean) => {
      if (!selectedUserObj) return;
      setReintentoLoading(nivel.id);
      try {
        await apiJson(`${API_URL}/api/admin/resultados/reintento`, {
          method: "POST",
          body: JSON.stringify({
            usuarioKey: selectedUserObj.usuarioKey,
            nivelKey: Number(nivel.id),
            habilitar,
          }),
          timeoutMs: 30000,
        });
        setDetalleCache((prev) => {
          const next = new Map(prev);
          const cur = next.get(nivel.id);
          if (cur?.meta) {
            next.set(nivel.id, { ...cur, meta: { ...cur.meta, reintentoHabilitado: habilitar } });
          }
          return next;
        });
      } catch (e: any) {
        Alert.alert("Error", e?.message || "No se pudo actualizar el permiso de reintento.");
      } finally {
        setReintentoLoading(null);
      }
    },
    [API_URL, selectedUserObj]
  );

  /* ========================= ISLA AL 100 % ========================= */

  const [isla100Loading, setIsla100Loading] = useState(false);

  // Guarda todos los niveles de la isla al 100 % para el usuario buscado. Usa la
  // misma ruta que la evaluación final: al guardar el último nivel de la isla el
  // servidor desbloquea la siguiente (upsertResultado, nk >= 5). No necesita backend nuevo.
  const marcarIsla100 = useCallback(async () => {
    const isla = selectedIslaPanel ? islas.find((i) => i.id === selectedIslaPanel.id) ?? selectedIslaPanel : null;
    if (!selectedUserObj || !isla) return;
    const u = selectedUserObj;
    const ejecutar = async () => {
      setIsla100Loading(true);
      try {
        const keys = isla.niveles.map((n) => Number(n.id)).sort((a, b) => a - b);
        for (const nivelKey of keys) {
          await apiJson(`${API_URL}/api/niveles/evaluacionFinal/resultado`, {
            method: "POST",
            body: JSON.stringify({ usuarioKey: u.usuarioKey, nivelKey, puntaje: 100 }),
            timeoutMs: 30000,
          });
        }
        setExpandedNiveles(new Set());
        setDetalleCache(new Map());
        await cargarPorcentajesUsuario(u.usuarioKey, isla.id);
        showToast(`${isla.nombre} quedó al 100 % para ${u.nombre}.`);
      } catch (e: any) {
        Alert.alert("Error", e?.message || "No se pudo marcar la isla al 100 %.");
      } finally {
        setIsla100Loading(false);
      }
    };
    const msg = `Se guardarán los ${isla.niveles.length} niveles de ${isla.nombre} al 100 % para ${u.nombre} (CC ${u.cedula}) y se abrirá la isla siguiente. Reemplaza los resultados que tenga.`;
    // Alert con botones no se muestra en react-native-web.
    if (Platform.OS === "web") {
      if (window.confirm(msg)) ejecutar();
    } else {
      Alert.alert("Marcar isla al 100 %", msg, [
        { text: "Cancelar", style: "cancel" },
        { text: "Marcar", onPress: ejecutar },
      ]);
    }
  }, [API_URL, selectedUserObj, selectedIslaPanel, islas, cargarPorcentajesUsuario, showToast]);

  /* ========================= EDITOR ========================= */

  const normalizeLecturaItems = (raw: any): LecturaItem[] => {
    const arr = Array.isArray(raw) ? raw : [];
    return arr.map((x: any) => {
      const respuestas: string[] = [];
      if (Array.isArray(x?.respuestas)) {
        for (let i = 0; i < 10; i++) respuestas.push(String(x.respuestas?.[i] ?? ""));
      } else {
        for (let i = 1; i <= 10; i++) respuestas.push(String(x?.[`LECTURA_RESPUESTA_${i}`] ?? x?.[`respuesta_${i}`] ?? ""));
      }
      return {
        id: x?.id ?? x?.LECTURA_KEY ?? undefined,
        antes: String(x?.antes ?? x?.LECTURA_ANTES ?? ""),
        despues: String(x?.despues ?? x?.LECTURA_DESPUES ?? ""),
        respuestas,
        correcta: String(x?.correcta ?? x?.LECTURA_CORRECTA ?? ""),
      };
    });
  };

  const cargarEditorNivel = useCallback(
    async (nivel: Nivel) => {
      setLoadingEditor(true);
      try {
        const url = `${API_URL}/api/admin/niveles/${nivel.id}/editor`;
        console.log("[DEBUG] Cargando editor:", url);
        const r = await apiJson(url, { method: "GET", timeoutMs: 30000 });
        console.log("[DEBUG] Respuesta editor:", JSON.stringify(r).substring(0, 500));
        
        const d = r?.data || r;
        const kind = String(d?.editorKind || "") as EditorKind;
        console.log("[DEBUG] editorKind:", kind, "data keys:", Object.keys(d || {}));
        setEditorKind(
          ["visual", "lectura", "lecturaHse", "recordemos", "social", "evaluacion"].includes(kind)
            ? (kind as EditorKind)
            : "generico"
        );

        const mapVisual = () =>
          Array.isArray(d?.visualPairs)
            ? d.visualPairs.map((x: any) => ({
                id: x?.id ?? x?.VISUAL_KEY ?? undefined,
                imagen: String(x?.imagen ?? x?.IMAGEN ?? x?.foto ?? ""),
                imagenRespuesta: String(x?.imagenRespuesta ?? x?.IMAGEN_RESPUESTA ?? x?.concepto ?? ""),
              }))
            : [];

        const mapLectura = () => (kind === "lectura" ? normalizeLecturaItems(d?.lecturaItems ?? d?.lecturas ?? d?.items ?? []) : []);

        const mapHseVf = (): LecturaHseVfItem[] =>
          Array.isArray(d?.lecturaHseVf)
            ? d.lecturaHseVf.map((x: any) => ({ id: x?.id, texto: String(x?.texto ?? ""), correcta: Boolean(x?.correcta) }))
            : [];

        const mapHseArr = (): LecturaHseArrItem[] =>
          Array.isArray(d?.lecturaHseArrastre)
            ? d.lecturaHseArrastre.map((x: any) => ({
                id: x?.id,
                texto: String(x?.texto ?? ""),
                correcta: String(x?.correcta ?? "RIESGO").toUpperCase() === "PELIGRO" ? "PELIGRO" : "RIESGO",
              }))
            : [];

        const mapRecordemos = (): RecordemosEditItem[] => {
          const items = Array.isArray(d?.recordemosItems) ? d.recordemosItems : [];
          console.log("[DEBUG] recordemosItems:", JSON.stringify(items).substring(0, 300));
          return items.map((x: any) => ({ id: x?.id, concepto: String(x?.concepto ?? ""), descripcion: String(x?.descripcion ?? "") }));
        };

        const mapSocial = (): SocialCasoEdit[] => {
          const items = Array.isArray(d?.socialCasos) ? d.socialCasos : [];
          console.log("[DEBUG] socialCasos:", JSON.stringify(items).substring(0, 300));
          return items.map((x: any) => {
            let c = String(x?.correcta ?? "a").toLowerCase().charAt(0);
            if (c !== "a" && c !== "b" && c !== "c") c = "a";
            return {
              id: x?.id, caso: String(x?.caso ?? ""), opcionA: String(x?.opcionA ?? ""),
              opcionB: String(x?.opcionB ?? ""), opcionC: String(x?.opcionC ?? ""),
              correcta: c as "a" | "b" | "c", explicacion: String(x?.explicacion ?? ""),
            };
          });
        };

        const mapEval = (): EvaluacionEditItem[] => {
          const items = Array.isArray(d?.evaluacionItems) ? d.evaluacionItems : [];
          console.log("[DEBUG] evaluacionItems:", JSON.stringify(items).substring(0, 300));
          return items.map((x: any) => {
            let c = String(x?.correcta ?? "a").toLowerCase().charAt(0);
            if (!["a", "b", "c", "d"].includes(c)) c = "a";
            return {
              id: x?.id, pregunta: String(x?.pregunta ?? ""), opcionA: String(x?.opcionA ?? ""),
              opcionB: String(x?.opcionB ?? ""), opcionC: String(x?.opcionC ?? ""),
              opcionD: String(x?.opcionD ?? ""), correcta: c as "a" | "b" | "c" | "d",
            };
          });
        };

        setEditorData({
          titulo: String(d?.titulo ?? ""),
          descripcion: String(d?.descripcion ?? ""),
          preguntas: Array.isArray(d?.preguntas) ? d.preguntas : [],
          respuestas: Array.isArray(d?.respuestas) ? d.respuestas : [],
          imagenes: Array.isArray(d?.imagenes) ? d.imagenes : [],
          visualPairs: kind === "visual" ? mapVisual() : [],
          lecturaItems: mapLectura(),
          lecturaHseVf: kind === "lecturaHse" ? mapHseVf() : [],
          lecturaHseArrastre: kind === "lecturaHse" ? mapHseArr() : [],
          recordemosItems: kind === "recordemos" ? mapRecordemos() : [],
          socialCasos: kind === "social" ? mapSocial() : [],
          evaluacionItems: kind === "evaluacion" ? mapEval() : [],
        });
      } catch (e: any) {
        Alert.alert("Error cargando editor", e?.message || `No se pudo cargar el editor del nivel ${nivel.id}`);
        setEditorKind("generico");
        setEditorData(emptyEditorData());
      } finally {
        setLoadingEditor(false);
      }
    },
    [API_URL]
  );

  const guardarEditorNivel = useCallback(async () => {
    if (!selectedNivelEdit) return;
    try {
      const lecturaOut =
        editorKind === "lecturaHse"
          ? lecturaPayloadFromHse(editorData.lecturaHseVf, editorData.lecturaHseArrastre)
          : editorData.lecturaItems;

      const payload: Record<string, unknown> = { titulo: editorData.titulo, descripcion: editorData.descripcion, editorKind };
      if (editorKind === "visual") payload.visualPairs = editorData.visualPairs;
      if (editorKind === "lectura" || editorKind === "lecturaHse") payload.lecturaItems = lecturaOut ?? [];
      if (editorKind === "recordemos") payload.recordemosItems = editorData.recordemosItems ?? [];
      if (editorKind === "social") payload.socialCasos = editorData.socialCasos ?? [];
      if (editorKind === "evaluacion") payload.evaluacionItems = editorData.evaluacionItems ?? [];

      await apiJson(`${API_URL}/api/admin/niveles/${selectedNivelEdit.id}/editor`, {
        method: "PUT",
        body: JSON.stringify(payload),
        timeoutMs: 30000,
      });
      Alert.alert("Guardado", "Cambios guardados en la base de datos.");
    } catch (e: any) {
      Alert.alert("Error", e?.message || "No se pudo guardar en BD.");
    }
  }, [API_URL, selectedNivelEdit, editorData, editorKind]);

  const restaurarEditorNivel = useCallback(async () => {
    if (!selectedNivelEdit) return;
    await cargarEditorNivel(selectedNivelEdit);
  }, [selectedNivelEdit, cargarEditorNivel]);

  /* ========================= EDITOR HELPERS ========================= */

  const updateLecturaItem = (idx: number, patch: Partial<LecturaItem>) => {
    setEditorData((prev) => {
      const items = [...(prev.lecturaItems || [])];
      items[idx] = { ...(items[idx] || { antes: "", despues: "", respuestas: Array(10).fill(""), correcta: "" }), ...patch };
      return { ...prev, lecturaItems: items };
    });
  };
  const updateLecturaRespuesta = (idx: number, rIdx: number, value: string) => {
    setEditorData((prev) => {
      const items = [...(prev.lecturaItems || [])];
      const cur = items[idx] || { antes: "", despues: "", respuestas: Array(10).fill(""), correcta: "" };
      const respuestas = [...(cur.respuestas || Array(10).fill(""))];
      while (respuestas.length < 10) respuestas.push("");
      respuestas[rIdx] = value;
      items[idx] = { ...cur, respuestas };
      return { ...prev, lecturaItems: items };
    });
  };
  const addVisualPair = () => setEditorData((prev) => ({ ...prev, visualPairs: [...(prev.visualPairs || []), { imagen: "", imagenRespuesta: "" }] }));
  const removeVisualPair = (idx: number) => setEditorData((prev) => { const pairs = [...(prev.visualPairs || [])]; pairs.splice(idx, 1); return { ...prev, visualPairs: pairs }; });

  const addLecturaItem = () => setEditorData((prev) => ({ ...prev, lecturaItems: [...(prev.lecturaItems || []), { antes: "", despues: "", respuestas: Array(10).fill(""), correcta: "" }] }));
  const removeLecturaItem = (idx: number) => setEditorData((prev) => { const items = [...(prev.lecturaItems || [])]; items.splice(idx, 1); return { ...prev, lecturaItems: items }; });

  const addHseVf = () => setEditorData((prev) => ({ ...prev, lecturaHseVf: [...(prev.lecturaHseVf || []), { texto: "", correcta: true }] }));
  const removeHseVf = (idx: number) => setEditorData((prev) => { const rows = [...(prev.lecturaHseVf || [])]; rows.splice(idx, 1); return { ...prev, lecturaHseVf: rows }; });
  const addHseArr = () => setEditorData((prev) => ({ ...prev, lecturaHseArrastre: [...(prev.lecturaHseArrastre || []), { texto: "", correcta: "RIESGO" }] }));
  const removeHseArr = (idx: number) => setEditorData((prev) => { const rows = [...(prev.lecturaHseArrastre || [])]; rows.splice(idx, 1); return { ...prev, lecturaHseArrastre: rows }; });

  const addRecordemos = () => setEditorData((prev) => ({ ...prev, recordemosItems: [...(prev.recordemosItems || []), { concepto: "", descripcion: "" }] }));
  const removeRecordemos = (idx: number) => setEditorData((prev) => { const rows = [...(prev.recordemosItems || [])]; rows.splice(idx, 1); return { ...prev, recordemosItems: rows }; });

  const addSocialCaso = () => setEditorData((prev) => ({ ...prev, socialCasos: [...(prev.socialCasos || []), { caso: "", opcionA: "", opcionB: "", opcionC: "", correcta: "a", explicacion: "" }] }));
  const removeSocialCaso = (idx: number) => setEditorData((prev) => { const rows = [...(prev.socialCasos || [])]; rows.splice(idx, 1); return { ...prev, socialCasos: rows }; });

  const addEvalPregunta = () => setEditorData((prev) => ({ ...prev, evaluacionItems: [...(prev.evaluacionItems || []), { pregunta: "", opcionA: "", opcionB: "", opcionC: "", opcionD: "", correcta: "a" }] }));
  const removeEvalPregunta = (idx: number) => setEditorData((prev) => { const rows = [...(prev.evaluacionItems || [])]; rows.splice(idx, 1); return { ...prev, evaluacionItems: rows }; });

  /* ===== MENU ===== */

  const renderMenu = () => (
    <View style={styles.menuBox}>
      {(["panel", "edicion", "reporte"] as MenuOption[]).map((opt) => (
        <TouchableOpacity
          key={opt}
          style={[styles.menuBtn, menu === opt && styles.menuBtnActive]}
          onPress={() => {
            setMenu(opt);
            if (opt === "panel") { setSelectedIslaPanel(null); setSelectedNivelPanel(null); setDetalleNivel(null); setExpandedNiveles(new Set()); setDetalleCache(new Map()); }
            if (opt === "edicion") { setSelectedIslaEdit(null); setSelectedNivelEdit(null); }
          }}
        >
          <Text style={[styles.menuText, menu === opt && styles.menuTextActive]}>
            {opt === "panel" ? "PANEL" : opt === "edicion" ? "EDICION" : "REPORTE"}
          </Text>
        </TouchableOpacity>
      ))}
    </View>
  );

  /* ===== VISTA PANEL ===== */

  // Buscador de CC compartido (lista de islas y vista de isla); el usuario se mantiene al navegar.
  const buscadorCC = (
    <>
      <View style={styles.searchRow}>
        <Text style={styles.ccLabel}>CC:</Text>
        <TextInput
          style={styles.ccInput}
          placeholder="Numero de cedula"
          placeholderTextColor="#9CA3AF"
          value={searchCC}
          onChangeText={setSearchCC}
          onSubmitEditing={buscarUsuarioPorCC}
          returnKeyType="search"
          keyboardType="numeric"
        />
        <TouchableOpacity style={styles.searchBtn} onPress={buscarUsuarioPorCC}>
          <Text style={styles.searchBtnText}>Buscar</Text>
        </TouchableOpacity>
      </View>
      {selectedUser && (
        <View style={styles.userFoundBanner}>
          <Text style={styles.userFoundText}>{selectedUser}</Text>
        </View>
      )}
    </>
  );

  const renderPanel = () => {
    if (!selectedIslaPanel) {
      return (
        <View style={styles.box}>
          <Text style={styles.title}>Islas - Panel de resultados</Text>
          {buscadorCC}
          <ScrollView style={{ marginTop: sp(8) }}>
            {loadingIslas ? (
              <Text style={styles.loadingText}>Cargando islas...</Text>
            ) : (
              islas.map((isla) => (
                <TouchableOpacity
                  key={isla.id}
                  style={styles.islaRow}
                  onPress={() => {
                    // El usuario buscado se mantiene entre islas: solo se cargan sus % de esta isla.
                    setSelectedIslaPanel(isla);
                    setSelectedNivelPanel(null);
                    setExpandedNiveles(new Set());
                    setDetalleCache(new Map());
                    if (selectedUserObj) cargarPorcentajesUsuario(selectedUserObj.usuarioKey, isla.id);
                  }}
                >
                  <Text style={styles.islaRowText}>{isla.nombre}</Text>
                  <View style={styles.islaRowPlusBox}>
                    <Text style={styles.islaRowPlus}>+</Text>
                  </View>
                </TouchableOpacity>
              ))
            )}
          </ScrollView>
        </View>
      );
    }

    // Vista con niveles expandibles inline.
    // OJO: no usar selectedIslaPanel directo - es una copia tomada al hacer
    // click en la isla, y cargarPorcentajesUsuario actualiza el objeto vivo
    // en `islas`, no esa copia. Sin este lookup los porcentajes nunca se
    // reflejan aqui aunque la llamada al backend si haya traido el dato.
    const isla = islas.find((i) => i.id === selectedIslaPanel.id) ?? selectedIslaPanel;

    return (
      <View style={styles.box}>
        <TouchableOpacity
          style={styles.backButton}
          onPress={() => { setSelectedIslaPanel(null); setExpandedNiveles(new Set()); setDetalleCache(new Map()); }}
        >
          <Text style={styles.backText}>Volver</Text>
        </TouchableOpacity>

        <Text style={styles.title}>{isla?.nombre}</Text>

        {buscadorCC}

        {/* Lista de niveles con expand inline */}
        <ScrollView style={{ marginTop: sp(8), flex: 1 }} contentContainerStyle={{ paddingBottom: sp(20) }}>
          {isla?.niveles.map((nivel) => {
            const isExpanded = expandedNiveles.has(nivel.id);
            const cached = detalleCache.get(nivel.id);

            return (
              <View key={nivel.id}>
                <TouchableOpacity
                  style={styles.nivelRow}
                  onPress={() => cargarDetalleNivelInline(nivel)}
                  activeOpacity={0.7}
                >
                  <Text style={styles.nivelRowText}>{nivel.nombre}</Text>
                  <View style={styles.nivelExpandArea}>
                    {!isExpanded && (
                      <Text style={styles.nivelPercentText}>
                        {nivel.porcentaje != null ? `${nivel.porcentaje}%` : "--"}
                      </Text>
                    )}
                    <View style={styles.nivelPlusBox}>
                      <Text style={styles.nivelPlusText}>{isExpanded ? "-" : "+"}</Text>
                    </View>
                  </View>
                </TouchableOpacity>

                {/* Expanded detail inline */}
                {isExpanded && (
                  <View style={styles.expandedBox}>
                    {!selectedUserObj ? (
                      <Text style={styles.expandedMuted}>Busca un usuario primero</Text>
                    ) : !cached ? (
                      <Text style={styles.expandedMuted}>Cargando...</Text>
                    ) : (
                      <>
                        {/* Porcentaje banner */}
                        <View style={styles.expandedPctBanner}>
                          <Text style={styles.expandedPctLabel}>Porcentaje</Text>
                          <Text style={styles.expandedPctValue}>
                            {cached.puntaje != null ? `${cached.puntaje}%` : "Sin registro"}
                          </Text>
                        </View>

                        {/* Meta info */}
                        {cached.meta && filasResumenResultadoNivel(cached.meta).map((row) => (
                          <View key={row.k} style={styles.expandedMetaRow}>
                            <Text style={styles.expandedMetaLabel}>{row.label}</Text>
                            <Text style={styles.expandedMetaValue}>{row.value}</Text>
                          </View>
                        ))}

                        {/* Reintento: solo tiene sentido si ya hay un resultado guardado.
                            Una vez habilitado, el admin ya no puede cancelarlo tocando -
                            queda fijo hasta que el jugador lo consuma de verdad al
                            reintentar (eso es lo que lo apaga, ver consumirReintento en
                            el backend). Cuando esta apagado, el admin puede volver a
                            habilitarlo cuando quiera. */}
                        {cached.meta && (
                          cached.meta.reintentoHabilitado ? (
                            <View style={[styles.reintentoBtn, styles.reintentoBtnOn]}>
                              <Text style={styles.reintentoBtnText}>
                                Reintento habilitado - esperando a que el usuario lo intente
                              </Text>
                            </View>
                          ) : (
                            <TouchableOpacity
                              style={styles.reintentoBtn}
                              disabled={reintentoLoading === nivel.id}
                              onPress={() => toggleReintento(nivel, true)}
                            >
                              <Text style={styles.reintentoBtnText}>
                                {reintentoLoading === nivel.id ? "Actualizando..." : "Habilitar reintento"}
                              </Text>
                            </TouchableOpacity>
                          )
                        )}

                        {/* Isla completa al 100 % (se muestra aunque no haya jugado) */}
                        <TouchableOpacity
                          style={[styles.reintentoBtn, styles.isla100Btn]}
                          disabled={isla100Loading}
                          onPress={marcarIsla100}
                        >
                          <Text style={styles.reintentoBtnText}>
                            {isla100Loading ? "Guardando..." : "Marcar isla al 100 %"}
                          </Text>
                        </TouchableOpacity>

                        {/* Respuestas */}
                        {cached.preguntas.length > 0 ? (
                          <>
                            <Text style={styles.expandedSectionTitle}>Respuestas del participante</Text>
                            {cached.preguntas.map((p) => (
                              <View key={p.id} style={styles.expandedPreguntaRow}>
                                <View style={{ flex: 1 }}>
                                  <Text style={styles.expandedPreguntaQ}>{p.id}. {p.pregunta || "--"}</Text>
                                  <Text style={styles.expandedPreguntaA}>Resp: {p.respuesta || "--"}</Text>
                                  {!p.correcta && !!p.esperada && (
                                    <Text style={[styles.expandedPreguntaA, { color: "#16A34A" }]}>Correcta: {p.esperada}</Text>
                                  )}
                                </View>
                                <Text style={[styles.expandedCheckIcon, { color: p.correcta ? "#16A34A" : "#DC2626" }]}>
                                  {p.correcta ? "OK" : "X"}
                                </Text>
                              </View>
                            ))}
                          </>
                        ) : (
                          <Text style={styles.expandedMuted}>
                            No hay respuestas individuales registradas para este nivel.
                          </Text>
                        )}
                      </>
                    )}
                  </View>
                )}
              </View>
            );
          })}
        </ScrollView>
      </View>
    );
  };

  /* ===== VISTA EDICION ===== */

  const renderEdicion = () => {
    if (!selectedIslaEdit) {
      return (
        <View style={styles.box}>
          <Text style={styles.title}>Islas - Edicion de contenido</Text>
          <ScrollView style={{ marginTop: sp(8) }}>
            {loadingIslas ? (
              <Text style={styles.loadingText}>Cargando islas...</Text>
            ) : (
              islas.map((isla) => (
                <TouchableOpacity
                  key={isla.id}
                  style={styles.islaRow}
                  onPress={() => { setSelectedIslaEdit(isla); setSelectedNivelEdit(null); }}
                >
                  <Text style={styles.islaRowText}>{isla.nombre}</Text>
                  <View style={styles.islaRowPlusBox}>
                    <Text style={styles.islaRowPlus}>+</Text>
                  </View>
                </TouchableOpacity>
              ))
            )}
          </ScrollView>
        </View>
      );
    }

    if (!selectedNivelEdit) {
      const isla = selectedIslaEdit;
      return (
        <View style={styles.box}>
          <TouchableOpacity style={styles.backButton} onPress={() => setSelectedIslaEdit(null)}>
            <Text style={styles.backText}>Volver</Text>
          </TouchableOpacity>
          <Text style={styles.title}>{isla?.nombre}</Text>
          <ScrollView style={{ marginTop: sp(8) }}>
            {isla?.niveles.map((nivel) => (
              <TouchableOpacity
                key={nivel.id}
                style={styles.nivelRow}
                onPress={async () => { setSelectedNivelEdit(nivel); await cargarEditorNivel(nivel); }}
              >
                <Text style={styles.nivelRowText}>{nivel.nombre}</Text>
                <Text style={styles.editIconText}>Editar</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
      );
    }

    // Editor del nivel
    const nivel = selectedNivelEdit;

    return (
      <View style={styles.box}>
        <TouchableOpacity
          style={styles.backButton}
          onPress={() => { setSelectedNivelEdit(null); setEditorKind("generico"); setEditorData(emptyEditorData()); }}
        >
          <Text style={styles.backText}>Volver</Text>
        </TouchableOpacity>

        <Text style={styles.title}>Editar: {nivel?.nombre}</Text>
        {editorKind !== "generico" && <Text style={styles.editorKindTag}>Tipo: {editorKind}</Text>}

        <ScrollView
          style={{ marginTop: sp(8), alignSelf: "stretch", flex: 1 }}
          contentContainerStyle={{ paddingBottom: sp(160) }}
          showsVerticalScrollIndicator
        >
          {loadingEditor && <Text style={styles.loadingText}>Cargando contenido...</Text>}

          {/* Titulo y descripcion siempre visibles */}
          <Text style={styles.editLabel}>TITULO</Text>
          <TextInput style={styles.editInput} value={editorData.titulo} onChangeText={(txt) => setEditorData((prev) => ({ ...prev, titulo: txt }))} />

          <Text style={styles.editLabel}>DESCRIPCION</Text>
          <TextInput style={[styles.editInput, { height: sp(80) }]} multiline value={editorData.descripcion} onChangeText={(txt) => setEditorData((prev) => ({ ...prev, descripcion: txt }))} />

          {/* ===== VISUAL ===== */}
          {editorKind === "visual" && (
            <>
              <View style={styles.editorSectionHeader}>
                <Text style={styles.editLabel}>PARES DE IMAGENES (Imagen + Respuesta)</Text>
                <TouchableOpacity style={styles.addBtn} onPress={addVisualPair}>
                  <Text style={styles.addBtnText}>+ Anadir</Text>
                </TouchableOpacity>
              </View>
              {(editorData.visualPairs || []).length === 0 ? (
                <Text style={styles.loadingText}>No hay pares cargados en la BD.</Text>
              ) : (
                (editorData.visualPairs || []).map((pair, idx) => (
                  <View key={String(pair.id ?? idx)} style={[styles.visualRow, { flexDirection: "column" }]}>
                    <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                      <View style={styles.visualCol}>
                        <Text style={styles.visualLabel}>Imagen</Text>
                        <TouchableOpacity style={styles.visualImgBox} onPress={() => reemplazarImagenVisual(idx, "imagen")}>
                          {pair.imagen ? <Image source={{ uri: pair.imagen }} style={styles.visualPreview} resizeMode="cover" /> : <Text style={styles.visualPlaceholder}>Toca para agregar</Text>}
                        </TouchableOpacity>
                      </View>
                      <View style={styles.visualCol}>
                        <Text style={styles.visualLabel}>Respuesta</Text>
                        <TouchableOpacity style={styles.visualImgBox} onPress={() => reemplazarImagenVisual(idx, "imagenRespuesta")}>
                          {pair.imagenRespuesta ? <Image source={{ uri: pair.imagenRespuesta }} style={styles.visualPreview} resizeMode="cover" /> : <Text style={styles.visualPlaceholder}>Toca para agregar</Text>}
                        </TouchableOpacity>
                      </View>
                    </View>
                    <TouchableOpacity onPress={() => removeVisualPair(idx)} style={{ alignSelf: "flex-end", marginTop: sp(8) }}>
                      <Text style={styles.linkDanger}>Eliminar</Text>
                    </TouchableOpacity>
                  </View>
                ))
              )}
            </>
          )}

          {/* ===== LECTURA (completar parrafo - isla 1 y 3) ===== */}
          {editorKind === "lectura" && (
            <>
              <View style={styles.editorSectionHeader}>
                <Text style={styles.editLabel}>LECTURA - Completar parrafo</Text>
                <TouchableOpacity style={styles.addBtn} onPress={addLecturaItem}>
                  <Text style={styles.addBtnText}>+ Anadir</Text>
                </TouchableOpacity>
              </View>
              {(editorData.lecturaItems || []).length === 0 ? (
                <Text style={styles.loadingText}>No hay items de lectura.</Text>
              ) : (
                (editorData.lecturaItems || []).map((it, idx) => (
                  <View key={String(it.id ?? idx)} style={styles.editorCard}>
                    <View style={styles.editorCardHeader}>
                      <Text style={styles.editorCardTitle}>Item #{idx + 1}</Text>
                      <TouchableOpacity onPress={() => removeLecturaItem(idx)}>
                        <Text style={styles.linkDanger}>Eliminar</Text>
                      </TouchableOpacity>
                    </View>
                    <Text style={styles.editLabelSm}>ANTES</Text>
                    <TextInput style={[styles.editInput, { height: sp(70) }]} multiline value={it.antes} onChangeText={(txt) => updateLecturaItem(idx, { antes: txt })} />
                    <Text style={styles.editLabelSm}>DESPUES</Text>
                    <TextInput style={[styles.editInput, { height: sp(70) }]} multiline value={it.despues} onChangeText={(txt) => updateLecturaItem(idx, { despues: txt })} />
                    <Text style={styles.editLabelSm}>RESPUESTAS (1-10)</Text>
                    {(it.respuestas || Array(10).fill("")).slice(0, 10).map((r, rIdx) => (
                      <TextInput key={rIdx} style={styles.editInput} value={String(r ?? "")} onChangeText={(txt) => updateLecturaRespuesta(idx, rIdx, txt)} placeholder={`Respuesta ${rIdx + 1}`} placeholderTextColor="#9CA3AF" />
                    ))}
                    <Text style={styles.editLabelSm}>CORRECTA</Text>
                    <TextInput style={styles.editInput} value={it.correcta} onChangeText={(txt) => updateLecturaItem(idx, { correcta: txt })} placeholder="Texto correcto" placeholderTextColor="#9CA3AF" />
                    <Text style={styles.previewText}>Vista: {it.antes || "..."} [{it.correcta || "____"}] {it.despues || "..."}</Text>
                  </View>
                ))
              )}
            </>
          )}

          {/* ===== LECTURA HSE (V/F + Riesgo/Peligro - isla 2) ===== */}
          {editorKind === "lecturaHse" && (
            <>
              <Text style={styles.editLabel}>LECTURA HSE - Verdadero/Falso y Riesgo/Peligro</Text>

              <View style={styles.editorSectionHeader}>
                <Text style={styles.editLabelSm}>Enunciados V/F</Text>
                <TouchableOpacity style={styles.addBtn} onPress={addHseVf}>
                  <Text style={styles.addBtnText}>+ Anadir</Text>
                </TouchableOpacity>
              </View>
              {(editorData.lecturaHseVf || []).map((row, idx) => (
                <View key={`vf-${idx}`} style={styles.editorCard}>
                  <View style={styles.editorCardHeader}>
                    <Text style={styles.editorCardTitle}>V/F #{idx + 1}</Text>
                    <TouchableOpacity onPress={() => removeHseVf(idx)}>
                      <Text style={styles.linkDanger}>Eliminar</Text>
                    </TouchableOpacity>
                  </View>
                  <TextInput
                    style={[styles.editInput, { height: sp(72) }]} multiline placeholder="Enunciado" placeholderTextColor="#9CA3AF"
                    value={row.texto}
                    onChangeText={(txt) => { const rows = [...(editorData.lecturaHseVf || [])]; rows[idx] = { ...rows[idx], texto: txt }; setEditorData((p) => ({ ...p, lecturaHseVf: rows })); }}
                  />
                  <Text style={styles.editLabelSm}>Respuesta correcta</Text>
                  <View style={styles.choiceRow}>
                    {(["Verdadero", "Falso"] as const).map((label, i) => (
                      <TouchableOpacity
                        key={label}
                        style={[styles.choiceChip, row.correcta === (i === 0) && styles.choiceChipOn]}
                        onPress={() => { const rows = [...(editorData.lecturaHseVf || [])]; rows[idx] = { ...rows[idx], correcta: i === 0 }; setEditorData((p) => ({ ...p, lecturaHseVf: rows })); }}
                      >
                        <Text style={[styles.choiceChipText, row.correcta === (i === 0) && styles.choiceChipTextOn]}>{label}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>
              ))}

              <View style={styles.editorSectionHeader}>
                <Text style={styles.editLabelSm}>Frases (RIESGO / PELIGRO)</Text>
                <TouchableOpacity style={styles.addBtn} onPress={addHseArr}>
                  <Text style={styles.addBtnText}>+ Anadir</Text>
                </TouchableOpacity>
              </View>
              {(editorData.lecturaHseArrastre || []).map((row, idx) => (
                <View key={`arr-${idx}`} style={styles.editorCard}>
                  <View style={styles.editorCardHeader}>
                    <Text style={styles.editorCardTitle}>Frase #{idx + 1}</Text>
                    <TouchableOpacity onPress={() => removeHseArr(idx)}>
                      <Text style={styles.linkDanger}>Eliminar</Text>
                    </TouchableOpacity>
                  </View>
                  <TextInput
                    style={[styles.editInput, { height: sp(72) }]} multiline placeholder="Texto de la frase" placeholderTextColor="#9CA3AF"
                    value={row.texto}
                    onChangeText={(txt) => { const rows = [...(editorData.lecturaHseArrastre || [])]; rows[idx] = { ...rows[idx], texto: txt }; setEditorData((p) => ({ ...p, lecturaHseArrastre: rows })); }}
                  />
                  <Text style={styles.editLabelSm}>Concepto correcto</Text>
                  <View style={styles.choiceRow}>
                    {(["RIESGO", "PELIGRO"] as const).map((label) => (
                      <TouchableOpacity
                        key={label}
                        style={[styles.choiceChip, row.correcta === label && styles.choiceChipOn]}
                        onPress={() => { const rows = [...(editorData.lecturaHseArrastre || [])]; rows[idx] = { ...rows[idx], correcta: label }; setEditorData((p) => ({ ...p, lecturaHseArrastre: rows })); }}
                      >
                        <Text style={[styles.choiceChipText, row.correcta === label && styles.choiceChipTextOn]}>{label}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>
              ))}
            </>
          )}

          {/* ===== RECORDEMOS (concepto + descripcion) ===== */}
          {editorKind === "recordemos" && (
            <>
              <View style={styles.editorSectionHeader}>
                <Text style={styles.editLabel}>RECORDEMOS - Concepto y Descripcion</Text>
                <TouchableOpacity style={styles.addBtn} onPress={addRecordemos}>
                  <Text style={styles.addBtnText}>+ Anadir</Text>
                </TouchableOpacity>
              </View>
              {(editorData.recordemosItems || []).map((it, idx) => (
                <View key={`rec-${idx}`} style={styles.editorCard}>
                  <View style={styles.editorCardHeader}>
                    <Text style={styles.editorCardTitle}>Termino #{idx + 1}</Text>
                    <TouchableOpacity onPress={() => removeRecordemos(idx)}>
                      <Text style={styles.linkDanger}>Eliminar</Text>
                    </TouchableOpacity>
                  </View>
                  <Text style={styles.editLabelSm}>CONCEPTO</Text>
                  <TextInput style={styles.editInput} value={it.concepto} onChangeText={(txt) => { const rows = [...(editorData.recordemosItems || [])]; rows[idx] = { ...rows[idx], concepto: txt }; setEditorData((p) => ({ ...p, recordemosItems: rows })); }} />
                  <Text style={styles.editLabelSm}>DESCRIPCION</Text>
                  <TextInput style={[styles.editInput, { height: sp(80) }]} multiline value={it.descripcion} onChangeText={(txt) => { const rows = [...(editorData.recordemosItems || [])]; rows[idx] = { ...rows[idx], descripcion: txt }; setEditorData((p) => ({ ...p, recordemosItems: rows })); }} />
                </View>
              ))}
            </>
          )}

          {/* ===== SOCIAL (caso + 3 opciones + correcta) ===== */}
          {editorKind === "social" && (
            <>
              <View style={styles.editorSectionHeader}>
                <Text style={styles.editLabel}>SOCIAL - Casos y opciones A/B/C</Text>
                <TouchableOpacity style={styles.addBtn} onPress={addSocialCaso}>
                  <Text style={styles.addBtnText}>+ Anadir</Text>
                </TouchableOpacity>
              </View>
              {(editorData.socialCasos || []).map((c, idx) => (
                <View key={`soc-${idx}`} style={styles.editorCard}>
                  <View style={styles.editorCardHeader}>
                    <Text style={styles.editorCardTitle}>Caso #{idx + 1}</Text>
                    <TouchableOpacity onPress={() => removeSocialCaso(idx)}>
                      <Text style={styles.linkDanger}>Eliminar</Text>
                    </TouchableOpacity>
                  </View>
                  <Text style={styles.editLabelSm}>CASO / SITUACION</Text>
                  <TextInput style={[styles.editInput, { height: sp(72) }]} multiline value={c.caso} onChangeText={(txt) => { const rows = [...(editorData.socialCasos || [])]; rows[idx] = { ...rows[idx], caso: txt }; setEditorData((p) => ({ ...p, socialCasos: rows })); }} />
                  {(["opcionA", "opcionB", "opcionC"] as const).map((campo, j) => (
                    <React.Fragment key={campo}>
                      <Text style={styles.editLabelSm}>OPCION {String.fromCharCode(65 + j)}</Text>
                      <TextInput style={styles.editInput} value={c[campo]} onChangeText={(txt) => { const rows = [...(editorData.socialCasos || [])]; rows[idx] = { ...rows[idx], [campo]: txt }; setEditorData((p) => ({ ...p, socialCasos: rows })); }} />
                    </React.Fragment>
                  ))}
                  <Text style={styles.editLabelSm}>CORRECTA</Text>
                  <View style={styles.choiceRow}>
                    {(["a", "b", "c"] as const).map((letter) => (
                      <TouchableOpacity key={letter} style={[styles.choiceChip, c.correcta === letter && styles.choiceChipOn]} onPress={() => { const rows = [...(editorData.socialCasos || [])]; rows[idx] = { ...rows[idx], correcta: letter }; setEditorData((p) => ({ ...p, socialCasos: rows })); }}>
                        <Text style={[styles.choiceChipText, c.correcta === letter && styles.choiceChipTextOn]}>{letter.toUpperCase()}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                  <Text style={styles.editLabelSm}>EXPLICACION (opcional)</Text>
                  <TextInput style={[styles.editInput, { height: sp(64) }]} multiline value={c.explicacion} onChangeText={(txt) => { const rows = [...(editorData.socialCasos || [])]; rows[idx] = { ...rows[idx], explicacion: txt }; setEditorData((p) => ({ ...p, socialCasos: rows })); }} />
                </View>
              ))}
            </>
          )}

          {/* ===== EVALUACION FINAL (pregunta + 4 opciones + correcta) ===== */}
          {editorKind === "evaluacion" && (
            <>
              <View style={styles.editorSectionHeader}>
                <Text style={styles.editLabel}>EVALUACION FINAL - Preguntas A/B/C/D</Text>
                <TouchableOpacity style={styles.addBtn} onPress={addEvalPregunta}>
                  <Text style={styles.addBtnText}>+ Anadir</Text>
                </TouchableOpacity>
              </View>
              {(editorData.evaluacionItems || []).map((q, idx) => (
                <View key={`ev-${idx}`} style={styles.editorCard}>
                  <View style={styles.editorCardHeader}>
                    <Text style={styles.editorCardTitle}>Pregunta #{idx + 1}</Text>
                    <TouchableOpacity onPress={() => removeEvalPregunta(idx)}>
                      <Text style={styles.linkDanger}>Eliminar</Text>
                    </TouchableOpacity>
                  </View>
                  <Text style={styles.editLabelSm}>PREGUNTA</Text>
                  <TextInput style={[styles.editInput, { height: sp(72) }]} multiline value={q.pregunta} onChangeText={(txt) => { const rows = [...(editorData.evaluacionItems || [])]; rows[idx] = { ...rows[idx], pregunta: txt }; setEditorData((p) => ({ ...p, evaluacionItems: rows })); }} />
                  {(["opcionA", "opcionB", "opcionC", "opcionD"] as const).map((campo, j) => (
                    <React.Fragment key={campo}>
                      <Text style={styles.editLabelSm}>OPCION {String.fromCharCode(65 + j)}</Text>
                      <TextInput style={styles.editInput} value={q[campo]} onChangeText={(txt) => { const rows = [...(editorData.evaluacionItems || [])]; rows[idx] = { ...rows[idx], [campo]: txt }; setEditorData((p) => ({ ...p, evaluacionItems: rows })); }} />
                    </React.Fragment>
                  ))}
                  <Text style={styles.editLabelSm}>CORRECTA</Text>
                  <View style={styles.choiceRow}>
                    {(["a", "b", "c", "d"] as const).map((letter) => (
                      <TouchableOpacity key={letter} style={[styles.choiceChip, q.correcta === letter && styles.choiceChipOn]} onPress={() => { const rows = [...(editorData.evaluacionItems || [])]; rows[idx] = { ...rows[idx], correcta: letter }; setEditorData((p) => ({ ...p, evaluacionItems: rows })); }}>
                        <Text style={[styles.choiceChipText, q.correcta === letter && styles.choiceChipTextOn]}>{letter.toUpperCase()}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>
              ))}
            </>
          )}

          {/* ===== GENERICO ===== */}
          {editorKind === "generico" && !loadingEditor && (
            <View style={styles.editorCard}>
              <Text style={styles.expandedMuted}>
                Este nivel no tiene un tipo reconocido (visual, lectura, recordemos, social o evaluacion).{"\n"}
                Verifica que en la base de datos el campo NIVELES_NOMBRE contenga alguna de esas palabras clave.
              </Text>
            </View>
          )}

          {/* Botones guardar / restaurar */}
          <View style={styles.editButtonsRow}>
            <TouchableOpacity style={styles.restoreButton} onPress={restaurarEditorNivel}>
              <Text style={styles.restoreText}>Restaurar</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.saveButton} onPress={guardarEditorNivel}>
              <Text style={styles.saveText}>Guardar cambios</Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      </View>
    );
  };

  /* ===== VISTA REPORTE ===== */

  const colorPuntaje = (v: number | null) =>
    v == null ? "#9CA3AF" : v >= 70 ? "#16A34A" : v >= 40 ? "#D97706" : "#DC2626";

  const renderBarraPromedio = (valor: number | null) => (
    <View style={styles.reporteProgressBar}>
      <View style={[styles.reporteProgressFill, { width: `${Math.min(valor ?? 0, 100)}%` }]} />
      <Text style={styles.reporteProgressText}>{valor != null ? `${valor}%` : "--"}</Text>
    </View>
  );

  // Tres filtros separados; en un grupo el de onboarding no aplica.
  const renderFiltros = (conOnb: boolean) => (
    <View style={styles.filtrosBox}>
      <View style={styles.filtrosRow}>
        <View style={styles.filtroCol}>
          <Text style={styles.filtroLabel}>Nombre</Text>
          <TextInput
            style={styles.filtroInput}
            placeholder="Ej: Maria"
            placeholderTextColor="#9CA3AF"
            value={filtroNombre}
            onChangeText={setFiltroNombre}
          />
        </View>
        <View style={styles.filtroCol}>
          <Text style={styles.filtroLabel}>Cedula</Text>
          <TextInput
            style={styles.filtroInput}
            placeholder="Solo numeros"
            placeholderTextColor="#9CA3AF"
            keyboardType="number-pad"
            value={filtroCedula}
            onChangeText={setFiltroCedula}
          />
        </View>
        {conOnb && (
          <View style={styles.filtroCol}>
            <Text style={styles.filtroLabel}># Onboarding</Text>
            <TextInput
              style={styles.filtroInput}
              placeholder="Ej: 1"
              placeholderTextColor="#9CA3AF"
              keyboardType="number-pad"
              value={filtroOnb}
              onChangeText={setFiltroOnb}
            />
          </View>
        )}
        <TouchableOpacity style={[styles.filtroLimpiar, !hayFiltros && { opacity: 0.4 }]} onPress={limpiarFiltros} disabled={!hayFiltros}>
          <Text style={styles.filtroLimpiarText}>Limpiar</Text>
        </TouchableOpacity>
      </View>
    </View>
  );

  const renderFilaCohorte = (c: ReporteCohorte) => (
    <TouchableOpacity
      key={`co-${c.numeroOnboarding}`}
      style={styles.islaRow}
      onPress={() => { setSelectedOnboardingReporte(c.numeroOnboarding); limpiarFiltros(); }}
    >
      <View style={{ flex: 1 }}>
        <Text style={styles.islaRowText}>Onboarding #{c.numeroOnboarding}</Text>
        <Text style={styles.reporteCardLine}>
          {c.participantes} participante{c.participantes === 1 ? "" : "s"} · promedio {c.promedioAvance != null ? `${c.promedioAvance}%` : "--"}
        </Text>
      </View>
      <View style={styles.islaRowPlusBox}>
        <Text style={styles.islaRowPlus}>+</Text>
      </View>
    </TouchableOpacity>
  );

  // El onboarding que coincide con el filtro "# Onboarding" (numero exacto).
  const cohortesFiltradas = filtroOnb.replace(/\D/g, "")
    ? (reporteCompleto?.cohortes || []).filter((c) => String(c.numeroOnboarding) === filtroOnb.replace(/\D/g, ""))
    : [];

  const renderFilaParticipante = (p: ReporteParticipanteFila, mostrarOnb: boolean) => {
    const { completados, total } = nivelesCompletados(p);
    return (
      <TouchableOpacity key={`bp-${p.usuarioKey}`} style={styles.islaRow} onPress={() => setSelectedParticipanteReporte(p.usuarioKey)}>
        <View style={{ flex: 1 }}>
          <Text style={styles.islaRowText}>{p.nombre}</Text>
          <Text style={styles.reporteCardLine}>
            Cedula: {p.cedula}{mostrarOnb ? ` · Onboarding #${p.numeroOnboarding}` : ""} · Niveles: {completados}/{total}
          </Text>
        </View>
        <Text style={[styles.filaPromedio, { color: colorPuntaje(p.promedioGeneral) }]}>
          {p.promedioGeneral != null ? `${p.promedioGeneral}%` : "--"}
        </Text>
        <View style={styles.islaRowPlusBox}>
          <Text style={styles.islaRowPlus}>+</Text>
        </View>
      </TouchableOpacity>
    );
  };

  const renderReporte = () => {
    // Reporte individual: un participante, con todas sus islas y niveles.
    if (participanteReporte) {
      const p = participanteReporte;
      const { completados, total } = nivelesCompletados(p);
      return (
        <View style={[styles.box, { maxHeight: "94%" }]}>
          <TouchableOpacity style={styles.backButton} onPress={() => setSelectedParticipanteReporte(null)}>
            <Text style={styles.backText}>Volver</Text>
          </TouchableOpacity>

          <Text style={styles.title}>{p.nombre}</Text>
          <Text style={styles.reporteSub}>Cedula: {p.cedula} · Onboarding #{p.numeroOnboarding}</Text>

          <View style={styles.reporteActionsRow}>
            <TouchableOpacity style={styles.reporteBtnSecondary} onPress={cargarReporteCompleto} disabled={loadingReporte}>
              <Text style={styles.reporteBtnSecondaryText}>{loadingReporte ? "Actualizando..." : "Actualizar datos"}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.reporteBtnPrimary, exportandoPdf && { opacity: 0.45 }]}
              onPress={() => exportarReporteUsuarioPdf(false)}
              disabled={exportandoPdf}
            >
              <Text style={styles.reporteBtnPrimaryText}>{exportandoPdf ? "Generando PDF..." : "Descargar reporte general"}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.reporteBtnPrimary, { marginLeft: sp(10) }, exportandoPdf && { opacity: 0.45 }]}
              onPress={() => exportarReporteUsuarioPdf(true)}
              disabled={exportandoPdf}
            >
              <Text style={styles.reporteBtnPrimaryText}>Descargar reporte evaluacion final</Text>
            </TouchableOpacity>
          </View>

          <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: sp(24) }} showsVerticalScrollIndicator>
            <View style={styles.reporteCard}>
              <Text style={styles.reporteCardStrong}>Avance general</Text>
              <Text style={styles.reporteCardLine}>Niveles completados: {completados}/{total}</Text>
              {renderBarraPromedio(p.promedioGeneral)}
            </View>

            {(p.porIsla || []).map((isla) => (
              <View key={`ui-${p.usuarioKey}-${isla.islaKey}`} style={styles.reporteCard}>
                <Text style={styles.reporteIslaTitle}>
                  {isla.islaNombre} · promedio {isla.promedio != null ? `${isla.promedio}%` : "--"}
                </Text>
                <View style={styles.nivelesGrid}>
                  {(isla.niveles || []).map((nv) => (
                    <View key={`n-${nv.nivelKey}`} style={[styles.nivelChip, { borderColor: colorPuntaje(nv.puntaje) }]}>
                      <Text style={styles.nivelChipNombre}>{nv.nivelNombre}</Text>
                      <Text style={[styles.nivelChipPuntaje, { color: colorPuntaje(nv.puntaje) }]}>
                        {nv.puntaje != null ? `${nv.puntaje}%` : "--"}
                      </Text>
                    </View>
                  ))}
                </View>
              </View>
            ))}

            {reporteCompleto?.generado && (
              <Text style={styles.reporteFoot}>Datos al {fechaBogota(reporteCompleto.generado)} (hora de Bogotá)</Text>
            )}
          </ScrollView>
        </View>
      );
    }

    // Paso 1: lista de onboardings, o de participantes si hay filtros activos.
    if (selectedOnboardingReporte == null) {
      return (
        <View style={styles.box}>
          <Text style={styles.title}>Reportes</Text>
          <Text style={styles.reporteSub}>
            Elige un onboarding, o filtra por nombre, cedula y numero de onboarding para ver a una persona.
          </Text>

          <View style={styles.reporteActionsRow}>
            <TouchableOpacity style={styles.reporteBtnSecondary} onPress={cargarReporteCompleto} disabled={loadingReporte}>
              <Text style={styles.reporteBtnSecondaryText}>{loadingReporte ? "Actualizando..." : "Actualizar datos"}</Text>
            </TouchableOpacity>
          </View>

          {renderFiltros(true)}

          {loadingReporte && !reporteCompleto ? (
            <Text style={styles.loadingText}>Cargando reporte...</Text>
          ) : !reporteCompleto || (reporteCompleto.cohortes || []).length === 0 ? (
            <Text style={styles.loadingText}>No hay datos. Comprueba la API y la base de datos.</Text>
          ) : hayFiltros ? (
            <ScrollView style={{ marginTop: sp(8) }}>
              {/* Con el filtro de onboarding, primero el grupo (para entrar y descargar su PDF) y luego sus personas */}
              {cohortesFiltradas.length > 0 && (
                <>
                  <Text style={styles.reporteSectionTitle}>Onboarding</Text>
                  {cohortesFiltradas.map(renderFilaCohorte)}
                  <Text style={styles.reporteSectionTitle}>Personas</Text>
                </>
              )}
              <Text style={styles.reporteCardLine}>
                {participantesFiltrados.length} resultado{participantesFiltrados.length === 1 ? "" : "s"}
              </Text>
              {participantesFiltrados.length === 0 ? (
                <Text style={styles.loadingText}>Sin coincidencias.</Text>
              ) : (
                participantesFiltrados.map((p) => renderFilaParticipante(p, true))
              )}
            </ScrollView>
          ) : (
            <ScrollView style={{ marginTop: sp(8) }}>
              {reporteCompleto.cohortes.map(renderFilaCohorte)}
            </ScrollView>
          )}
        </View>
      );
    }

    // Paso 2: un onboarding. Lista de sus participantes (filtrable) y PDF del grupo.
    const d = reporteFiltrado;

    return (
      <View style={[styles.box, { maxHeight: "94%" }]}>
        <TouchableOpacity
          style={styles.backButton}
          onPress={() => { setSelectedOnboardingReporte(null); limpiarFiltros(); }}
        >
          <Text style={styles.backText}>Volver</Text>
        </TouchableOpacity>

        <Text style={styles.title}>Onboarding #{selectedOnboardingReporte}</Text>
        <Text style={styles.reporteSub}>
          Toca a una persona para ver su reporte individual. Los porcentajes usan el ultimo intento registrado por nivel.
        </Text>

        <View style={styles.reporteActionsRow}>
          <TouchableOpacity style={styles.reporteBtnSecondary} onPress={cargarReporteCompleto} disabled={loadingReporte}>
            <Text style={styles.reporteBtnSecondaryText}>{loadingReporte ? "Actualizando..." : "Actualizar datos"}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.reporteBtnPrimary, (!d || exportandoPdf) && { opacity: 0.45 }]}
            onPress={() => exportarReportePdf(false)}
            disabled={!d || exportandoPdf}
          >
            <Text style={styles.reporteBtnPrimaryText}>{exportandoPdf ? "Generando PDF..." : "Descargar reporte general"}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.reporteBtnPrimary, { marginLeft: sp(10) }, (!d || exportandoPdf) && { opacity: 0.45 }]}
            onPress={() => exportarReportePdf(true)}
            disabled={!d || exportandoPdf}
          >
            <Text style={styles.reporteBtnPrimaryText}>Descargar reporte evaluacion final</Text>
          </TouchableOpacity>
        </View>

        {!d ? (
          <Text style={styles.loadingText}>Este onboarding ya no tiene datos - actualiza o vuelve a la lista.</Text>
        ) : (
          <ScrollView style={{ flex: 1, marginTop: sp(4) }} contentContainerStyle={{ paddingBottom: sp(24) }} showsVerticalScrollIndicator>
            {(d.cohortes || []).map((c) => (
              <View key={`co-${c.numeroOnboarding}`} style={styles.reporteCard}>
                <Text style={styles.reporteCardStrong}>Participantes: {c.participantes}</Text>
                <Text style={styles.reporteCardLine}>Promedio de avance del grupo:</Text>
                {renderBarraPromedio(c.promedioAvance)}
              </View>
            ))}

            <View style={styles.reporteCard}>
              <Text style={styles.reporteCardStrong}>Abrir islas fuera de orden</Text>
              <Text style={styles.reporteCardLine}>
                Las islas marcadas quedan abiertas para todo este onboarding (también para quien se registre después), aunque no hayan terminado las anteriores. No cambia ningún puntaje.
              </Text>
              {islasExtraEstado === "cargando" ? (
                <Text style={styles.loadingText}>Cargando...</Text>
              ) : islasExtraEstado === "error" ? (
                <Text style={styles.loadingText}>No disponible: falta actualizar el servidor.</Text>
              ) : (
                <>
                  <View style={styles.islaExtraRow}>
                    {NOMBRES_ISLAS.map((nombre, idx) => {
                      const id = idx + 2;
                      const on = islasExtra.includes(id);
                      return (
                        <TouchableOpacity
                          key={`ie-${id}`}
                          style={[styles.islaExtraChip, on && styles.islaExtraChipOn]}
                          onPress={() => setIslasExtra((prev) => (on ? prev.filter((x) => x !== id) : [...prev, id].sort((a, b) => a - b)))}
                        >
                          <Text style={[styles.islaExtraChipText, on && styles.islaExtraChipTextOn]}>{on ? "✓ " : ""}{id}. {nombre}</Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                  <TouchableOpacity
                    style={[styles.reporteBtnPrimary, { alignSelf: "flex-start", marginTop: sp(10) },
                      (islasExtraEstado === "guardando" || islasExtra.join() === islasExtraGuardadas.join()) && { opacity: 0.45 }]}
                    disabled={islasExtraEstado === "guardando" || islasExtra.join() === islasExtraGuardadas.join()}
                    onPress={guardarIslasExtra}
                  >
                    <Text style={styles.reporteBtnPrimaryText}>{islasExtraEstado === "guardando" ? "Guardando..." : "Guardar islas abiertas"}</Text>
                  </TouchableOpacity>
                </>
              )}
            </View>

            {renderFiltros(false)}

            <Text style={styles.reporteSectionTitle}>
              Participantes{hayFiltros ? ` (${participantesGrupo.length} de ${(d.participantes || []).length})` : ""}
            </Text>
            {(d.participantes || []).length === 0 ? (
              <Text style={styles.loadingText}>No hay usuarios registrados en este onboarding.</Text>
            ) : participantesGrupo.length === 0 ? (
              <Text style={styles.loadingText}>Sin coincidencias.</Text>
            ) : (
              participantesGrupo.map((p) => renderFilaParticipante(p, false))
            )}

            {d.generado && (
              <Text style={styles.reporteFoot}>Datos al {fechaBogota(d.generado)} (hora de Bogotá)</Text>
            )}
          </ScrollView>
        )}
      </View>
    );
  };

  /* ===== RENDER PRINCIPAL ===== */

  return (
    <ImageBackground source={fondo} style={styles.bg} resizeMode="cover">
      <View style={[styles.overlay, !showLogin && { justifyContent: "flex-start", paddingTop: sp(20) }]}>
        {showLogin ? (
          <View style={styles.loginBox}>
            <Text style={styles.loginTitle}>Panel Administrador</Text>
            <Text style={styles.loginLabel}>Usuario</Text>
            <TextInput style={styles.loginInput} value={adminUser} onChangeText={setAdminUser} placeholder="Ingresa el usuario" placeholderTextColor="#9CA3AF" />
            <Text style={styles.loginLabel}>Contrasena</Text>
            <TextInput style={styles.loginInput} secureTextEntry value={adminPass} onChangeText={setAdminPass} placeholder="Ingresa la contrasena" placeholderTextColor="#9CA3AF" />
            <TouchableOpacity style={styles.loginButton} onPress={validarAdmin}>
              <Text style={styles.loginButtonText}>Ingresar</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.volver} onPress={() => router.back()}>
              <Text style={styles.volverText}>Volver</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <>
            <TouchableOpacity style={styles.backLink} onPress={() => { cerrarSesionAdmin(); if (Platform.OS !== "web") router.back(); }}>
              <Text style={styles.backLinkText}>{Platform.OS === "web" ? "Cerrar sesión" : "← Volver"}</Text>
            </TouchableOpacity>
            {renderMenu()}
            {menu === "panel" && renderPanel()}
            {menu === "edicion" && renderEdicion()}
            {menu === "reporte" && renderReporte()}
          </>
        )}
      </View>
      <ToastView />
    </ImageBackground>
  );
}

/* ===== ESTILOS (todos escalados con sp() para consistencia en tablets) ===== */

const styles = StyleSheet.create({
  cargando: { flex: 1, justifyContent: "center", alignItems: "center", backgroundColor: "white" },
  bg: { flex: 1, width: "100%", height: "100%" },
  overlay: {
    flex: 1,
    padding: isPhone ? sp(12) : sp(16),
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.80)",
  },

  /* LOGIN */
  loginBox: {
    width: isPhone ? "95%" : "92%",
    maxWidth: isPhone ? screenWidth * 0.9 : sp(420),
    backgroundColor: "white",
    padding: isPhone ? sp(20) : sp(28),
    borderRadius: isPhone ? sp(12) : sp(16),
    borderWidth: 2,
    borderColor: "#0F1B4C",
    elevation: 4,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 8,
  },
  loginTitle: { fontFamily: "PlusJakartaSans-Bold", fontSize: isPhone ? sp(22) : sp(24), textAlign: "center", marginBottom: sp(14), color: "#0F1B4C" },
  loginLabel: { fontFamily: "PlusJakartaSans-Bold", fontSize: isPhone ? sp(14) : sp(16), marginTop: sp(10), color: "#0F1B4C" },
  loginInput: { fontFamily: "PlusJakartaSans-Regular", fontSize: isPhone ? sp(15) : sp(16), borderBottomWidth: 2, borderBottomColor: "#0F1B4C", paddingVertical: sp(8), color: "#111" },
  loginButton: { marginTop: sp(18), backgroundColor: "#0F1B4C", paddingVertical: isPhone ? sp(12) : sp(14), borderRadius: sp(10) },
  loginButtonText: { color: "white", fontFamily: "PlusJakartaSans-Bold", fontSize: isPhone ? sp(16) : sp(18), textAlign: "center" },
  volver: { marginTop: sp(12), alignSelf: "center", paddingVertical: sp(8), paddingHorizontal: sp(20), borderRadius: sp(8), borderWidth: 1, borderColor: "#0F1B4C" },
  volverText: { fontFamily: "PlusJakartaSans-Regular", fontSize: isPhone ? sp(13) : sp(15), color: "#0F1B4C" },

  /* "← Volver" arriba a la izquierda, como en "¿Cómo quieres ingresar?" (registration.tsx) */
  backLink: { alignSelf: "flex-start", marginBottom: sp(8) },
  backLinkText: { fontFamily: "PlusJakartaSans-Bold", fontSize: isPhone ? sp(16) : sp(18), color: "#0F1B4C" },

  /* MENU */
  menuBox: { flexDirection: "row", justifyContent: "center", marginBottom: sp(14) },
  menuBtn: {
    paddingVertical: sp(10),
    paddingHorizontal: sp(22),
    borderWidth: 2,
    borderColor: "#0F1B4C",
    borderRadius: sp(999),
    marginHorizontal: sp(6),
    backgroundColor: "white",
  },
  menuBtnActive: { backgroundColor: "#0F1B4C" },
  menuText: { fontFamily: "PlusJakartaSans-Bold", fontSize: sp(15), color: "#0F1B4C" },
  menuTextActive: { color: "white" },

  /* BOX PRINCIPAL */
  box: {
    width: isPhone ? "98%" : "96%",
    maxWidth: isPhone ? screenWidth * 0.95 : sp(620),
    backgroundColor: "white",
    padding: isPhone ? sp(14) : sp(18),
    borderRadius: isPhone ? sp(12) : sp(16),
    borderWidth: 2,
    borderColor: "#0F1B4C",
    maxHeight: "92%",
    flex: 1,
    elevation: 3,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 6,
  },
  title: { fontFamily: "PlusJakartaSans-Bold", fontSize: isPhone ? sp(18) : sp(20), color: "#0F1B4C", marginBottom: sp(6), textAlign: "center" },
  loadingText: { textAlign: "center", fontFamily: "PlusJakartaSans-Regular", fontSize: isPhone ? sp(13) : sp(14), color: "#6B7280", marginTop: sp(6) },

  /* BACK */
  backButton: { marginBottom: sp(8), paddingVertical: sp(6), paddingHorizontal: sp(12), backgroundColor: "#EEF2FF", borderRadius: sp(8), alignSelf: "flex-start" },
  backText: { fontFamily: "PlusJakartaSans-Bold", fontSize: sp(14), color: "#0F1B4C" },

  /* ISLA ROWS */
  islaRow: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 2,
    borderColor: "#0F1B4C",
    paddingHorizontal: sp(14),
    paddingVertical: sp(14),
    borderRadius: sp(12),
    marginBottom: sp(8),
    backgroundColor: "white",
  },
  islaRowText: { flex: 1, fontFamily: "PlusJakartaSans-Bold", fontSize: sp(16), color: "#111827" },
  islaRowPlusBox: {
    width: sp(44),
    height: sp(44),
    borderRadius: sp(22),
    backgroundColor: "#16A34A",
    alignItems: "center",
    justifyContent: "center",
  },
  islaRowPlus: { fontFamily: "PlusJakartaSans-Bold", fontSize: sp(28), color: "white", lineHeight: sp(32) },

  /* SEARCH */
  searchRow: { flexDirection: "row", alignItems: "center", marginTop: sp(8), marginBottom: sp(4) },
  ccLabel: { fontFamily: "PlusJakartaSans-Bold", fontSize: sp(15), color: "#111827", marginRight: sp(8) },
  ccInput: {
    flex: 1,
    fontFamily: "PlusJakartaSans-Regular",
    fontSize: sp(15),
    paddingVertical: sp(8),
    paddingHorizontal: sp(10),
    borderWidth: 1,
    borderColor: "#D1D5DB",
    borderRadius: sp(8),
    color: "#111",
  },
  searchBtn: {
    marginLeft: sp(8),
    backgroundColor: "#0F1B4C",
    paddingVertical: sp(10),
    paddingHorizontal: sp(18),
    borderRadius: sp(8),
  },
  searchBtnText: { fontFamily: "PlusJakartaSans-Bold", fontSize: sp(14), color: "white" },
  userFoundBanner: {
    marginTop: sp(8),
    backgroundColor: "#EEF2FF",
    paddingVertical: sp(8),
    paddingHorizontal: sp(12),
    borderRadius: sp(8),
    borderWidth: 1,
    borderColor: "#C7D2FE",
  },
  userFoundText: { fontFamily: "PlusJakartaSans-Bold", fontSize: sp(14), color: "#1E3A8A", textAlign: "center" },

  /* NIVEL ROWS (panel) */
  nivelRow: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 2,
    borderColor: "#D1D5DB",
    paddingHorizontal: sp(12),
    paddingVertical: sp(12),
    borderRadius: sp(10),
    marginBottom: sp(6),
    backgroundColor: "#FAFAFA",
  },
  nivelRowText: { flex: 1, fontFamily: "PlusJakartaSans-Regular", fontSize: sp(15), color: "#111827" },
  nivelExpandArea: { flexDirection: "row", alignItems: "center" },
  nivelPercentText: {
    fontFamily: "PlusJakartaSans-Bold",
    fontSize: sp(22),
    color: "#0F1B4C",
    marginRight: sp(10),
    minWidth: sp(60),
    textAlign: "right",
  },
  nivelPlusBox: {
    width: sp(52),
    height: sp(52),
    borderRadius: sp(26),
    backgroundColor: "#16A34A",
    alignItems: "center",
    justifyContent: "center",
  },
  nivelPlusText: { fontFamily: "PlusJakartaSans-Bold", fontSize: sp(32), color: "white", lineHeight: sp(36) },

  /* EXPANDED DETAIL */
  expandedBox: {
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: sp(10),
    padding: sp(12),
    marginBottom: sp(8),
    marginTop: sp(-4),
  },
  expandedMuted: { fontFamily: "PlusJakartaSans-Regular", fontSize: sp(13), color: "#6B7280", textAlign: "center", marginVertical: sp(8) },
  expandedPctBanner: {
    backgroundColor: "#EEF2FF",
    borderRadius: sp(10),
    paddingVertical: sp(10),
    paddingHorizontal: sp(12),
    borderWidth: 1,
    borderColor: "#C7D2FE",
    marginBottom: sp(10),
  },
  expandedPctLabel: { fontFamily: "PlusJakartaSans-Bold", fontSize: sp(13), color: "#3730A3", textAlign: "center" },
  expandedPctValue: { fontFamily: "PlusJakartaSans-Bold", fontSize: sp(22), color: "#0F1B4C", textAlign: "center", marginTop: sp(2) },
  expandedMetaRow: {
    borderWidth: 1,
    borderColor: "#E5E7EB",
    borderRadius: sp(8),
    paddingHorizontal: sp(10),
    paddingVertical: sp(6),
    marginBottom: sp(4),
    backgroundColor: "white",
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  expandedMetaLabel: { fontFamily: "PlusJakartaSans-Bold", fontSize: sp(12), color: "#374151" },
  expandedMetaValue: { fontFamily: "PlusJakartaSans-Regular", fontSize: sp(13), color: "#111827" },
  reintentoBtn: {
    backgroundColor: "#0F1B4C",
    borderRadius: sp(8),
    paddingVertical: sp(10),
    alignItems: "center",
    marginTop: sp(6),
    marginBottom: sp(4),
  },
  reintentoBtnOn: { backgroundColor: "#16A34A" },
  isla100Btn: { backgroundColor: "#035E6B" },
  reintentoBtnText: { fontFamily: "PlusJakartaSans-Bold", fontSize: sp(12), color: "#FFFFFF" },
  expandedSectionTitle: { fontFamily: "PlusJakartaSans-Bold", fontSize: sp(14), color: "#0F1B4C", marginTop: sp(10), marginBottom: sp(6) },
  expandedPreguntaRow: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderColor: "#E5E7EB",
    borderRadius: sp(6),
    paddingHorizontal: sp(10),
    paddingVertical: sp(6),
    marginBottom: sp(4),
    backgroundColor: "white",
  },
  expandedPreguntaQ: { fontFamily: "PlusJakartaSans-Bold", fontSize: sp(12), color: "#111827" },
  expandedPreguntaA: { fontFamily: "PlusJakartaSans-Regular", fontSize: sp(12), color: "#4B5563", marginTop: sp(2) },
  expandedCheckIcon: { fontFamily: "PlusJakartaSans-Bold", fontSize: sp(16), marginLeft: sp(8), minWidth: sp(24), textAlign: "center" },

  /* EDITOR */
  editLabel: { fontFamily: "PlusJakartaSans-Bold", fontSize: sp(15), marginTop: sp(12), color: "#111827" },
  editLabelSm: { fontFamily: "PlusJakartaSans-Bold", fontSize: sp(13), marginTop: sp(10), color: "#374151" },
  editInput: {
    borderWidth: 1.5,
    borderColor: "#D1D5DB",
    borderRadius: sp(8),
    paddingHorizontal: sp(10),
    paddingVertical: sp(8),
    marginTop: sp(4),
    fontFamily: "PlusJakartaSans-Regular",
    fontSize: sp(14),
    color: "#111",
    backgroundColor: "white",
  },
  editIconText: { fontFamily: "PlusJakartaSans-Bold", fontSize: sp(14), color: "#4338CA" },
  editorKindTag: { textAlign: "center", fontFamily: "PlusJakartaSans-Bold", fontSize: sp(13), color: "#4338CA", marginBottom: sp(6) },

  editorSectionHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: sp(10) },
  editorCard: {
    borderWidth: 1.5,
    borderColor: "#D1D5DB",
    borderRadius: sp(12),
    padding: sp(12),
    marginTop: sp(10),
    backgroundColor: "#FAFAFA",
  },
  editorCardHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: sp(6) },
  editorCardTitle: { fontFamily: "PlusJakartaSans-Bold", fontSize: sp(15), color: "#0F1B4C" },
  linkDanger: { color: "#DC2626", fontFamily: "PlusJakartaSans-Bold", fontSize: sp(14) },

  previewText: { marginTop: sp(10), fontFamily: "PlusJakartaSans-Regular", fontSize: sp(13), color: "#6B7280", fontStyle: "italic" },

  addBtn: { backgroundColor: "#16A34A", paddingVertical: sp(8), paddingHorizontal: sp(14), borderRadius: sp(10) },
  addBtnText: { color: "white", fontFamily: "PlusJakartaSans-Bold", fontSize: sp(13) },

  editButtonsRow: { flexDirection: "row", justifyContent: "space-between", marginTop: sp(20) },
  restoreButton: { flex: 1, marginRight: sp(8), paddingVertical: sp(12), borderRadius: sp(10), backgroundColor: "#E5E7EB" },
  saveButton: { flex: 1, marginLeft: sp(8), paddingVertical: sp(12), borderRadius: sp(10), backgroundColor: "#0F1B4C" },
  restoreText: { textAlign: "center", fontFamily: "PlusJakartaSans-Bold", color: "#111827", fontSize: sp(15) },
  saveText: { textAlign: "center", fontFamily: "PlusJakartaSans-Bold", color: "white", fontSize: sp(15) },

  /* VISUAL */
  visualRow: { flexDirection: "row", justifyContent: "space-between", marginTop: sp(10), borderWidth: 1.5, borderColor: "#D1D5DB", borderRadius: sp(12), padding: sp(12), backgroundColor: "#FAFAFA" },
  visualCol: { width: "47%", alignItems: "center" },
  visualLabel: { fontFamily: "PlusJakartaSans-Bold", fontSize: sp(13), color: "#111827", marginBottom: sp(6) },
  visualImgBox: { width: "100%", height: sp(100), borderWidth: 1, borderColor: "#9CA3AF", borderRadius: sp(10), alignItems: "center", justifyContent: "center", backgroundColor: "#F9FAFB", overflow: "hidden" },
  visualPreview: { width: "100%", height: "100%", borderRadius: sp(10) },
  visualPlaceholder: { fontFamily: "PlusJakartaSans-Regular", fontSize: sp(12), color: "#9CA3AF" },

  /* CHOICE CHIPS */
  choiceRow: { flexDirection: "row", flexWrap: "wrap", marginTop: sp(6) },
  choiceChip: { paddingVertical: sp(10), paddingHorizontal: sp(18), borderRadius: sp(10), borderWidth: 2, borderColor: "#0F1B4C", marginRight: sp(8), marginBottom: sp(8), backgroundColor: "white" },
  choiceChipOn: { backgroundColor: "#0F1B4C" },
  choiceChipText: { fontFamily: "PlusJakartaSans-Bold", fontSize: sp(14), color: "#0F1B4C" },
  choiceChipTextOn: { color: "white" },

  /* REPORTE */
  reporteSub: { fontFamily: "PlusJakartaSans-Regular", fontSize: sp(13), color: "#4B5563", textAlign: "center", marginBottom: sp(10), lineHeight: sp(19) },
  reporteActionsRow: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", marginBottom: sp(10) },
  reporteBtnSecondary: {
    marginRight: sp(10), marginBottom: sp(8), paddingVertical: sp(12), paddingHorizontal: sp(18),
    borderRadius: sp(10), borderWidth: 2, borderColor: "#0F1B4C", backgroundColor: "white",
  },
  reporteBtnSecondaryText: { fontFamily: "PlusJakartaSans-Bold", fontSize: sp(14), color: "#0F1B4C", textAlign: "center" },
  reporteBtnPrimary: { marginBottom: sp(8), paddingVertical: sp(12), paddingHorizontal: sp(18), borderRadius: sp(10), backgroundColor: "#0F1B4C" },
  reporteBtnPrimaryText: { fontFamily: "PlusJakartaSans-Bold", fontSize: sp(14), color: "white", textAlign: "center" },
  reporteSectionTitle: { fontFamily: "PlusJakartaSans-Bold", fontSize: sp(16), color: "#0F1B4C", marginTop: sp(14), marginBottom: sp(8) },
  reporteCard: {
    borderWidth: 1.5, borderColor: "#E5E7EB", borderRadius: sp(12), padding: sp(12), marginBottom: sp(10), backgroundColor: "#FAFAFA",
  },
  islaExtraRow:       { flexDirection: "row", flexWrap: "wrap", gap: sp(8), marginTop: sp(10) },
  islaExtraChip:      { paddingVertical: sp(8), paddingHorizontal: sp(12), borderRadius: sp(18), borderWidth: 1, borderColor: "#9CA3AF", backgroundColor: "white" },
  islaExtraChipOn:    { borderColor: "#035E6B", backgroundColor: "#035E6B" },
  islaExtraChipText:  { fontFamily: "PlusJakartaSans-Bold", fontSize: sp(13), color: "#374151" },
  islaExtraChipTextOn:{ color: "white" },
  reporteCardStrong: { fontFamily: "PlusJakartaSans-Bold", fontSize: sp(15), color: "#111827" },
  reporteCardLine: { fontFamily: "PlusJakartaSans-Regular", fontSize: sp(14), color: "#374151", marginTop: sp(4) },
  reporteProgressBar: {
    marginTop: sp(8), height: sp(28), backgroundColor: "#E5E7EB", borderRadius: sp(14), overflow: "hidden", position: "relative", justifyContent: "center",
  },
  reporteProgressFill: { position: "absolute", left: 0, top: 0, bottom: 0, backgroundColor: "#16A34A", borderRadius: sp(14) },
  reporteProgressText: {
    fontFamily: "PlusJakartaSans-Bold", fontSize: sp(13), color: "#111827", textAlign: "center", zIndex: 1,
  },
  reporteIslaBlock: { marginTop: sp(8), paddingTop: sp(6), borderTopWidth: 1, borderTopColor: "#E5E7EB" },
  reporteIslaTitle: { fontFamily: "PlusJakartaSans-Bold", fontSize: sp(13), color: "#1E3A8A", marginBottom: sp(4) },
  reporteNivelLine: { fontFamily: "PlusJakartaSans-Regular", fontSize: sp(12), color: "#4B5563", marginLeft: sp(8), marginBottom: sp(2) },
  reporteFoot: { fontFamily: "PlusJakartaSans-Regular", fontSize: sp(12), color: "#9CA3AF", textAlign: "center", marginTop: sp(14) },
  filtrosBox: { marginTop: sp(6), marginBottom: sp(6) },
  filtrosRow: { flexDirection: "row", alignItems: "flex-end" },
  filtroCol: { flex: 1, marginRight: sp(8) },
  filtroLabel: { fontFamily: "PlusJakartaSans-Bold", fontSize: sp(12), color: "#374151", marginBottom: sp(3) },
  filtroInput: {
    fontFamily: "PlusJakartaSans-Regular", fontSize: sp(14), paddingVertical: sp(8), paddingHorizontal: sp(10),
    borderWidth: 1, borderColor: "#D1D5DB", borderRadius: sp(8), color: "#111", backgroundColor: "white",
  },
  filtroLimpiar: { paddingVertical: sp(10), paddingHorizontal: sp(14), borderRadius: sp(8), borderWidth: 2, borderColor: "#0F1B4C", backgroundColor: "white" },
  filtroLimpiarText: { fontFamily: "PlusJakartaSans-Bold", fontSize: sp(13), color: "#0F1B4C" },
  filaPromedio: { fontFamily: "PlusJakartaSans-Bold", fontSize: sp(16), marginRight: sp(10) },
  nivelesGrid: { flexDirection: "row", flexWrap: "wrap", marginTop: sp(4) },
  nivelChip: {
    minWidth: sp(110), alignItems: "center", borderWidth: 2, borderRadius: sp(10), paddingVertical: sp(6), paddingHorizontal: sp(10),
    marginRight: sp(8), marginBottom: sp(8), backgroundColor: "white",
  },
  nivelChipNombre: { fontFamily: "PlusJakartaSans-Regular", fontSize: sp(12), color: "#4B5563" },
  nivelChipPuntaje: { fontFamily: "PlusJakartaSans-Bold", fontSize: sp(16) },
});
