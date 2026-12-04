-- Limpieza antes del lanzamiento oficial: borra TODOS los participantes y su
-- avance. NO toca el contenido del juego (preguntas, imágenes, islas, niveles)
-- ni los administradores.
--
-- Uso (Azure portal > AGP_RRHH > Editor de consultas, o SSMS):
--   1) Ejecutar tal cual: muestra cuántas filas hay y DESHACE todo (simulación).
--   2) Si los números cuadran, cambiar @APLICAR a 1 y ejecutar de nuevo.
--
-- Se usa DELETE (no TRUNCATE) a propósito: no reinicia USUARIO_KEY, así una
-- tablet que aún tenga guardado un usuario viejo no cae en el de otra persona.

DECLARE @APLICAR BIT = 0;

SET XACT_ABORT ON;
BEGIN TRANSACTION;

SELECT 'ANTES' AS momento,
  (SELECT COUNT(*) FROM dbo.Onboarding_Usuarios_NEW)     AS usuarios,
  (SELECT COUNT(*) FROM dbo.Onboarding_Resultados_Nivel) AS resultados_nivel,
  (SELECT COUNT(*) FROM dbo.Onboarding_Resultados_Isla)  AS resultados_isla,
  (SELECT COUNT(*) FROM dbo.Onboarding_Intentos_Nivel)   AS intentos_nivel,
  (SELECT COUNT(*) FROM dbo.Onboarding_Respuestas)       AS respuestas;

-- Hijas primero, usuarios al final.
IF OBJECT_ID('dbo.Onboarding_Detalle_Respuestas') IS NOT NULL
  DELETE FROM dbo.Onboarding_Detalle_Respuestas;   -- detalle por pregunta (2026-12-04)
DELETE FROM dbo.Onboarding_Respuestas;
DELETE FROM dbo.Onboarding_Intentos_Nivel;
DELETE FROM dbo.Onboarding_Resultados_Nivel;
DELETE FROM dbo.Onboarding_Resultados_Isla;
DELETE FROM dbo.Onboarding_Usuarios_NEW;

SELECT 'DESPUES' AS momento,
  (SELECT COUNT(*) FROM dbo.Onboarding_Usuarios_NEW)     AS usuarios,
  (SELECT COUNT(*) FROM dbo.Onboarding_Resultados_Nivel) AS resultados_nivel,
  (SELECT COUNT(*) FROM dbo.Onboarding_Resultados_Isla)  AS resultados_isla,
  (SELECT COUNT(*) FROM dbo.Onboarding_Intentos_Nivel)   AS intentos_nivel,
  (SELECT COUNT(*) FROM dbo.Onboarding_Respuestas)       AS respuestas;

IF @APLICAR = 1
BEGIN
  COMMIT;
  PRINT 'APLICADO: participantes y avance borrados.';
END
ELSE
BEGIN
  ROLLBACK;
  PRINT 'SIMULACION: no se borró nada. Cambiar @APLICAR a 1 para aplicar.';
END
