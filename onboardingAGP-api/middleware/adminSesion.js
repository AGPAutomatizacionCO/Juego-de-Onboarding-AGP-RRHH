// Protección provisional del panel de administración (/api/admin/*), hasta la
// integración con CT HUB (Entra + rol onboarding/admin).
// El login de admin entrega una llave de sesión; las rutas de admin la exigen
// en "Authorization: Bearer <llave>".
// ponytail: sesiones e intentos en memoria de un solo proceso; si el App Service
// se reinicia, el admin vuelve a iniciar sesión. Pasar a Entra/CT HUB lo reemplaza.
const crypto = require("crypto");

const DURACION_MS = 12 * 60 * 60 * 1000;
const sesiones = new Map(); // llave -> vence (epoch ms)

const llaveDe = (req) => (/^Bearer ([0-9a-f]{64})$/.exec(req.headers.authorization || "") || [])[1];

exports.crearSesion = function crearSesion() {
  const ahora = Date.now();
  for (const [llave, vence] of sesiones) if (vence < ahora) sesiones.delete(llave);
  const llave = crypto.randomBytes(32).toString("hex");
  sesiones.set(llave, ahora + DURACION_MS);
  return llave;
};

exports.requireAdmin = function requireAdmin(req, res, next) {
  const llave = llaveDe(req);
  const vence = llave && sesiones.get(llave);
  if (!vence || vence < Date.now()) {
    if (llave) sesiones.delete(llave);
    return res.status(401).json({
      success: false,
      sesionVencida: true,
      message: "Sesión de administrador vencida o inválida. Inicia sesión de nuevo.",
    });
  }
  next();
};

// POST /api/admin/logout (detrás de requireAdmin): la llave deja de servir.
exports.cerrarSesion = function cerrarSesion(req, res) {
  sesiones.delete(llaveDe(req));
  res.json({ success: true });
};

// Límite de intentos: 5 fallos seguidos de un mismo usuario lo bloquean 15 min.
// ponytail: por usuario; quien conozca un usuario puede bloquearlo 15 min.
const MAX_FALLOS = 5;
const BLOQUEO_MS = 15 * 60 * 1000;
const fallos = new Map(); // usuario -> { n, hasta }

exports.loginBloqueado = (usuario) => {
  const f = fallos.get(usuario);
  return !!f && f.n >= MAX_FALLOS && f.hasta > Date.now();
};

exports.registrarIntento = (usuario, ok) => {
  const ahora = Date.now();
  for (const [u, f] of fallos) if (f.hasta < ahora) fallos.delete(u);
  if (ok) return void fallos.delete(usuario);
  const f = fallos.get(usuario);
  fallos.set(usuario, { n: (f ? f.n : 0) + 1, hasta: ahora + BLOQUEO_MS });
};

// Contraseñas de admin: "scrypt$<sal>$<hash>" en base64 (76 caracteres; la
// columna es varchar(100)). Las heredadas en texto plano se siguen aceptando
// y el login las cifra (ver adminAuth.controller.js).
exports.cifrarPassword = (pass) => {
  const sal = crypto.randomBytes(16);
  return `scrypt$${sal.toString("base64")}$${crypto.scryptSync(pass, sal, 32).toString("base64")}`;
};

exports.passwordCoincide = (pass, guardada) => {
  const igual = (a, b) => a.length === b.length && crypto.timingSafeEqual(a, b);
  if (!guardada.startsWith("scrypt$")) return igual(Buffer.from(pass), Buffer.from(guardada));
  const [, sal, hash] = guardada.split("$");
  const esperado = Buffer.from(hash || "", "base64");
  return esperado.length > 0 && igual(crypto.scryptSync(pass, Buffer.from(sal, "base64"), esperado.length), esperado);
};

// Autoprueba: node middleware/adminSesion.js
if (require.main === module) {
  const assert = require("assert");
  const correr = (auth) => {
    let estado = 200;
    exports.requireAdmin({ headers: { authorization: auth } }, { status: (s) => ({ json: () => { estado = s; } }) }, () => {});
    return estado;
  };
  const llave = exports.crearSesion();
  assert.strictEqual(correr(`Bearer ${llave}`), 200);
  assert.strictEqual(correr(undefined), 401);
  assert.strictEqual(correr("Bearer " + "0".repeat(64)), 401);
  assert.strictEqual(correr(llave), 401); // sin "Bearer "
  exports.cerrarSesion({ headers: { authorization: `Bearer ${llave}` } }, { json: () => {} });
  assert.strictEqual(correr(`Bearer ${llave}`), 401); // tras cerrar sesión

  for (let i = 0; i < 4; i++) exports.registrarIntento("ana", false);
  assert.strictEqual(exports.loginBloqueado("ana"), false);
  exports.registrarIntento("ana", false);
  assert.strictEqual(exports.loginBloqueado("ana"), true);
  exports.registrarIntento("ana", true);
  assert.strictEqual(exports.loginBloqueado("ana"), false);

  const h = exports.cifrarPassword("Clave#1");
  assert.ok(h.length <= 100);
  assert.strictEqual(exports.passwordCoincide("Clave#1", h), true);
  assert.strictEqual(exports.passwordCoincide("Clave#2", h), false);
  assert.strictEqual(exports.passwordCoincide("plana", "plana"), true); // heredada
  assert.strictEqual(exports.passwordCoincide("plan", "plana"), false);
  console.log("adminSesion OK");
}
