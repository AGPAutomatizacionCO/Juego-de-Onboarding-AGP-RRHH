const { sql, getPool } = require("../../config/db");
const { obtenerPreguntasEvaluacion } = require("../../models/niveles/evaluacionFinal.model");
const { incrementarIntento } = require("../../models/intentos.model");
const { APROBADO_MIN } = require("../../config/aprobado");
const { valorColumna, existeColumna } = require("../../models/columnasNivel");
const { borrarDetalle } = require("./detalle.controller");

const TABLA_RESULTADOS = "dbo.Onboarding_Resultados_Nivel";
const TABLA_USUARIOS = "dbo.Onboarding_Usuarios_NEW";

const toInt = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

// ✅ GET para obtener las preguntas de evaluación desde la BD
async function getPreguntasEvaluacion(req, res) {
  try {
    const nivelKey = toInt(req.params.nivelKey);

    if (!nivelKey) {
      return res.status(400).json({
        success: false,
        message: "nivelKey inválido",
      });
    }

    const preguntas = await obtenerPreguntasEvaluacion(nivelKey);

    if (!preguntas || preguntas.length === 0) {
      return res.json({
        success: true,
        data: {
          nivelKey,
          preguntas: [],
          message: "No hay preguntas en la base de datos para este nivel",
        },
      });
    }

    return res.json({
      success: true,
      data: {
        nivelKey,
        preguntas: preguntas,
      },
    });
  } catch (e) {
    console.error("getPreguntasEvaluacion", e);
    return res.status(500).json({
      success: false,
      message: "Error obteniendo preguntas de Evaluación",
    });
  }
};

exports.upsertResultado = async function upsertResultado(req, res) {
  try {
    const { usuarioKey, nivelKey, puntaje, mismatches, livesLeft, tiempoSegundos } = req.body;

    const uk = Number(usuarioKey);
    const nk = Number(nivelKey);
    const pct = Number(puntaje);

    if (!Number.isFinite(uk) || uk <= 0) {
      return res.status(400).json({ success: false, message: "usuarioKey inválido" });
    }
    if (!Number.isFinite(nk) || nk <= 0) {
      return res.status(400).json({ success: false, message: "nivelKey inválido" });
    }
    if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
      return res.status(400).json({ success: false, message: "puntaje inválido" });
    }

    const pool = await getPool();

    // Errores y vidas son opcionales: si la pantalla no los envia se guarda NULL, no 0.
    const mm = await valorColumna(pool, "MISMATCHES", mismatches);
    const ll = await valorColumna(pool, "LIVES_LEFT", livesLeft);
    // Duración medida por la app (solo la evaluación final la envía). Si la
    // columna aún no existe en la BD, simplemente no se guarda.
    const ts = Number(tiempoSegundos);
    const conTiempo = await existeColumna(pool, "TIEMPO_SEGUNDOS");
    const tiempo = Number.isFinite(ts) && ts >= 0 ? Math.round(ts) : null;
    const aprobado = pct >= APROBADO_MIN ? 1 : 0;   // criterio unico: 70 % o mas
    // El conteo de intentos vive aparte (sobrevive al borrado de consumirReintento).
    const intento = await incrementarIntento(uk, nk);

    const check = await pool
      .request()
      .input("usuarioKey", sql.Int, uk)
      .input("nivelKey", sql.Int, nk)
      .query(`
        SELECT TOP 1 1 AS ok
        FROM ${TABLA_RESULTADOS}
        WHERE USUARIO_KEY = @usuarioKey
          AND NIVELES_KEY = @nivelKey
      `);

    if (check.recordset?.length) {
      await pool
        .request()
        .input("usuarioKey", sql.Int, uk)
        .input("nivelKey", sql.Int, nk)
        .input("puntaje", sql.Int, pct)
        .input("aprobado", sql.Bit, aprobado)
        .input("intento", sql.Int, intento)
        .input("mismatches", sql.Int, mm)
        .input("livesLeft", sql.Int, ll)
        .input("tiempo", sql.Int, tiempo)
        .query(`
          UPDATE ${TABLA_RESULTADOS}
          SET PUNTAJE = @puntaje,
              FECHA = GETDATE(),
              APROBADO = @aprobado,
              INTENTO = @intento,
              MISMATCHES = @mismatches,
              LIVES_LEFT = @livesLeft${conTiempo ? ", TIEMPO_SEGUNDOS = @tiempo" : ""}
          WHERE USUARIO_KEY = @usuarioKey
            AND NIVELES_KEY = @nivelKey
        `);
    } else {
      await pool
        .request()
        .input("usuarioKey", sql.Int, uk)
        .input("nivelKey", sql.Int, nk)
        .input("puntaje", sql.Int, pct)
        .input("aprobado", sql.Bit, aprobado)
        .input("intento", sql.Int, intento)
        .input("mismatches", sql.Int, mm)
        .input("livesLeft", sql.Int, ll)
        .input("tiempo", sql.Int, tiempo)
        .query(`
          INSERT INTO ${TABLA_RESULTADOS}
            (USUARIO_KEY, NIVELES_KEY, PUNTAJE, APROBADO, INTENTO, MISMATCHES, LIVES_LEFT, FECHA${conTiempo ? ", TIEMPO_SEGUNDOS" : ""})
          VALUES
            (@usuarioKey, @nivelKey, @puntaje, @aprobado, @intento, @mismatches, @livesLeft, GETDATE()${conTiempo ? ", @tiempo" : ""})
        `);
    }

    // ✅ Si terminó la evaluación final del nivel 5, desbloquear siguiente isla
    if (nk >= 5) {
      // Actualizar progreso del usuario
      await pool
        .request()
        .input("usuarioKey", sql.Int, uk)
        .input("nuevoNivel", sql.Int, nk)
        .query(`
          UPDATE ${TABLA_USUARIOS}
          SET USUARIO_PROGRESO_NIVEL =
            CASE
              WHEN ISNULL(USUARIO_PROGRESO_NIVEL, 1) < @nuevoNivel THEN @nuevoNivel
              ELSE ISNULL(USUARIO_PROGRESO_NIVEL, 1)
            END
          WHERE USUARIO_KEY = @usuarioKey
        `);

      // Calcular siguiente isla (isla 1 = niveles 1-5, isla 2 = niveles 6-10, etc.)
      const siguienteIsla = Math.floor((nk - 1) / 5) + 1;
      
      await pool
        .request()
        .input("usuarioKey", sql.Int, uk)
        .input("siguienteIsla", sql.Int, siguienteIsla + 1)
        .query(`
          UPDATE ${TABLA_USUARIOS}
          SET USUARIO_PROGRESO_ISLA =
            CASE
              WHEN ISNULL(USUARIO_PROGRESO_ISLA, 1) < @siguienteIsla THEN @siguienteIsla
              ELSE ISNULL(USUARIO_PROGRESO_ISLA, 1)
            END
          WHERE USUARIO_KEY = @usuarioKey
        `);
    }

    return res.json({
      success: true,
      message: "Resultado guardado",
      data: {
        usuarioKey: uk,
        nivelKey: nk,
        puntaje: pct,
      },
    });
  } catch (e) {
    console.error("upsertResultado:", e);
    return res.status(500).json({
      success: false,
      message: "Error guardando resultado",
    });
  }
}

