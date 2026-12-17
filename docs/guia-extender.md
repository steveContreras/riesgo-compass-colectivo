# Guía para extender Riesgo Compass (v0.1)

Para el equipo de Riesgos de CHN. Explica qué pueden cambiar ustedes mismos, cómo pedir o hacer un cambio de funcionalidad con ayuda de IA, y qué reglas protegen la herramienta. No hace falta saber programar.

## 1. Tres tipos de cambio

| Tipo | Ejemplos | Quién y dónde |
|---|---|---|
| **Datos** | Agregar una gerencia, un procedimiento o un tipo de evento; corregir nombres; cargar listados por CSV | Un administrador, en Admin → Catálogos. Sin código. |
| **Configuración** | Metodología de cada empresa (escalas, pesos, matriz 5×5, colores); roles de los usuarios; activar o desactivar entradas | Un administrador, en Admin. Sin código. |
| **Funcionalidad** | Un campo nuevo, otra regla de cálculo, criterios de impacto por tipo de riesgo, una pantalla o un reporte | Con una IA (Lovable o Copilot) y revisión de Tecnología antes de publicar. |

Antes de pedir código, pregúntense si es un dato o una configuración. Muchas necesidades se resuelven en Admin.

## 2. Cambios sin código

- **Catálogos:** en Admin → Catálogos, cada lista tiene "Importar CSV". Primero se ve una vista previa con las filas que se omitirán y el motivo, y nada se guarda hasta confirmar. Importar el mismo archivo otra vez actualiza; no duplica.
- **No se borra lo que ya se usa.** Una entrada usada por riesgos se desactiva: deja de aparecer para nuevos registros, pero se conserva en los existentes.
- **Usuarios:** los administradores asignan el rol y el departamento de cada persona.

## 3. Cómo pedir un cambio de funcionalidad

Escriban el pedido como para un colega nuevo. Una buena instrucción tiene cuatro partes:

1. **Qué:** el cambio, en una o dos frases.
2. **Por qué:** la necesidad del negocio. Ayuda a la IA a decidir bien los detalles.
3. **Qué no debe cambiar:** por ejemplo, "no cambies el cálculo del residual ni el historial".
4. **Listo cuando:** pruebas concretas que ustedes harán para aceptarlo.

Ejemplo:

> **Qué:** los riesgos tecnológicos se evalúan con cuatro criterios de impacto tecnológico, en lugar de los cuatro criterios generales.
> **Por qué:** en tecnología, el impacto económico y legal no describe bien el daño; necesitamos disponibilidad, integridad, confidencialidad y continuidad.
> **Qué no debe cambiar:** los demás tipos de riesgo siguen como hoy; el historial y los riesgos validados conservan su valoración.
> **Listo cuando:** al elegir "Tecnológico" aparecen los cuatro criterios nuevos; un riesgo operacional sigue mostrando los criterios generales; un riesgo validado antes del cambio muestra el mismo resultado que antes.

Un cambio por pedido. Si el pedido no cabe en una página, divídanlo.

## 4. Dónde hacer el cambio

Hay dos caminos. Tecnología decide cuál se permite en la red del banco.

- **Lovable** (como hoy): se escribe el pedido en el chat del proyecto y se prueba en la vista previa. Los cambios quedan en el repositorio git, y Tecnología los descarga para publicarlos en el servidor del banco.
- **Copia local con Copilot:** Tecnología instala la aplicación en un equipo del banco, se trabaja con Copilot sobre el código y los cambios se suben al repositorio del banco.

En ambos casos:

- Se trabaja sobre una copia de prueba, nunca directamente sobre la versión que usan las áreas.
- Tecnología revisa y publica. El equipo de Riesgos no publica directamente en producción.
- Cada cambio queda registrado en git: quién lo hizo, cuándo y qué cambió. Se puede volver atrás.

## 5. Reglas que no se rompen

El archivo `AGENTS.md` del proyecto contiene estas reglas, y Lovable y Copilot lo leen. No lo borren; si una regla cambia, actualícenla ahí.

- **Los permisos se controlan en la base de datos,** no solo en la pantalla. Un dueño de proceso no puede ver ni cambiar lo que no le corresponde, aunque alguien modifique la pantalla.
- **El historial lo escribe la base de datos.** Ningún cambio debe permitir modificar un riesgo sin dejar registro.
- **Los riesgos validados conservan su valoración** aunque cambien los pesos o la metodología.
- **Los cambios a la estructura de la base de datos** (tablas, columnas, permisos) se hacen con migraciones, nunca a mano en el servidor.
- **No usen datos reales en los ejemplos.** Los datos de ejemplo usan nombres ficticios. No pongan contraseñas ni claves en el código ni en los pedidos a la IA.
- **Todo texto visible va en español e inglés** (archivo `src/lib/i18n.tsx`).

## 6. Antes de aceptar un cambio

- [ ] Probaron cada punto del "Listo cuando", con un usuario administrador, un analista y un dueño de proceso.
- [ ] Lo que ya funcionaba sigue funcionando: crear, enviar, devolver y validar un riesgo; reportar y revisar un evento; un plan de acción.
- [ ] Un dueño de proceso no ve riesgos de otras áreas.
- [ ] El historial muestra el cambio con el motivo.
- [ ] Tecnología revisó el cambio y lo publicó primero en pruebas.

## 7. Mapa rápido del proyecto

Sirve para orientarse o para indicarle a la IA dónde mirar.

| Qué | Dónde |
|---|---|
| Reglas del proyecto | `AGENTS.md` |
| Pantallas | `src/routes/` |
| Formulario de riesgo, historial, planes, administración | `src/components/` |
| Cálculo de la valoración | `src/lib/scoring.ts` |
| Textos de la interfaz | `src/lib/i18n.tsx` |
| Estructura de la base de datos y permisos | `drizzle/migrations/` |
| Instalación en servidores del banco | `deploy/` |
