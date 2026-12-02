# Mapa de Arquitectura
## Backend (puerto-core)
- `src/Rest/`: Controladores de la API REST (`ReservasController`, `AdminController`, `MeController`, `AuthController`).
- `src/Services/SaldoManager.php`: Cerebro financiero (FIFO, saldos, devoluciones).
- `src/Database/Migrator.php`: Migraciones de BD (dbDelta).
- `src/Config/Constants.php`: Nombres de tablas y constantes.

## Frontend (apps/)
- `apps/usuario/`: App de terapeutas. Componentes clave: `WeeklyCalendar.tsx`, `BookingModal.tsx`, `SaldosOverview.tsx`.
- `apps/admin/`: App de administración. Componentes clave: `UsuariosPage.tsx`, `BloqueosPage.tsx`, `ConfiguracionPage.tsx`.

## Reglas de Integración
- La sesión usa cookies de WordPress + Nonce (`wp_rest`).
- El Login usa Nextend Social Login (Google OAuth).
- Los assets compilados viven en `wp-content/uploads/puerto-app/`.