exports.getResultado = async function getResultado(req, res) {
  try {
    const { usuarioKey, nivelKey } = req.params;

    const pool = await getPool();

    const r = await pool
      .request()
      .input("usuarioKey", sql.Int, Number(usuarioKey))
      .input("nivelKey", sql.Int, Number(nivelKey))
      .query(`
        SELECT TOP 1 PUNTAJE, APROBADO, FECHA, REINTENTO_HABILITADO
        FROM ${TABLA_RESULTADOS}
        WHERE USUARIO_KEY = @usuarioKey
          AND NIVELES_KEY = @nivelKey
        ORDER BY FECHA DESC
      `);

    const row = r.recordset?.[0];

    return res.json({
      success: true,
      data: row ? {
        puntaje: row.PUNTAJE,
        aprobado: row.APROBADO === true || row.APROBADO === 1,
        fecha: row.FECHA,
        reintentoHabilitado: row.REINTENTO_HABILITADO === true || row.REINTENTO_HABILITADO === 1,
      } : null,
    });
  } catch (e) {
    console.error("getResultado:", e);
    return res.status(500).json({
      success: false,
      message: "Error consultando resultado",
    });
  }
}

// ✅ El jugador consume su propio permiso de reintento justo al pulsar "Comenzar"
// (nunca antes) — así el admin puede togglear el permiso libremente sin riesgo de
// interrumpir una evaluación que ya está en curso.
//
// Al consumirse se BORRA la fila de resultado (no se resetea a PUNTAJE=0):
// un UPDATE-reset dejaba una fila real con PUNTAJE=0 que el resto del
// sistema (getResultadosPorUsuario, el reporte admin, etc.) no puede
// distinguir de "completó el nivel con 0%" — si el jugador presionaba
// "Volver" sin terminar, el nivel quedaba marcado como reprobado en vez de
// "no completado". Borrando la fila, el nivel vuelve a verse exactamente
// como si nunca se hubiera jugado.
//
// El conteo total de INTENTO no vive en esta fila — se guarda aparte en
// Onboarding_Intentos_Nivel (ver models/intentos.model.js) precisamente
// para sobrevivir a este borrado. No se toca aquí; lo incrementa el propio
// nivel al guardar el resultado nuevo (ver upsertResultadoNivel/
// visual.model.js y sus equivalentes de recordemos/social).
exports.consumirReintento = async function consumirReintento(req, res) {
  try {
    const { usuarioKey, nivelKey } = req.body;
    const uk = toInt(usuarioKey);
    const nk = toInt(nivelKey);

    if (!uk || !nk) {
      return res.status(400).json({ success: false, message: "usuarioKey y nivelKey son requeridos" });
    }

    const pool = await getPool();
    await pool
      .request()
      .input("usuarioKey", sql.Int, uk)
      .input("nivelKey", sql.Int, nk)
      .query(`
        DELETE FROM ${TABLA_RESULTADOS}
        WHERE USUARIO_KEY = @usuarioKey
          AND NIVELES_KEY = @nivelKey
      `);
    await borrarDetalle(pool, uk, nk);

    return res.json({ success: true });
  } catch (e) {
    console.error("consumirReintento:", e);
    return res.status(500).json({ success: false, message: "Error consumiendo reintento" });
  }
}

