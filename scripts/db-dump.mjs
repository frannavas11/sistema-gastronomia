// Exporta el esquema `public` (sin datos) a supabase/schema.sql usando pg_dump nativo.
// Uso: definir SUPABASE_DB_URL en la terminal y correr `npm run db:dump` (ver README).
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUTPUT = path.join(ROOT, "supabase", "schema.sql");

function fail(message) {
  console.error(`db:dump: ${message}`);
  process.exit(1);
}

function findPgDump() {
  if (process.env.PG_DUMP) return process.env.PG_DUMP;
  // El instalador de Windows no agrega pg_dump al PATH: se usa la versión más nueva.
  const base = path.join(process.env.ProgramFiles ?? "", "PostgreSQL");
  if (process.platform === "win32" && existsSync(base)) {
    const versions = readdirSync(base).sort((a, b) => Number.parseInt(b, 10) - Number.parseInt(a, 10));
    for (const version of versions) {
      const candidate = path.join(base, version, "bin", "pg_dump.exe");
      if (existsSync(candidate)) return candidate;
    }
  }
  return "pg_dump";
}

function connectionEnv() {
  const raw = process.env.SUPABASE_DB_URL;
  if (!raw) fail("falta la variable SUPABASE_DB_URL (ver README).");

  // Nunca se imprime la URL: contiene la contraseña.
  let url;
  let user;
  let password;
  try {
    url = new URL(raw.trim());
    user = decodeURIComponent(url.username);
    password = decodeURIComponent(url.password);
  } catch {
    fail("SUPABASE_DB_URL no es válida. Codificá los caracteres especiales de la contraseña (@ → %40, # → %23, % → %25).");
  }
  if (!/^postgres(ql)?:$/.test(url.protocol)) fail("SUPABASE_DB_URL debe empezar con postgresql://");
  if (!user || !password) fail("SUPABASE_DB_URL no incluye usuario y contraseña.");
  if (url.port === "6543") fail("el puerto 6543 es el Transaction pooler; usá el Session pooler (puerto 5432).");

  // Por entorno y no por argumentos: así la contraseña no aparece en la lista de procesos.
  return {
    ...process.env,
    PGHOST: url.hostname,
    PGPORT: url.port || "5432",
    PGUSER: user,
    PGPASSWORD: password,
    PGDATABASE: url.pathname.slice(1) || "postgres",
    PGSSLMODE: url.searchParams.get("sslmode") ?? "require",
    PGCONNECT_TIMEOUT: "15",
    PGCLIENTENCODING: "UTF8",
  };
}

// Un proyecto nuevo puede otorgar permisos automáticos a anon/authenticated sobre cada tabla
// creada. pg_dump no los revoca, así que se perdería el REVOKE de escritura sobre `stores`.
const PREAMBLE = `-- GENERADO por "npm run db:dump". No editar a mano.
-- Esquema public, sin datos. Restaurar en un proyecto NUEVO y vacío; después ejecutar
-- supabase/post-restore.sql. Para bases existentes usar supabase/migrations/.

BEGIN;

-- Anula los permisos automáticos durante la restauración; los reales se aplican más abajo.
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM anon, authenticated, service_role;

`;

// Sentencias de una línea que el rol postgres no puede o no necesita ejecutar en Supabase.
const SKIP = [
  /^\\(un)?restrict /, // meta-comandos de psql: rompen el SQL Editor
  /^SET transaction_timeout /, // sólo PG17+
  /^CREATE SCHEMA public;/,
  /^COMMENT ON SCHEMA public /,
  /^ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin /,
  /^ALTER PUBLICATION /, // Realtime se configura en post-restore.sql
];

function toRestorable(sql) {
  const body = sql
    .replace(/\r\n/g, "\n")
    .split("\n")
    .filter((line) => !SKIP.some((pattern) => pattern.test(line)))
    .join("\n")
    // Un proyecto nuevo puede traer ya funciones de Supabase (ej. rls_auto_enable)
    .replace(/^CREATE FUNCTION /gm, "CREATE OR REPLACE FUNCTION ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return `${PREAMBLE}${body}\n\nCOMMIT;\n`;
}

const env = connectionEnv();
const result = spawnSync(
  findPgDump(),
  ["--schema-only", "--schema=public", "--no-owner", "--no-password"],
  { env, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, windowsHide: true },
);

if (result.error?.code === "ENOENT") fail("no se encontró pg_dump. Instalalo (ver README) o indicá su ruta en PG_DUMP.");
if (result.error) fail(result.error.message);
if (result.status !== 0) fail(`pg_dump falló:\n${result.stderr.trim()}`);
if (!result.stdout.includes("CREATE TABLE public.stores")) {
  fail("el dump no contiene public.stores: ¿es el proyecto correcto? No se modificó schema.sql.");
}

const schema = toRestorable(result.stdout);
const temp = `${OUTPUT}.tmp`;
writeFileSync(temp, schema, "utf8");
renameSync(temp, OUTPUT); // reemplazo atómico: un fallo no deja el snapshot a medias

const count = (pattern) => (schema.match(pattern) ?? []).length;
console.log(
  `supabase/schema.sql generado: ${count(/^CREATE TABLE /gm)} tablas, ` +
    `${count(/^CREATE (UNIQUE )?INDEX /gm)} índices, ${count(/^CREATE OR REPLACE FUNCTION /gm)} funciones, ` +
    `${count(/^CREATE TRIGGER /gm)} triggers, ${count(/^CREATE POLICY /gm)} policies.`,
);
if (result.stderr.trim()) console.warn(result.stderr.trim());
