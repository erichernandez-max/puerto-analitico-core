# Backlog de Correcciones F7 y UX/UI (App Usuario)

## PARTE 1: Correcciones de Lógica de Negocio (Prioridad Alta)
El sistema actual confunde los "Paquetes Mensuales" con "Créditos por Hora".
- **Medio Turno:** 1 paquete = 36 horas/semana (no 1 hora). Caduca semanalmente. No acumulable.
- **Consultorio Completo:** 1 paquete = 72 horas/semana (no 1 hora). Caduca semanalmente. No acumulable.

**Acciones a corregir:**
1. **Header de Saldo:** Al mostrar "Turno 1h", debe interpretarse como "1 Paquete de Medio Turno (36h/sem)". El sistema debe calcular las horas restantes de la semana en curso.
2. **Botón Medio Turno:** Al activarlo, debe permitir seleccionar hasta 36 horas en la semana, en bloques consecutivos de mínimo 3 horas.
3. **Botón Día Completo:** Al activarlo, debe permitir bloquear un día entero (hasta 12 horas) o acumular hasta 72 horas en la semana.
4. **Jerarquía de Botones:** Hora Suelta y Bloque deben ser los botones principales (más usados). Medio Turno y Día Completo deben ser secundarios.

## PARTE 2: Mejoras UX/UI
1. **Tipografía:** Implementar la fuente `Inter` en toda la app.
2. **Sombras:** Reducir las sombras drásticamente. Solo botones principales (CTA) deben tener sombra.
3. **Bordes:** Cambiar los delineados de botones a gris claro (`border-gray-200`).
4. **Alineación:** Centrar los botones de navegación (Vista Semanal, Por Día).
5. **Botón "Hoy":** Darle un color de fondo destacado.
6. **Botones Consultorio:** Fondo con el color respectivo (Verde, Rosa, Azul, Negro, Café) y texto en blanco.
7. **Barra de Navegación:** Reservar a la izquierda (destacado). Mi Agenda y Mi Saldo a la derecha (destacados con fondo).
8. **Header de Créditos:** Siempre visible, mostrar "0" si no hay saldo.
9. **Slots de Hora:** Reducir el padding. Eliminar el texto repetido (dejar solo "8 a 9").