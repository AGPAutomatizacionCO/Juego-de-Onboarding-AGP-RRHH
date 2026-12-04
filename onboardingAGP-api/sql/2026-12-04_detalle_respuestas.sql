-- Detalle de respuestas por nivel (panel admin: "Respuestas del participante").
-- Una fila por usuario y nivel con el último intento; DETALLE es un JSON:
--   [{ "pregunta": "...", "respuesta": "...", "correcta": "...", "ok": true }, ...]
-- Ejecutar contra AGP_RRHH antes de desplegar el backend con esta función.
-- No tiene IDENTITY: la llave es (USUARIO_KEY, NIVELES_KEY).

IF NOT EXISTS (
  SELECT 1 FROM sys.tables
  WHERE name = 'Onboarding_Detalle_Respuestas' AND schema_id = SCHEMA_ID('dbo')
)
BEGIN
  CREATE TABLE dbo.Onboarding_Detalle_Respuestas (
    USUARIO_KEY INT           NOT NULL,
    NIVELES_KEY INT           NOT NULL,
    DETALLE     NVARCHAR(MAX) NOT NULL,
    FECHA       DATETIME2     NOT NULL CONSTRAINT DF_Onboarding_Detalle_Respuestas_FECHA DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_Onboarding_Detalle_Respuestas PRIMARY KEY (USUARIO_KEY, NIVELES_KEY)
  );
END
