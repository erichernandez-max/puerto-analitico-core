# Estado Actual (Actualizar al final de cada sesión)
**Fecha:** 02 de Diciembre de 2026
**Sesión de Antigravity:** Completada refactorización visual de créditos tipados (Admin + Usuario).
**Última tarea realizada:** El sistema ahora maneja créditos tipados visualmente separados sin sumar horas incompatibles: `AjusteSaldoModal.tsx` convierte paquetes de Medio Turno (1 = 36h) y Consultorio Completo (1 = 72h), `UsuariosTable.tsx` muestra columna Email compacta (copiar/enviar con tooltip) y pills separadas por tipo, y `Header.tsx` de Usuario muestra etiquetas separadas por tipo (`Sueltas`, `Bloques`, `Turno`, `Completo`) con su vencimiento semanal.
**Estado del código:** Compilado (`apps/usuario` y `apps/admin`) y validado con tests unitarios (21/21). Listo para subir a Hostinger.
**Bug pendiente:** Login de Google (Nextend) entra en loop por cookies/caché de LiteSpeed. No se ha tocado el código de login.
**Próximo paso exacto:** Abordar F7.3 (arreglar el loop de Nextend Social Login).