# Skills de diseño

El brief pedía usar tres skills. Ninguna venía instalada en el entorno de desarrollo, así que se buscaron sus fuentes oficiales, se leyeron sus instrucciones como referencia y se aplicaron a mano. **No se ejecutaron sus scripts** ni se instalaron en el proyecto. Los comandos de abajo están copiados de los README oficiales, no inventados.

| Skill | Fuente oficial | Instalación (según su README) |
| --- | --- | --- |
| Impeccable | https://github.com/pbakaus/impeccable | `npx skills add pbakaus/impeccable` · en Claude Code: `/plugin marketplace add pbakaus/impeccable` |
| Emil Kowalski (animación y detalle) | https://github.com/emilkowalski/skills | `npx skills add emilkowalski/skill` |
| Taste Skill | https://github.com/Leonxlnx/taste-skill | `npx skills add https://github.com/Leonxlnx/taste-skill --skill "design-taste-frontend"` |

Además se usó la skill interna `frontend-design` del entorno.

## Qué se tomó de cada una

**Emil Kowalski**
- Animar solo `transform`, `opacity` y `clip-path`; nunca desde `scale(0)`.
- Curvas ease-out fuertes (`cubic-bezier(0.23, 1, 0.32, 1)`) y duraciones de 150–300 ms en la interfaz; más largas solo en momentos especiales (abrir, doblar, bienvenida).
- `scale(0.97)` al pulsar, hover solo con puntero fino, resortes cortos para reacciones.
- Respeto real de `prefers-reduced-motion` y prueba automatizada.
- Transición compartida tablero → lectura (View Transitions de React 19).

**Impeccable**
- Revisión con capturas reales en cada tamaño, no a ojo en el código.
- Jerarquía por tamaño y peso antes que por color; texto secundario con contraste AA.
- Áreas táctiles de 44 px, estados vacíos que invitan a actuar, errores que dicen cómo seguir.
- Evitar patrones de plantilla: tarjetas idénticas, etiquetas en mayúsculas, gradientes decorativos, iconos genéricos.

**Taste Skill** (v2.5, pensada sobre todo para sitios de marketing)
- Se usaron solo sus principios contra lo genérico: una sola apuesta visual fuerte (el papel), tipografías elegidas por la marca y no por defecto, copia específica en vez de relleno. Sus reglas sobre secciones hero, rejillas de beneficios y llamados a la acción no aplican a una app privada.

## Para instalarlas en tu entorno

Si trabajas el proyecto con un agente que soporte skills, instala las tres con los comandos de la tabla desde la raíz del repositorio. Revisa siempre el contenido de una skill antes de instalarla: son instrucciones que el agente seguirá.
