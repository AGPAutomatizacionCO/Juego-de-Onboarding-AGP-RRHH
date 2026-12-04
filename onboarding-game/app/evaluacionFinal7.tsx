import { useRouter } from "expo-router";
import React, { useMemo, useRef, useState, useEffect } from "react";
import {
  Alert,
  Animated,
  Easing,
  ImageBackground,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { scaleDP } from "./scale";
import { API_BASE_URL, MIN_PASS_SCORE } from "./config";   // 70 %: misma regla que el panel admin
import { guardarDetalleRespuestas, DetalleItem } from "./reintentoNivel";

const fondo = require("../assets/FONDOREG.png");
const RUTA_VOLVER = "/ManipulacionVidrio"; // ⚠️ ajusta al nombre real de tu archivo del mapa

const API_BASE     = `${API_BASE_URL}/api/niveles`;
const API_USUARIOS = `${API_BASE_URL}/api/usuarios`;
const ISLA_KEY  = 5;   // ← Manipulación del Vidrio
const NIVEL_KEY = 25;  // ← Evaluación Final

/* =========================================================
   TIPOS
========================================================= */
type KeyOpt       = "a" | "b" | "c" | "d" | "e" | "f";
type MatrixColumn = string;

type Modulo = { num: number; nombre: string };

type SingleQuestion = { id: number; type: "single"; modulo: Modulo; text: string; options: { key: KeyOpt; label: string }[]; correct: KeyOpt };
type MultiQuestion  = { id: number; type: "multi";  modulo: Modulo; text: string; options: { key: KeyOpt; label: string }[]; correct: KeyOpt[] };
type MatrixRow      = { id: string; label: string; correct: MatrixColumn };
type MatrixQuestion = { id: number; type: "matrix"; modulo: Modulo; text: string; rows: MatrixRow[]; columns: { key: MatrixColumn; label: string }[]; lockRows?: boolean };
type Question       = SingleQuestion | MultiQuestion | MatrixQuestion;
type Player         = { id: string; nombre: string; puntaje: number | null };

/* =========================================================
   MÓDULOS
========================================================= */
const MOD1: Modulo = { num: 1, nombre: "Manipulación de blindados" };
const MOD2: Modulo = { num: 2, nombre: "Manipulación de cristales" };
const MOD3: Modulo = { num: 3, nombre: "Manipulación de cristal UMA 1 y 2" };

/* =========================================================
   HELPERS
========================================================= */
function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
function shuffleSingle(q: SingleQuestion): SingleQuestion {
  const shuffled = shuffle(q.options);
  const correct  = shuffled.find((o) => o.key === q.correct)!.key;
  return { ...q, options: shuffled, correct };
}
function shuffleMulti(q: MultiQuestion): MultiQuestion { return { ...q, options: shuffle(q.options) }; }
function shuffleMatrix(q: MatrixQuestion): MatrixQuestion {
  // lockRows: las filas mantienen su orden (ej. pasos cronológicos), solo se mezclan las columnas
  return { ...q, rows: q.lockRows ? q.rows : shuffle(q.rows), columns: shuffle(q.columns) };
}
function shuffleQuestion(q: Question): Question {
  if (q.type === "single") return shuffleSingle(q);
  if (q.type === "multi")  return shuffleMulti(q);
  if (q.type === "matrix") return shuffleMatrix(q);
  return q;
}

/* =========================================================
   PREGUNTAS — Evaluación Final Manipulación del Vidrio
   24 preguntas en 3 módulos. Las opciones se muestran en
   orden ALEATORIO en cada intento gracias al shuffle.
========================================================= */
const QUESTIONS_BASE: Question[] = [

  /* ═════════ MÓDULO 1 — Manipulación de blindados ═════════ */
  {
    id: 1, type: "single", modulo: MOD1,
    text: "¿Cuál es la única condición para manipular individualmente un vidrio lateral blindado?",
    options: [
      { key: "a", label: "Que pese menos de 25 kg" },
      { key: "b", label: "Que pese menos de 50 kg" }, // ⚠️ en tu lista a y b eran idénticas; cambié esta, corrígela si era otra
      { key: "c", label: "Que sea de blindaje nivel 7" },
      { key: "d", label: "Que se utilicen los EPP" },
    ],
    correct: "a",
  },
  {
    id: 2, type: "single", modulo: MOD1,
    text: "¿En qué condición se debe realizar la manipulación entre 4 personas?",
    options: [
      { key: "a", label: "Cuando la pieza pesa más de 50 kg" },
      { key: "b", label: "Cuando es un vidrio lateral" },
      { key: "c", label: "Cuando es un vidrio blindado nivel 2" },
      { key: "d", label: "Todas las anteriores" },
    ],
    correct: "a",
  },
  {
    id: 3, type: "single", modulo: MOD1,
    text: "¿Los EPP solo se utilizan cuando se manipulan vidrios menores al blindaje 5?",
    options: [
      { key: "a", label: "FALSO" },
      { key: "b", label: "VERDADERO" },
    ],
    correct: "a",
  },
  {
    id: 4, type: "single", modulo: MOD1,
    text: "¿La manipulación de piezas PBS y POS siempre se realiza colectivamente?",
    options: [
      { key: "a", label: "VERDADERO" },
      { key: "b", label: "FALSO" },
    ],
    correct: "a",
  },
  {
    id: 5, type: "single", modulo: MOD1,
    text: "¿Todas las piezas de blindaje nivel 7 se deben manipular entre 4 personas?",
    options: [
      { key: "a", label: "VERDADERO" },
      { key: "b", label: "FALSO" },
    ],
    correct: "a",
  },
  {
    id: 6, type: "single", modulo: MOD1,
    text: "¿Con qué fin se utiliza el antebrazo al manipular el vidrio entre 4 personas?",
    options: [
      { key: "a", label: "Evitar rupturas y accidentes" },
      { key: "b", label: "Evitar dañar el offset y el vidrio paquete de la pieza" },
      { key: "c", label: "Evitar rupturas y daños a los EPP" },
    ],
    correct: "a",
  },
  {
    id: 7, type: "single", modulo: MOD1,
    text: "Al manipular una pieza entre 4 personas... Complete la anterior afirmación",
    options: [
      { key: "a", label: "Debe ubicarse un operario en cada extremo de la pieza" },
      { key: "b", label: "Todos los operarios deben usar los elementos de bioseguridad" },
      { key: "c", label: "Se debe posicionar la pieza con la vista externa hacia arriba" },
      { key: "d", label: "No se pueden manipular piezas entre 4 personas" },
    ],
    correct: "a",
  },

  /* ═════════ MÓDULO 2 — Manipulación de cristales ═════════ */
  {
    id: 8, type: "single", modulo: MOD2,
    text: "¿A quiénes van dirigidas las pautas de manipulación de cristales?",
    options: [
      { key: "a", label: "Al personal administrativo" },
      { key: "b", label: "Al personal operativo de fabricación" },
      { key: "c", label: "Al personal operativo de corte, almacenamiento y despachos" },
      { key: "d", label: "A todo el personal operativo" },
    ],
    correct: "d",
  },
  {
    id: 9, type: "matrix", modulo: MOD2,
    text: "Relacione según corresponda",
    columns: [
      { key: "lamina",   label: "Lámina de vidrio" },
      { key: "paquete",  label: "Vidrio Paquete"   },
      { key: "blindado", label: "Vidrio Blindado"  },
    ],
    rows: [
      { id: "r1", label: "Principal materia prima",                                correct: "lamina"   },
      { id: "r2", label: "Vidrios que conforman la pieza",                         correct: "paquete"  },
      { id: "r3", label: "Vidrios y polímeros sometidos a un proceso de laminado", correct: "blindado" },
    ],
  },
  {
    id: 10, type: "multi", modulo: MOD2,
    text: "Seleccione los riesgos del vidrio mencionados en el vídeo",
    options: [
      { key: "a", label: "Rayas" },
      { key: "b", label: "Roturas" },
      { key: "c", label: "Quiñes" },
      { key: "d", label: "Mancha en Banda Negra" },
    ],
    correct: ["a", "b", "c"], // ⚠️ verifica las correctas según el video (asumí Rayas, Roturas y Quiñes)
  },
  {
    id: 11, type: "single", modulo: MOD2,
    text: "Las manillas, anillos y relojes son permitidos siempre y cuando no se utilicen en los procesos de fabricación. La anterior afirmación es:",
    options: [
      { key: "a", label: "VERDADERO" },
      { key: "b", label: "FALSO" },
    ],
    correct: "b",
  },
  {
    id: 12, type: "single", modulo: MOD2,
    text: "No hay zonas establecidas para el almacenamiento de vidrios",
    options: [
      { key: "a", label: "FALSO" },
      { key: "b", label: "VERDADERO" },
    ],
    correct: "a",
  },
  {
    id: 13, type: "single", modulo: MOD2,
    text: "Los pasillos y áreas de tránsito deben estar despejadas.",
    options: [
      { key: "a", label: "FALSO" },
      { key: "b", label: "VERDADERO" },
    ],
    correct: "b",
  },
  {
    id: 14, type: "single", modulo: MOD2,
    text: "Al realizar la manipulación de una pieza pequeña, ¿por qué se descarga la pieza en la pierna?",
    options: [
      { key: "a", label: "Para evitar accidentes" },
      { key: "b", label: "Para evitar que se resbale" },
      { key: "c", label: "Para no rayar el vidrio" },
      { key: "d", label: "Para tener mayor estabilidad" },
    ],
    correct: "b",
  },
  {
    id: 15, type: "single", modulo: MOD2,
    text: "¿Cuántas varillas tienen los carros de piezas grandes?",
    options: [
      { key: "a", label: "2 varillas" },
      { key: "b", label: "3 varillas" },
      { key: "c", label: "5 varillas" },
      { key: "d", label: "4 varillas" },
    ],
    correct: "a",
  },
  {
    id: 16, type: "single", modulo: MOD2,
    text: "¿Cuál es la principal diferencia entre la manipulación de piezas grandes y la manipulación de piezas pequeñas?",
    options: [
      { key: "a", label: "Que se realiza entre dos personas" },
      { key: "b", label: "Que no se descarga la pieza en la pierna" },
      { key: "c", label: "Que debe ubicarse lateral al carro y no en frente" },
      { key: "d", label: "No hay diferencias notables" },
    ],
    correct: "a",
  },
  {
    id: 17, type: "single", modulo: MOD2,
    text: "¿Para qué se aplica alcohol?",
    options: [
      { key: "a", label: "Para que seque más rápido" },
      { key: "b", label: "Para garantizar una mejor limpieza" },
      { key: "c", label: "Para quitar todos los defectos que tiene el vidrio" },
      { key: "d", label: "Para evitar que el vidrio se resbale" },
      { key: "e", label: "Todas las anteriores" },
    ],
    correct: "a",
  },
  {
    id: 18, type: "single", modulo: MOD2,
    text: "¿Cómo debe realizar la inspección del vidrio?",
    options: [
      { key: "a", label: "En Zig-Zag de extremo a extremo" },
      { key: "b", label: "De arriba a abajo, por todos los bordes de la pieza" },
      { key: "c", label: "En contra luz" },
      { key: "d", label: "En Zig-Zag de esquina a esquina" },
    ],
    correct: "a",
  },
  {
    id: 19, type: "single", modulo: MOD2,
    text: "¿Por qué se marcan los defectos en la cara contraria de donde está el defecto?",
    options: [
      { key: "a", label: "Para realizar un bloqueo correcto" },
      { key: "b", label: "Para poder ver mejor el defecto" },
      { key: "c", label: "Para diferenciar los defectos uno del otro" },
    ],
    correct: "a", // ⚠️ no venía marcada la correcta en tu lista; asumí la a, corrígela si era otra
  },

  /* ═════════ MÓDULO 3 — Manipulación de cristal UMA 1 y 2 ═════════ */
  {
    id: 20, type: "single", modulo: MOD3,
    text: "Para poder manipular y almacenar las piezas, se debe realizar un previo matado del filo en todas las piezas que no llevan mecanizado. La anterior afirmación es:",
    options: [
      { key: "a", label: "FALSO" },
      { key: "b", label: "VERDADERO" },
    ],
    correct: "a",
  },
  {
    id: 21, type: "single", modulo: MOD3,
    text: "¿Qué es lo primero que debe hacer un colaborador al almacenar una pieza pequeña?",
    options: [
      { key: "a", label: "Mano arriba y mano abajo y apoya el vidrio sobre la pierna" },
      { key: "b", label: "Mano arriba y mano al lado y hala el vidrio de forma horizontal hacia usted" },
      { key: "c", label: "Halar el vidrio hacia él, y tomarlo de la parte que le quede más cercana" },
      { key: "d", label: "Ubicar el vidrio por la base y por la parte delantera en la lavadora" },
    ],
    correct: "a",
  },
  {
    id: 22, type: "multi", modulo: MOD3,
    text: "Con base al video, escoja 4 procedimientos en los que se muestra la manipulación de piezas en pareja",
    options: [
      { key: "a", label: "Almacenamiento de pinturas grandes en corte" },
      { key: "b", label: "Montaje y desmontaje de piezas grandes" },
      { key: "c", label: "Manipulación de piezas grandes individualmente" },
      { key: "d", label: "Manipulación de piezas grandes en pareja" },
      { key: "e", label: "Vidrios PBS o piezas grandes de serigrafía" },
      { key: "f", label: "Trasporte hacia el caballete donde se posicionan logos" },
    ],
    correct: ["a", "b", "d", "e"], // ⚠️ verifica los 4 correctos según el video (asumí todos menos "individualmente" y "caballete")
  },
  {
    id: 23, type: "single", modulo: MOD3,
    text: "En serigrafía, todos los vidrios PBS o piezas grandes deben ser manipulados siempre entre dos personas.",
    options: [
      { key: "a", label: "FALSO" },
      { key: "b", label: "VERDADERO" },
    ],
    correct: "b",
  },
  {
    id: 24, type: "matrix", modulo: MOD3, lockRows: true,
    text: "Identifique el procedimiento a realizar y organice en el orden cronológico correspondiente",
    columns: [
      { key: "hala",    label: "Hala el vidrio" },
      { key: "inclina", label: "Inclina el vidrio, y lo toma una mano arriba y una mano abajo" }, // ⚠️ verifica el texto completo (salía cortado en la imagen)
      { key: "alza",    label: "Alza la pieza manteniendo la posición una mano arriba y otra abajo" },  // ⚠️ verifica el texto completo (salía cortado en la imagen)
      { key: "ubica",   label: "Ubica la pieza en el destino" }, // ⚠️ verifica el texto completo (salía cortado en la imagen)
    ],
    rows: [
      { id: "f1", label: "PRIMERO", correct: "hala"    }, // ⚠️ verifica el orden cronológico correcto
      { id: "f2", label: "SEGUNDO", correct: "inclina" },
      { id: "f3", label: "TERCERO", correct: "alza"    },
      { id: "f4", label: "CUARTO", correct: "ubica"   },
    ],
  },
];

/* =========================================================
   CONSTANTES MATRIZ
========================================================= */
const MATRIX_LABEL_W  = scaleDP(160);
const MATRIX_COL_W    = scaleDP(100);
const MATRIX_ROW_H    = scaleDP(44);
const MATRIX_FONT     = scaleDP(12);
const MATRIX_HEADER_F = scaleDP(11);
const MATRIX_RADIO    = scaleDP(16);
const MATRIX_RADIO_IN = scaleDP(8);

/* =========================================================
   COMPONENTE PRINCIPAL
========================================================= */
export default function NivelEvaluacionFinalManipulacion() {
  const router = useRouter();

  const [usuarioKey,       setUsuarioKey]       = useState<number | null>(null);
  const [numeroOnboarding, setNumeroOnboarding] = useState<number | null>(null);
  const [savedPct,         setSavedPct]         = useState<number>(0);
  const [reintentoPendiente, setReintentoPendiente] = useState(false);
  const [showIntro,        setShowIntro]        = useState(true);
  const [showGame,         setShowGame]         = useState(false);
  const [qIndex,           setQIndex]           = useState(0);
  const [questions,        setQuestions]        = useState<Question[]>([]);
  const [answersSingle,    setAnswersSingle]    = useState<Record<number, KeyOpt | undefined>>({});
  const [answersMulti,     setAnswersMulti]     = useState<Record<number, KeyOpt[]>>({});
  const [answersMatrix,    setAnswersMatrix]    = useState<Record<number, Record<string, MatrixColumn | undefined>>>({});
  const [showResult,       setShowResult]       = useState(false);
  const [score,            setScore]            = useState(0);
  const [showPodio,        setShowPodio]        = useState(false);
  const [players,          setPlayers]          = useState<Player[]>([]);
  const [podioLoading,     setPodioLoading]     = useState(false);
  const [showIncomplete,   setShowIncomplete]   = useState(false);
  const [missingCount,     setMissingCount]     = useState(0);

  const transOpacity = useRef(new Animated.Value(1)).current;
  const transX       = useRef(new Animated.Value(0)).current;
  const transScale   = useRef(new Animated.Value(1)).current;
  const [transitioning, setTransitioning] = useState(false);

  const current = useMemo(() => questions[qIndex], [questions, qIndex]);
  const isLast  = qIndex === questions.length - 1;
  const passed  = score >= MIN_PASS_SCORE;

  /* ── Cargar sesión ── */
  useEffect(() => {
    (async () => {
      const ukMain  = await AsyncStorage.getItem("USUARIO_KEY");
      const ukLeg   = await AsyncStorage.getItem("usuarioKey");
      const no      = await AsyncStorage.getItem("numeroOnboarding");
      const uKey    = Number(ukMain || ukLeg || 0);
      const nOn     = Number(no || 0);
      const finalUk = Number.isFinite(uKey) && uKey > 0 ? uKey : null;
      setUsuarioKey(finalUk);
      setNumeroOnboarding(Number.isFinite(nOn) && nOn > 0 ? nOn : null);
      if (finalUk) {
        const evaDone  = await AsyncStorage.getItem(`u:${finalUk}:isla${ISLA_KEY}_nivel${NIVEL_KEY}_evaluacion_done`);
        const evaScore = await AsyncStorage.getItem(`u:${finalUk}:isla${ISLA_KEY}_nivel${NIVEL_KEY}_evaluacion_score`);
        if (evaDone === "true") {
          const pct = evaScore ? Number(evaScore) : 0;
          setSavedPct(Number.isFinite(pct) ? pct : 0);
          setScore(pct); setShowIntro(false); setShowResult(true);
        }
        try {
          const r = await apiJson(`${API_BASE}/evaluacionFinal/resultado/${finalUk}/${NIVEL_KEY}`);
          const pct = Number(r?.data?.puntaje ?? 0);
          if (pct > 0) setSavedPct(Number.isFinite(pct) ? pct : 0);
          if (r?.data?.reintentoHabilitado) {
            setReintentoPendiente(true);
            setShowResult(false);
            setShowIntro(true);
          }
        } catch { setSavedPct(0); }
      }
    })();
  }, []);

  async function apiJson(url: string, options?: RequestInit) {
    const res  = await fetch(url, { ...options, headers: { "Content-Type": "application/json", ...(options?.headers || {}) } });
    const text = await res.text();
    let data: any = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    if (!res.ok) throw new Error(data?.message || data?.error || `Error HTTP ${res.status}`);
    return data;
  }

  /* ── Iniciar juego ── */
  const startGame = () => {
    if (reintentoPendiente && usuarioKey) {
      AsyncStorage.multiRemove([
        `u:${usuarioKey}:isla${ISLA_KEY}_nivel${NIVEL_KEY}_evaluacion_done`,
        `u:${usuarioKey}:isla${ISLA_KEY}_nivel${NIVEL_KEY}_evaluacion_score`,
      ]);
      apiJson(`${API_BASE}/evaluacionFinal/reintento/consumir`, {
        method: "POST",
        body: JSON.stringify({ usuarioKey, nivelKey: NIVEL_KEY }),
      }).catch(() => {});
      setReintentoPendiente(false);
    }
    const shuffled = QUESTIONS_BASE.map((q) => shuffleQuestion(q));
    setQuestions(shuffled);
    setAnswersSingle({}); setAnswersMulti({}); setAnswersMatrix({});
    setQIndex(0); setShowIntro(false); setShowGame(true);
  };

  /* ── Selección ── */
  const selectSingle = (qId: number, opt: KeyOpt) =>
    setAnswersSingle((p) => ({ ...p, [qId]: opt }));

  const toggleMulti = (qId: number, opt: KeyOpt) =>
    setAnswersMulti((p) => {
      const cur = p[qId] || [];
      return { ...p, [qId]: cur.includes(opt) ? cur.filter((x) => x !== opt) : [...cur, opt] };
    });

  const selectMatrix = (qId: number, rowId: string, col: MatrixColumn) =>
    setAnswersMatrix((p) => ({ ...p, [qId]: { ...(p[qId] || {}), [rowId]: col } }));

  /* ── Animación navegación ── */
  const animateChange = (dir: "next" | "prev", onMid: () => void) => {
    if (transitioning) return;
    setTransitioning(true);
    const sign = dir === "next" ? -1 : 1;
    Animated.parallel([
      Animated.timing(transOpacity, { toValue: 0,       duration: 160, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      Animated.timing(transX,       { toValue: sign*48, duration: 160, useNativeDriver: true }),
      Animated.timing(transScale,   { toValue: 0.97,    duration: 160, useNativeDriver: true }),
    ]).start(() => {
      onMid();
      transOpacity.setValue(0); transX.setValue(-sign * 48); transScale.setValue(0.97);
      Animated.parallel([
        Animated.timing(transOpacity, { toValue: 1, duration: 220, useNativeDriver: true }),
        Animated.timing(transX,       { toValue: 0, duration: 220, useNativeDriver: true }),
        Animated.spring(transScale,   { toValue: 1, useNativeDriver: true, friction: 6, tension: 60 }),
      ]).start(() => setTransitioning(false));
    });
  };

  const goNext = () => { if (qIndex < questions.length - 1 && !transitioning) animateChange("next", () => setQIndex((i) => i + 1)); };
  const goPrev = () => { if (qIndex > 0 && !transitioning) animateChange("prev",  () => setQIndex((i) => i - 1)); };

  /* ── Verificaciones ── */
  const isQuestionAnswered = (q: Question): boolean => {
    if (q.type === "single") return !!answersSingle[q.id];
    if (q.type === "multi")  return (answersMulti[q.id] || []).length > 0;
    if (q.type === "matrix") { const ans = answersMatrix[q.id] || {}; return q.rows.every((r) => !!ans[r.id]); }
    return false;
  };

  const isMultiCorrect = (sel: KeyOpt[], cor: KeyOpt[]) =>
    sel.length === cor.length && [...sel].sort().every((x, i) => x === [...cor].sort()[i]);

  const isMatrixCorrect = (qId: number, rows: MatrixRow[]) => {
    const ans = answersMatrix[qId] || {};
    return rows.every((r) => ans[r.id] === r.correct);
  };

  /* ── Guardar en BD ── */
  const saveScoreToDB = async (pct: number, mismatches: number) => {
    if (!usuarioKey) throw new Error("No se encontró USUARIO_KEY en la sesión.");
    await apiJson(`${API_BASE}/evaluacionFinal/resultado`, {
      method: "POST",
      body: JSON.stringify({ usuarioKey, nivelKey: NIVEL_KEY, islaKey: ISLA_KEY, puntaje: pct, mismatches }),
    });
    await AsyncStorage.multiSet([
      [`u:${usuarioKey}:isla${ISLA_KEY}_nivel${NIVEL_KEY}_evaluacion_done`,  "true"],
      [`u:${usuarioKey}:isla${ISLA_KEY}_nivel${NIVEL_KEY}_evaluacion_score`, String(pct)],
    ]);
    setSavedPct(pct);
  };

  /* ── Calcular score ── */
  const calcularScore = async () => {
    let aciertos = 0;
    questions.forEach((q) => {
      if (q.type === "single" && answersSingle[q.id] === q.correct) aciertos++;
      if (q.type === "multi"  && isMultiCorrect(answersMulti[q.id] || [], q.correct)) aciertos++;
      if (q.type === "matrix" && isMatrixCorrect(q.id, q.rows)) aciertos++;
    });
    const pct = Math.round((aciertos / questions.length) * 100);
    setScore(pct); setShowGame(false); setShowResult(true);
    try { await saveScoreToDB(pct, questions.length - aciertos); } catch (e: any) { Alert.alert("Ups", e?.message || "No se pudo guardar tu puntaje."); }
    guardarDetalleRespuestas(usuarioKey, NIVEL_KEY, detalleRespuestas());
  };

  /* ── Detalle para el panel admin: 1 item por pregunta (por fila en las de tabla) ── */
  const detalleRespuestas = (): DetalleItem[] => {
    const items: DetalleItem[] = [];
    const etiqueta = (ops: { key: string; label: string }[], k?: string) => ops.find((o) => o.key === k)?.label ?? "";
    questions.forEach((q) => {
      if (q.type === "single") {
        const r = answersSingle[q.id];
        items.push({ pregunta: q.text, respuesta: etiqueta(q.options, r), correcta: etiqueta(q.options, q.correct), ok: r === q.correct });
      } else if (q.type === "multi") {
        const sel = answersMulti[q.id] || [];
        items.push({
          pregunta: q.text,
          respuesta: q.options.filter((o) => sel.includes(o.key)).map((o) => o.label).join(", "),
          correcta: q.options.filter((o) => q.correct.includes(o.key)).map((o) => o.label).join(", "),
          ok: isMultiCorrect(sel, q.correct),
        });
      } else {
        const ans = answersMatrix[q.id] || {};
        q.rows.forEach((row) => {
          const r = ans[row.id];
          items.push({ pregunta: `${q.text} → ${row.label}`, respuesta: etiqueta(q.columns, r), correcta: etiqueta(q.columns, row.correct), ok: r === row.correct });
        });
      }
    });
    return items;
  };

  const handleFinish = () => {
    const unanswered = questions.filter((q) => !isQuestionAnswered(q)).length;
    if (unanswered > 0) { setMissingCount(unanswered); setShowIncomplete(true); return; }
    calcularScore();
  };

  /* ── Reset ── */
  const resetAll = () => {
    setQIndex(0); setAnswersSingle({}); setAnswersMulti({}); setAnswersMatrix({});
    setScore(0); setShowResult(false); setShowIncomplete(false); setMissingCount(0);
    setShowPodio(false); setShowIntro(true); setShowGame(false); setPlayers([]); setQuestions([]);
    transOpacity.setValue(1); transX.setValue(0); transScale.setValue(1);
  };

  /* ── Cargar podio ── */
  const loadPodio = async () => {
    let nOn = numeroOnboarding;
    if (!nOn) {
      const raw = await AsyncStorage.getItem("numeroOnboarding");
      nOn = raw ? Number(raw) : null;
      if (nOn && nOn > 0) setNumeroOnboarding(nOn);
    }
    if ((!nOn || nOn <= 0) && usuarioKey) {
      try {
        const res  = await fetch(`${API_USUARIOS}/${usuarioKey}`);
        const data = await res.json();
        nOn = Number(data?.data?.USUARIO_NUMERO_ONBOARDING ?? 0);
        if (nOn > 0) { setNumeroOnboarding(nOn); await AsyncStorage.setItem("numeroOnboarding", String(nOn)); }
      } catch { nOn = null; }
    }
    if (!nOn || nOn <= 0) { Alert.alert("Sin grupo", "No se encontró el número de onboarding."); return; }
    try {
      setPodioLoading(true);
      const r = await apiJson(`${API_BASE}/evaluacionFinal/podio-isla?islaKey=${ISLA_KEY}&numeroOnboarding=${nOn}`);
      setPlayers((r?.data || []).map((row: any, idx: number) => ({
        id:      String(row.usuarioKey ?? idx),
        nombre:  row.nombre ?? "Sin nombre",
        puntaje: row.puntaje != null ? Number(row.puntaje) : null,
      })));
    } catch (e: any) {
      Alert.alert("Error al cargar podio", e?.message || "No se pudo cargar.");
      setPlayers([]);
    } finally { setPodioLoading(false); }
  };

  const sortedPlayers = useMemo(() => [...players].sort((a, b) => {
    if (a.puntaje == null && b.puntaje == null) return 0;
    if (a.puntaje == null) return 1;
    if (b.puntaje == null) return -1;
    return b.puntaje - a.puntaje;
  }), [players]);

  const top3     = sortedPlayers.filter(p => p.puntaje != null).slice(0, 3);
  const getMedal = (i: number) => i === 0 ? "🥇" : i === 1 ? "🥈" : i === 2 ? "🥉" : `#${i + 1}`;

  /* =========================================================
     RENDERERS
  ========================================================= */
  const renderSingle = (q: SingleQuestion) => (
    <>
      <Text style={st.moduloBadge}>Módulo {q.modulo.num} · {q.modulo.nombre}</Text>
      <Text style={st.question}>{q.text}</Text>
      {q.options.map((op) => {
        const sel = answersSingle[q.id] === op.key;
        return (
          <TouchableOpacity key={op.key} onPress={() => selectSingle(q.id, op.key)} activeOpacity={0.9}
            style={[st.optionRow, sel && st.optionRowSelected]}>
            <Text style={[st.optionLabel, sel && st.optionLabelSelected]}>{op.label}</Text>
          </TouchableOpacity>
        );
      })}
    </>
  );

  const renderMulti = (q: MultiQuestion) => {
    const selList = answersMulti[q.id] || [];
    return (
      <>
        <Text style={st.moduloBadge}>Módulo {q.modulo.num} · {q.modulo.nombre}</Text>
        <Text style={st.question}>{q.text}</Text>
        <Text style={st.helperText}>Selecciona una o varias opciones</Text>
        <View style={st.multiGrid}>
          {q.options.map((op) => {
            const sel = selList.includes(op.key);
            return (
              <TouchableOpacity key={op.key} onPress={() => toggleMulti(q.id, op.key)} activeOpacity={0.9}
                style={[st.multiOption, sel && st.optionRowSelected]}>
                <View style={[st.checkboxFake, sel && st.checkboxFakeSelected]}>
                  {sel && <Text style={st.checkboxTick}>✓</Text>}
                </View>
                <Text style={[st.multiOptionLabel, sel && st.optionLabelSelected]}>{op.label}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </>
    );
  };

  const renderMatrix = (q: MatrixQuestion) => {
    const matAns = answersMatrix[q.id] || {};
    return (
      <>
        <Text style={st.moduloBadge}>Módulo {q.modulo.num} · {q.modulo.nombre}</Text>
        <Text style={st.question}>{q.text}</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={true}
          style={{ marginTop: scaleDP(6), width: "100%" }}
          contentContainerStyle={{ alignItems: "center", flexGrow: 1, justifyContent: "center" }}>
          <View>
            <View style={st.mxHeaderRow}>
              <View style={{ width: MATRIX_LABEL_W }} />
              {q.columns.map((col) => (
                <View key={col.key} style={st.mxColHeader}>
                  <Text style={st.mxHeaderText}>{col.label}</Text>
                </View>
              ))}
            </View>
            {q.rows.map((row, i) => {
              const answered = !!matAns[row.id];
              return (
                <View key={row.id} style={[st.mxRow, i % 2 === 0 && st.mxRowAlt]}>
                  <View style={[st.mxLabelCell, answered && st.mxLabelAnswered]}>
                    <Text style={st.mxLabelText}>{row.label}</Text>
                  </View>
                  {q.columns.map((col) => {
                    const sel = matAns[row.id] === col.key;
                    return (
                      <TouchableOpacity key={col.key} style={st.mxOptionCell} activeOpacity={0.75}
                        onPress={() => selectMatrix(q.id, row.id, col.key)}>
                        <View style={[st.mxRadioOuter, sel && st.mxRadioOuterSel]}>
                          {sel && <View style={st.mxRadioInner} />}
                        </View>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              );
            })}
          </View>
        </ScrollView>
      </>
    );
  };

  const renderQuestion = () => {
    if (!current) return null;
    if (current.type === "single") return renderSingle(current);
    if (current.type === "multi")  return renderMulti(current);
    if (current.type === "matrix") return renderMatrix(current);
    return null;
  };

  /* =========================================================
     RENDER PRINCIPAL
  ========================================================= */
  return (
    <ImageBackground source={fondo} style={st.background} resizeMode="cover">
      <View style={st.backdrop} />

      {/* ── INTRO ── */}
      {showIntro && (
        <View style={st.header}>
          <View style={st.introBox}>
            <Text style={st.tituloIntro}>Evaluación Final</Text>
            <Text style={st.descripcionIntro}>
              Llegaste al cierre del recorrido de Manipulación del Vidrio.{"\n\n"}
              La evaluación tiene 3 módulos: Manipulación de blindados, Manipulación de cristales y Manipulación de cristal UMA 1 y 2.{"\n\n"}
              Puedes moverte entre las preguntas con los botones de navegación y revisar tus respuestas antes de finalizar.
            </Text>
            <TouchableOpacity style={st.playButton} onPress={startGame}>
              <Text style={st.playButtonText}>Comenzar</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* ── JUEGO ── */}
      {showGame && current && (
        <View style={st.gameContainer}>
          <Text style={st.progress}>Pregunta {qIndex + 1} / {questions.length}</Text>
          <View style={st.cardWrap}>
            <Animated.View style={[st.card, { opacity: transOpacity, transform: [{ translateX: transX }, { scale: transScale }] }]}>
              <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={st.cardInner} showsVerticalScrollIndicator={false}>
                {renderQuestion()}
              </ScrollView>
            </Animated.View>
          </View>
          <View style={st.navRow}>
            <TouchableOpacity onPress={goPrev} disabled={qIndex === 0 || transitioning}
              style={[st.navBtn, { backgroundColor: "#B2B2B2" }, (qIndex === 0 || transitioning) && st.navBtnDisabled]}
              activeOpacity={0.8}>
              <Text style={st.navBtnText}>Anterior</Text>
            </TouchableOpacity>
            {!isLast && (
              <TouchableOpacity onPress={goNext} disabled={transitioning}
                style={[st.navBtn, { backgroundColor: "#4C92E4" }, transitioning && st.navBtnDisabled]}
                activeOpacity={0.8}>
                <Text style={st.navBtnText}>Siguiente</Text>
              </TouchableOpacity>
            )}
            {isLast && (
              <TouchableOpacity onPress={handleFinish} style={[st.navBtn, { backgroundColor: "#4C92E4" }]} activeOpacity={0.9}>
                <Text style={st.navBtnText}>Continuar</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      )}

      {/* ── RESPUESTAS INCOMPLETAS ── */}
      {showIncomplete && (
        <View style={st.overlay}>
          <View style={st.modalBoxSmall}>
            <Text style={st.modalTitleSmall}>Te faltan respuestas</Text>
            <Text style={st.modalDescSmall}>
              Aún tienes {missingCount} pregunta{missingCount === 1 ? "" : "s"} sin responder.{"\n"}
              Revisa y completa todas antes de finalizar.
            </Text>
            <TouchableOpacity style={[st.modalBtn, { backgroundColor: "#4C92E4", marginTop: scaleDP(14) }]}
              onPress={() => setShowIncomplete(false)}>
              <Text style={st.modalBtnText}>Entendido</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* ── RESULTADO ── */}
      {showResult && (
        <View style={st.overlay}>
          <View style={st.resultAlertBox}>
            <Text style={st.scoreBig}>{savedPct > 0 ? savedPct : score}%</Text>
            <Text style={st.resultMainText}>
              {passed
                ? "¡Excelente! Has aprobado la evaluación final 🎉"
                : score >= 60
                  ? "Vas por buen camino, pero aún puedes mejorar tu resultado."
                  : "Tu resultado está por debajo de lo esperado. Puedes repetir la evaluación para reforzar los conceptos."}
            </Text>
            <View style={st.resultRow}>
              <TouchableOpacity style={[st.modalBtn, { backgroundColor: "#10B981", marginTop: scaleDP(18) }]} onPress={resetAll}>
                <Text style={st.modalBtnText}>Reintentar</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[st.modalBtn, { backgroundColor: "#4C92E4", marginTop: scaleDP(18) }]}
                onPress={() => router.push(RUTA_VOLVER as any)}>
                <Text style={st.modalBtnText}>Volver al mapa</Text>
              </TouchableOpacity>
            </View>
            <TouchableOpacity
              style={[st.modalBtn, { backgroundColor: "#FACC15", marginTop: scaleDP(18), alignSelf: "stretch" }]}
              disabled={podioLoading}
              onPress={async () => { setShowResult(false); setShowPodio(true); await loadPodio(); }}>
              <Text style={[st.modalBtnText, { color: "#78350F" }]}>
                {podioLoading ? "Cargando podio..." : "Ver podio 🏆"}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* ── PODIO ── */}
      {showPodio && (
        <View style={st.overlay}>
          <View style={st.podioBox}>
            <View style={st.podioHeader}>
              <Text style={st.podioTitle}>🏆 Podio Manipulación del Vidrio</Text>
              <Text style={st.podioSubtitle}>
                {numeroOnboarding ? `Grupo onboarding #${numeroOnboarding}` : "Clasificación del grupo"}
              </Text>
            </View>
            {top3.length > 0 && (
              <View style={st.top3Container}>
                {top3[1] && (
                  <View style={[st.medalBox, { marginTop: scaleDP(20) }]}>
                    <Text style={[st.medalEmoji, { fontSize: scaleDP(40) }]}>🥈</Text>
                    <Text style={st.medalName} numberOfLines={2}>{top3[1].nombre}</Text>
                    <Text style={st.medalScore}>{top3[1].puntaje}%</Text>
                  </View>
                )}
                {top3[0] && (
                  <View style={[st.medalBox, { marginTop: 0 }]}>
                    <Text style={[st.medalEmoji, { fontSize: scaleDP(50) }]}>🥇</Text>
                    <Text style={[st.medalName, { fontSize: scaleDP(18) }]} numberOfLines={2}>{top3[0].nombre}</Text>
                    <Text style={[st.medalScore, { fontSize: scaleDP(24) }]}>{top3[0].puntaje}%</Text>
                  </View>
                )}
                {top3[2] && (
                  <View style={[st.medalBox, { marginTop: scaleDP(20) }]}>
                    <Text style={[st.medalEmoji, { fontSize: scaleDP(34) }]}>🥉</Text>
                    <Text style={st.medalName} numberOfLines={2}>{top3[2].nombre}</Text>
                    <Text style={st.medalScore}>{top3[2].puntaje}%</Text>
                  </View>
                )}
              </View>
            )}
            <Text style={st.podioListTitle}>Todos los participantes</Text>
            <ScrollView style={st.podioList} contentContainerStyle={{ paddingBottom: scaleDP(10) }} showsVerticalScrollIndicator={false}>
              {podioLoading ? (
                <Text style={st.podioEmpty}>Cargando...</Text>
              ) : sortedPlayers.length === 0 ? (
                <Text style={st.podioEmpty}>Aún no hay resultados en tu grupo.</Text>
              ) : (
                sortedPlayers.map((p, idx) => (
                  <View key={p.id} style={st.playerRow}>
                    <Text style={st.playerRank}>{getMedal(idx)}</Text>
                    <Text style={st.playerName} numberOfLines={1}>{p.nombre}</Text>
                    {p.puntaje != null
                      ? <Text style={st.playerScore}>{p.puntaje}%</Text>
                      : <Text style={st.playerNoResponse}>Aún no responde</Text>}
                  </View>
                ))
              )}
            </ScrollView>
            <View style={{ flexDirection: "row", gap: scaleDP(10), marginTop: scaleDP(14) }}>
              <TouchableOpacity style={[st.podioBtn, { backgroundColor: "#a3ecf1", flex: 1 }]}
                onPress={() => { setShowPodio(false); setShowResult(true); }}>
                <Text style={st.podioBtnText}>Volver</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[st.podioBtn, { backgroundColor: "#a3ecf1", flex: 1 }]}
                onPress={() => router.push("/mapa" as any)}>
                <Text style={st.podioBtnText}>Continuar Isla</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      )}
    </ImageBackground>
  );
}

/* =========================================================
   ESTILOS — idénticos al código guía (+ badge de módulo)
========================================================= */
const st = StyleSheet.create({
  background: { flex: 1, width: "100%", height: "100%" },
  backdrop:   { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(255,255,255,0.35)" },
  header:     { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: scaleDP(30) },
  introBox: {
    backgroundColor: "rgba(143, 197, 207, 0.85)",
    paddingVertical: scaleDP(40), paddingHorizontal: scaleDP(40),
    borderRadius: scaleDP(25), alignItems: "center", maxWidth: "90%",
    shadowColor: "#000", shadowOpacity: 0.25, shadowRadius: 15, shadowOffset: { width: 0, height: 4 },
  },
  tituloIntro:      { fontFamily: "PlusJakartaSans-Bold",    fontSize: scaleDP(50), color: "#fff", textAlign: "center", marginBottom: scaleDP(16) },
  descripcionIntro: { fontFamily: "PlusJakartaSans-Regular", fontSize: scaleDP(25), color: "#fff", textAlign: "center", lineHeight: scaleDP(25) },
  playButton:       { marginTop: scaleDP(30), backgroundColor: "#4C92E4", paddingVertical: scaleDP(10), paddingHorizontal: scaleDP(50), borderRadius: scaleDP(16) },
  playButtonText:   { color: "#fff", fontFamily: "PlusJakartaSans-Bold", fontSize: scaleDP(30) },

  gameContainer: { flex: 1, justifyContent: "center", alignItems: "center", paddingHorizontal: scaleDP(30), paddingVertical: scaleDP(16) },
  progress:      { fontFamily: "PlusJakartaSans-Bold", fontSize: scaleDP(14), color: "#0F1B4C", marginBottom: scaleDP(8) },
  cardWrap:      { width: "90%", maxWidth: 1200, maxHeight: "78%" },
  card:          { backgroundColor: "rgba(255,255,255,0.55)", borderRadius: scaleDP(16), borderWidth: scaleDP(2), borderColor: "#E5E7EB", elevation: 8, overflow: "hidden" },
  cardInner:     { paddingVertical: scaleDP(12), paddingHorizontal: scaleDP(14), gap: scaleDP(6) },

  moduloBadge: {
    fontFamily: "PlusJakartaSans-Bold",
    fontSize: scaleDP(12),
    color: "#1E40AF",
    textAlign: "center",
    backgroundColor: "#EFF6FF",
    borderWidth: scaleDP(1),
    borderColor: "#BFDBFE",
    borderRadius: scaleDP(20),
    paddingVertical: scaleDP(4),
    paddingHorizontal: scaleDP(12),
    alignSelf: "center",
    marginBottom: scaleDP(6),
    overflow: "hidden",
  },

  question:            { fontFamily: "PlusJakartaSans-ExtraBold", fontSize: scaleDP(20), color: "#0F1B4C", textAlign: "center", marginBottom: scaleDP(6) },
  optionRow:           { borderWidth: scaleDP(2), borderColor: "#D1D5DB", backgroundColor: "#F9FAFB", paddingVertical: scaleDP(10), paddingHorizontal: scaleDP(14), borderRadius: scaleDP(12) },
  optionRowSelected:   { borderColor: "#4C92E4", backgroundColor: "#E0EDFF" },
  optionLabel:         { fontFamily: "PlusJakartaSans-Regular", fontSize: scaleDP(15), color: "#111827", textAlign: "center" },
  optionLabelSelected: { fontFamily: "PlusJakartaSans-Bold", color: "#0F1B4C" },

  helperText:  { fontFamily: "PlusJakartaSans-Regular", fontSize: scaleDP(16), color: "#4B5563", textAlign: "center", marginBottom: scaleDP(4) },
  multiGrid:   { flexDirection: "row", flexWrap: "wrap", gap: scaleDP(8) },
  multiOption: { flexDirection: "row", alignItems: "center", gap: scaleDP(8), width: "48%", borderWidth: scaleDP(2), borderColor: "#D1D5DB", backgroundColor: "#F9FAFB", paddingVertical: scaleDP(8), paddingHorizontal: scaleDP(10), borderRadius: scaleDP(12) },
  multiOptionLabel:     { flex: 1, fontFamily: "PlusJakartaSans-Regular", fontSize: scaleDP(14), color: "#111827" },
  checkboxFake:         { width: scaleDP(26), height: scaleDP(26), borderRadius: scaleDP(8), borderWidth: scaleDP(2), borderColor: "#9CA3AF", backgroundColor: "#fff", alignItems: "center", justifyContent: "center", flexShrink: 0 },
  checkboxFakeSelected: { backgroundColor: "#4C92E4", borderColor: "#4C92E4" },
  checkboxTick:         { color: "#fff", fontFamily: "PlusJakartaSans-ExtraBold", fontSize: scaleDP(16), lineHeight: scaleDP(18) },

  mxHeaderRow:     { flexDirection: "row", backgroundColor: "#EFF6FF", borderBottomWidth: scaleDP(1.5), borderBottomColor: "#BFDBFE" },
  mxColHeader:     { width: MATRIX_COL_W, paddingVertical: scaleDP(8), paddingHorizontal: scaleDP(4), alignItems: "center", justifyContent: "flex-end", borderLeftWidth: scaleDP(1), borderLeftColor: "#DBEAFE" },
  mxHeaderText:    { fontFamily: "PlusJakartaSans-Bold", fontSize: MATRIX_HEADER_F, color: "#1E40AF", textAlign: "center" },
  mxRow:           { flexDirection: "row", minHeight: MATRIX_ROW_H, borderBottomWidth: scaleDP(1), borderBottomColor: "#E5E7EB", backgroundColor: "#fff" },
  mxRowAlt:        { backgroundColor: "#F9FAFB" },
  mxLabelCell:     { width: MATRIX_LABEL_W, paddingVertical: scaleDP(8), paddingHorizontal: scaleDP(10), justifyContent: "center", borderRightWidth: scaleDP(1.5), borderRightColor: "#BFDBFE" },
  mxLabelAnswered: { borderRightColor: "#4C92E4" },
  mxLabelText:     { fontFamily: "PlusJakartaSans-Regular", fontSize: MATRIX_FONT, color: "#111827" },
  mxOptionCell:    { width: MATRIX_COL_W, alignItems: "center", justifyContent: "center", borderLeftWidth: scaleDP(1), borderLeftColor: "#E5E7EB" },
  mxRadioOuter:    { width: MATRIX_RADIO, height: MATRIX_RADIO, borderRadius: MATRIX_RADIO / 2, borderWidth: scaleDP(1.5), borderColor: "#9CA3AF", backgroundColor: "#fff", alignItems: "center", justifyContent: "center" },
  mxRadioOuterSel: { borderColor: "#4C92E4", backgroundColor: "#EFF6FF" },
  mxRadioInner:    { width: MATRIX_RADIO_IN, height: MATRIX_RADIO_IN, borderRadius: MATRIX_RADIO_IN / 2, backgroundColor: "#4C92E4" },

  navRow:         { flexDirection: "row", justifyContent: "center", gap: scaleDP(16), marginTop: scaleDP(18), width: "60%" },
  navBtn:         { flex: 1, paddingVertical: scaleDP(10), borderRadius: scaleDP(12), alignItems: "center" },
  navBtnDisabled: { opacity: 0.4 },
  navBtnText:     { color: "#fff", fontFamily: "PlusJakartaSans-Bold", fontSize: scaleDP(16) },

  overlay:        { position: "absolute", inset: 0 as any, backgroundColor: "rgba(0,0,0,0.45)", alignItems: "center", justifyContent: "center", paddingHorizontal: scaleDP(24) },
  modalBoxSmall:  { backgroundColor: "#fff", borderRadius: scaleDP(16), paddingVertical: scaleDP(18), paddingHorizontal: scaleDP(22), alignItems: "center", elevation: 8, maxWidth: "80%" },
  modalTitleSmall:{ fontFamily: "PlusJakartaSans-ExtraBold", fontSize: scaleDP(60), color: "#0F1B4C", marginBottom: scaleDP(8), textAlign: "center" },
  modalDescSmall: { fontFamily: "PlusJakartaSans-Regular",   fontSize: scaleDP(40), color: "#111827", textAlign: "center" },

  resultAlertBox: { backgroundColor: "#77b479", paddingVertical: scaleDP(22), paddingHorizontal: scaleDP(35), borderRadius: scaleDP(20), elevation: 10, maxWidth: "80%", alignItems: "center" },
  scoreBig:       { fontFamily: "PlusJakartaSans-ExtraBold", color: "#fff", fontSize: scaleDP(80), marginBottom: scaleDP(12) },
  resultMainText: { fontFamily: "PlusJakartaSans-Bold", color: "#fff", fontSize: scaleDP(40), textAlign: "center" },
  resultRow:      { marginTop: scaleDP(16), flexDirection: "row", gap: scaleDP(10) },
  modalBtn:       { paddingVertical: scaleDP(12), paddingHorizontal: scaleDP(18), borderRadius: scaleDP(10) },
  modalBtnText:   { color: "#fff", fontFamily: "PlusJakartaSans-Bold", fontSize: scaleDP(30), textAlign: "center" },

  podioBox:      { backgroundColor: "#F2F4F5", padding: scaleDP(20), borderRadius: scaleDP(20), maxWidth: "90%", width: "90%", elevation: 10 },
  podioHeader:   { alignItems: "center", marginBottom: scaleDP(16) },
  podioTitle:    { fontSize: scaleDP(24), fontWeight: "bold", color: "#035E6B", textAlign: "center" },
  podioSubtitle: { fontSize: scaleDP(14), color: "#6B7280", marginTop: scaleDP(4) },
  top3Container: { flexDirection: "row", justifyContent: "center", alignItems: "flex-end", marginBottom: scaleDP(16) },
  medalBox:      { alignItems: "center", marginHorizontal: scaleDP(10), padding: scaleDP(14), borderRadius: scaleDP(14), backgroundColor: "#FFFFFF", width: scaleDP(150), height: scaleDP(180), justifyContent: "center" }  /* tamaño fijo: no crece con el nombre */,
  medalEmoji:    { marginBottom: scaleDP(4) },
  medalName:     { color: "#4C4C4C", fontSize: scaleDP(13), fontWeight: "bold", textAlign: "center" },
  medalScore:    { color: "#035E6B", fontSize: scaleDP(16), fontWeight: "bold", marginTop: scaleDP(4) },
  podioListTitle:   { color: "#6B7280", fontSize: scaleDP(12), fontWeight: "bold", marginBottom: scaleDP(6), textTransform: "uppercase", letterSpacing: 1 },
  podioList:        { maxHeight: scaleDP(180), marginBottom: scaleDP(8) },
  podioEmpty:       { color: "#6B7280", fontSize: scaleDP(12), textAlign: "center", paddingVertical: scaleDP(14) },
  playerRow:        { flexDirection: "row", alignItems: "center", padding: scaleDP(10), backgroundColor: "#FFFFFF", borderRadius: scaleDP(10), marginBottom: scaleDP(6) },
  playerRank:       { color: "#4C4C4C", fontSize: scaleDP(14), fontWeight: "bold", width: scaleDP(36) },
  playerName:       { color: "#4C4C4C", fontSize: scaleDP(14), flex: 1 },
  playerScore:      { color: "#035E6B", fontSize: scaleDP(14), fontWeight: "bold" },
  playerNoResponse: { color: "#6B7280", fontSize: scaleDP(11), fontStyle: "italic" },
  podioBtn:         { paddingVertical: scaleDP(10), borderRadius: scaleDP(10), alignItems: "center" },
  podioBtnText:     { color: "#1a1a2e", fontWeight: "bold", fontSize: scaleDP(14) },
});