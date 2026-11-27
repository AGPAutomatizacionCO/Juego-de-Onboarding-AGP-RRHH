-- Islas abiertas fuera del orden lineal para todo un onboarding (panel admin).
-- Una fila = la isla ISLAS_KEY queda abierta para todos los participantes del
-- onboarding NUMERO_ONBOARDING, presentes y futuros, sin tocar sus puntajes.
-- Ejecutar contra AGP_RRHH antes de desplegar el backend con esta función.

IF NOT EXISTS (
  SELECT 1 FROM sys.tables
  WHERE name = 'Onboarding_Islas_Extra' AND schema_id = SCHEMA_ID('dbo')
)
BEGIN
  CREATE TABLE dbo.Onboarding_Islas_Extra (
    NUMERO_ONBOARDING INT NOT NULL,
    ISLAS_KEY         INT NOT NULL,
    CONSTRAINT PK_Onboarding_Islas_Extra PRIMARY KEY (NUMERO_ONBOARDING, ISLAS_KEY)
  );
END
