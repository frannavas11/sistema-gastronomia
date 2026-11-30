# Sistema Gastronómico - Carta Digital y Pedidos por WhatsApp

Plataforma SaaS para comercios gastronómicos orientada a resolver pedidos con cero fricción y sin intermediarios:
- **Catálogo público mobile-first** por comercio (`/[storeSlug]`).
- **Personalización dinámica de productos**, modificadores, adicionales y opciones obligatorias/opcionales.
- **Carrito persistente** sincronizado en el dispositivo (`Zustand` + `localStorage`).
- **Checkout seguro y recálculo de precios en el servidor** (`POST /api/orders` con `service_role`).
- **Disparo automático de pedidos formateados a WhatsApp** (`wa.me`).

## Stack Tecnológico

- **Framework:** [Next.js](https://nextjs.org/) (App Router, Server Components, Route Handlers)
- **Lenguaje:** TypeScript estricto
- **Estilos:** [Tailwind CSS](https://tailwindcss.com/)
- **Base de datos & Auth:** [Supabase](https://supabase.com/) (PostgreSQL + RLS)
- **Gestión de estado:** [Zustand](https://github.com/pmndrs/zustand)
- **Iconos:** [Lucide React](https://lucide.dev/)

## Configuración y Desarrollo

1. **Clonar repositorio e instalar dependencias:**
   ```bash
   npm install
   ```

2. **Configurar variables de entorno:**
   Copia el archivo `.env.example` como `.env.local` y completa con las credenciales de tu proyecto Supabase:
   ```bash
   cp .env.example .env.local
   ```

3. **Ejecutar en desarrollo:**
   ```bash
   npm run dev
   ```
   Abre [http://localhost:3000](http://localhost:3000) en tu navegador.

4. **Compilar para producción:**
   ```bash
   npm run build
   ```

## Snapshot del esquema (`supabase/schema.sql`)

`npm run db:dump` exporta el schema `public` sin datos: tablas, constraints, índices, funciones, triggers, policies RLS y permisos. Correrlo después de cada migración y revisar el diff.

**Requisito (una sola vez):** `pg_dump` de versión igual o mayor a la de Postgres del proyecto. No usamos `supabase db dump` porque necesita Docker. En Windows, sólo las herramientas de línea de comandos:

```powershell
winget install --id PostgreSQL.PostgreSQL.17 -e --override "--mode unattended --enable-components commandlinetools --disable-components server,pgAdmin,stackbuilder"
```

**Exportar** (PowerShell; pide la connection string oculta y no queda en el historial). Copiarla de Supabase → Connect → **Session pooler** (puerto 5432), con la contraseña ya reemplazada y sus caracteres especiales codificados (`@` → `%40`, `#` → `%23`):

```powershell
$s = Read-Host "Connection string" -AsSecureString
$env:SUPABASE_DB_URL = [Net.NetworkCredential]::new("", $s).Password
npm run db:dump
Remove-Item Env:SUPABASE_DB_URL; Remove-Variable s
```

### Restaurar desde cero en un proyecto nuevo

1. **Crear el proyecto** en Supabase (vacío, misma versión mayor de Postgres o superior) y, si el original usaba extensiones adicionales, habilitarlas en Database → Extensions.
2. **Ejecutar el SQL** en el SQL Editor, en dos consultas separadas y en este orden: `supabase/schema.sql` y después `supabase/post-restore.sql` (bucket y policies de Storage, Realtime, verificación final: `stores_write = false` y `rls_off = 0`). No ejecutar además las migraciones: el snapshot ya las incluye.
3. **Conectar la app**: poner URL y claves nuevas en `.env.local` y en el hosting, crear en Authentication el usuario de `SUPERADMIN_EMAIL` y dar de alta los locales desde `/superadmin`.

El snapshot no incluye datos, usuarios de Auth, archivos de Storage ni triggers sobre `auth.users`: no reemplaza a un backup.