exports.getPodio = async function getPodio(req, res) {
  try {
    const { nivelKey, numeroOnboarding } = req.query; // ← AGREGAR numeroOnboarding
    if (!nivelKey) {
      return res.status(400).json({ success: false, message: "Falta nivelKey" });
    }
    if (!numeroOnboarding) {
      return res.status(400).json({ success: false, message: "Falta numeroOnboarding" });
    }
    const { getPodioAllUsers } = require("../../models/niveles/evaluacionFinal.model");
    const rows = await getPodioAllUsers({
      nivelKey: Number(nivelKey),
      numeroOnboarding: Number(numeroOnboarding), // ← AGREGAR
    });
    return res.json({ success: true, data: rows });
  } catch (e) {
    console.error("getPodio:", e);
    return res.status(500).json({ success: false, message: "Error consultando podio" });
  }
}

// ✅ Podio calculado con el desempeño completo de la isla (los N niveles que la componen),
// no solo la evaluación final. Solo entran al ranking quienes completaron todos los niveles;
// el resto queda como "aún no responde", igual que hoy. Desempate: menor tiempo total (FECHA
// del primer al último nivel completado de la isla).
exports.getPodioIsla = async function getPodioIsla(req, res) {
  try {
    const { islaKey, numeroOnboarding } = req.query;
    if (!islaKey) {
      return res.status(400).json({ success: false, message: "Falta islaKey" });
    }
    if (!numeroOnboarding) {
      return res.status(400).json({ success: false, message: "Falta numeroOnboarding" });
    }
    const { getPodioIsla: getPodioIslaModel } = require("../../models/niveles/evaluacionFinal.model");
    const rows = await getPodioIslaModel({
      islaKey: Number(islaKey),
      numeroOnboarding: Number(numeroOnboarding),
    });
    return res.json({ success: true, data: rows });
  } catch (e) {
    console.error("getPodioIsla:", e);
    return res.status(500).json({ success: false, message: "Error consultando podio de isla" });
  }
}


exports.getResultadoIsla = async function getResultadoIsla(req, res) {
  try {
    const { usuarioKey, islaKey } = req.params;

    const pool = await getPool();

    // Calcular rango de niveles para la isla
    const nivelMin = (islaKey - 1) * 5 + 1;
    const nivelMax = islaKey * 5;

    // Obtener promedio de los últimos intentos de cada nivel de la isla
    const r = await pool
      .request()
      .input("usuarioKey", sql.Int, Number(usuarioKey))
      .input("nivelMin", sql.Int, nivelMin)
      .input("nivelMax", sql.Int, nivelMax)
      .query(`
        SELECT AVG(CAST(PUNTAJE AS FLOAT)) as promedio
        FROM ${TABLA_RESULTADOS} r1
        WHERE r1.USUARIO_KEY = @usuarioKey
          AND r1.NIVELES_KEY BETWEEN @nivelMin AND @nivelMax
          AND r1.FECHA = (
            SELECT MAX(r2.FECHA)
            FROM ${TABLA_RESULTADOS} r2
            WHERE r2.USUARIO_KEY = r1.USUARIO_KEY
              AND r2.NIVELES_KEY = r1.NIVELES_KEY
          )
      `);

    const promedio = r.recordset?.[0]?.promedio;

    return res.json({
      success: true,
      data: promedio != null ? {
        porcentaje: Math.round(promedio),
        aprobado: promedio >= 80,
      } : null,
    });
  } catch (e) {
    console.error("getResultadoIsla:", e);
    return res.status(500).json({
      success: false,
      message: "Error consultando resultado de isla",
    });
  }
}

module.exports = {
  getPreguntasEvaluacion,
  upsertResultado: exports.upsertResultado,
  getResultado: exports.getResultado,
  getResultadoIsla: exports.getResultadoIsla,
  getPodio: exports.getPodio,
  getPodioIsla: exports.getPodioIsla,
  consumirReintento: exports.consumirReintento,
};