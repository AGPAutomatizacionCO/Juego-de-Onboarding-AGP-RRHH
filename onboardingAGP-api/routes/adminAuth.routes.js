const express = require("express");
const router = express.Router();

const adminAuthController = require("../controllers/adminAuth.controller");
const IslasController = require("../controllers/IslasController");
const { requireAdmin, cerrarSesion } = require("../middleware/adminSesion");

// LOGIN (queda accesible por /admin/auth/login)
router.post("/login", adminAuthController.login);

// Todo lo que sigue exige la llave de sesión del login (ver middleware/adminSesion.js).
router.use(requireAdmin);

// CERRAR SESIÓN (la llave deja de servir)
router.post("/logout", cerrarSesion);

// EDITOR (queda accesible por /api/admin/niveles/:nivelKey/editor)
router.get("/niveles/:nivelKey/editor", adminAuthController.getNivelEditor);
router.put("/niveles/:nivelKey/editor", adminAuthController.updateNivelEditor);

// RESULTADOS (queda accesible por /api/admin/resultados/detalle)
router.get("/resultados/detalle", adminAuthController.getResultadosDetalle);

// REINTENTO (queda accesible por /api/admin/resultados/reintento)
router.post("/resultados/reintento", adminAuthController.setReintentoHabilitado);

// RESULTADOS RESUMEN (queda accesible por /api/admin/resultados/resumen)
router.get("/resultados/resumen", adminAuthController.getResultadosResumen);

// REPORTE COMPLETO (cohortes + participantes + islas/niveles)
router.get("/reportes/completo", adminAuthController.getReporteCompleto);

// ISLAS EXTRA POR ONBOARDING (queda accesible por /api/admin/onboarding/:numero/islas-extra)
router.get("/onboarding/:numero/islas-extra", IslasController.getIslasExtra);
router.put("/onboarding/:numero/islas-extra", IslasController.setIslasExtra);

module.exports = router;
