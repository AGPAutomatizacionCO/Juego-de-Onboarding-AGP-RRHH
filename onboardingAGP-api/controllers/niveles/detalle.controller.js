const { sql, getPool } = require("../../config/db");

const TABLA = "dbo.Onboarding_Detalle_Respuestas";
const MAX_ITEMS = 300;
const MAX_TXT = 500;

const txt = (v) => String(v ?? "").slice(0, MAX_TXT);

// POST /api/niveles/detalle  { usuarioKey, nivelKey, items: [{ pregunta, respuesta, correcta, ok }] }
// Guarda (reemplaza) el detalle del último intento del nivel.
exports.guardarDetalle = async function guardarDetalle(req, res) {
  try {
    const uk = Number(req.body?.usuarioKey);
    const nk = Number(req.body?.nivelKey);
    const items = req.body?.items;
    if (!Number.isInteger(uk) || uk <= 0 || !Number.isInteger(nk) || nk <= 0 || !Array.isArray(items) || !items.length) {
      return res.status(400).json({ success: false, message: "usuarioKey, nivelKey e items son requeridos" });
    }
    const detalle = JSON.stringify(items.slice(0, MAX_ITEMS).map((it) => ({
      pregunta: txt(it?.pregunta),
      respuesta: txt(it?.respuesta),
      correcta: txt(it?.correcta),
      ok: it?.ok === true,
    })));

    const pool = await getPool();
    await pool.request()
      .input("uk", sql.Int, uk)
      .input("nk", sql.Int, nk)
      .input("det", sql.NVarChar(sql.MAX), detalle)
      .query(`
        UPDATE ${TABLA} SET DETALLE = @det, FECHA = SYSUTCDATETIME()
        WHERE USUARIO_KEY = @uk AND NIVELES_KEY = @nk;
        IF @@ROWCOUNT = 0
          INSERT INTO ${TABLA} (USUARIO_KEY, NIVELES_KEY, DETALLE) VALUES (@uk, @nk, @det);
      `);
    return res.json({ success: true });
  } catch (e) {
    console.error("guardarDetalle:", e);
    return res.status(500).json({ success: false, message: "Error guardando el detalle" });
  }
};

// Lee el detalle guardado; [] si no hay o si la tabla aún no existe.
exports.leerDetalle = async function leerDetalle(pool, uk, nk) {
  try {
    const r = await pool.request()
      .input("uk", sql.Int, uk)
      .input("nk", sql.Int, nk)
      .query(`SELECT DETALLE FROM ${TABLA} WHERE USUARIO_KEY = @uk AND NIVELES_KEY = @nk`);
    const items = JSON.parse(r.recordset?.[0]?.DETALLE || "[]");
    return Array.isArray(items) ? items : [];
  } catch {
    return [];
  }
};

// Borra el detalle (al consumir un reintento). No falla si la tabla no existe.
exports.borrarDetalle = async function borrarDetalle(pool, uk, nk) {
  try {
    await pool.request()
      .input("uk", sql.Int, uk)
      .input("nk", sql.Int, nk)
      .query(`DELETE FROM ${TABLA} WHERE USUARIO_KEY = @uk AND NIVELES_KEY = @nk`);
  } catch { /* tabla aún no creada */ }
};
