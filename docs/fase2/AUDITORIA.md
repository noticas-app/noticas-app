# Auditoría de diseño — antes de la fase 2

Fecha: 10 de diciembre de 2026. Base: capturas de `docs/fase2/antes/` (Chromium, 375, 390 y 1440 px) y lectura del código.

Método: los criterios de `audit` y `critique` de **Impeccable**, la lista anti-plantilla de **Taste Skill** y los principios de movimiento de **Emil Kowalski** (`choreograph`, `review-animations`). El detector automático de Impeccable (`impeccable detect`) **no se ejecutó**: descargar y correr su CLI no fue autorizado en este entorno. Todo lo de abajo es revisión manual verificada en capturas.

## Puntaje (rúbrica de Impeccable, 0–4)

| Dimensión | Puntaje | Hallazgo principal |
| --- | --- | --- |
| Accesibilidad | 3 | Bien en general (axe limpio). El modo reducido apaga todo con `0.01ms` en vez de dar una alternativa intencional. |
| Rendimiento | 4 | LCP < 300 ms, CLS 0 en laboratorio. |
| Tematización | 3 | Tokens consistentes; algunos colores de sobre y cinta están fijos en el componente. |
| Responsive | 2 | Pestañas recortadas en 375 px, barra del editor se superpone a los controles, sin manejo de teclado ni de áreas seguras en el editor. |
| Integridad | 3 | Sistema coherente, pero los tipos de papel casi no se distinguen y la navegación inferior es la de cualquier app. |
| **Total** | **15/20** | Bueno; trabajo de refinamiento, no de rediseño. |

## Hallazgos

**P1 — importantes**

1. **Pestañas recortadas** (`/noticas`, 375 px). «Borradores» y «Archivo» quedan fuera de la pantalla sin pista de que hay más.
2. **Los tipos de papel no se distinguen.** Post-it, cartica y tarjeta comparten forma, borde, sombra y cinta. En la lista todo parece post-it.
3. **Editor en celular.** La barra de envío tapa parte de los controles de estilo. Al abrir el teclado no se adapta (no hay `interactive-widget` ni seguimiento de `visualViewport`).
4. **Navegación inferior genérica**: barra blanca con iconos, etiquetas y botón circular flotante. Es la estructura de cualquier app SaaS.

**P2 — menores**

5. **Inicio sin ritmo**: todas las secciones tienen el mismo peso, el saludo compite con «Pensé en ti» (que en escritorio queda aislado a la derecha) y los enlaces del final parecen un pie de página.
6. **Recuerdos**: sin foto, la polaroid es un bloque beige con texto. En escritorio queda una sola columna con mucho vacío. La cajita de planes es un bloque café pesado.
7. **Variación del papel**: misma cinta, mismo ángulo de cinta y misma esquina doblada en todas las notas, lo que delata el molde.
8. **Estados**: no hay estado de carga; los vacíos y errores son solo texto.
9. **Etiqueta de vista previa** demasiado pesada para algo que no es contenido.
10. **Firma**: el nombre al pie de la nota es la misma letra del cuerpo; no se siente firmado.

**P3 — pulido**

11. Las reacciones son iconos en círculos idénticos, sin relación con el papel.
12. El selector de color usa cuadritos con sombra, como cualquier selector.

## Lo que funciona y se conserva

- Paleta, tipografías (Fraunces SOFT, Figtree, Kalam) y el grano de papel.
- El sobre con sello: es el elemento más propio de la app.
- Contraste, foco visible, tamaños táctiles y textos en español colombiano.
- Animaciones cortas basadas en `transform`/`opacity`.

## Lista anti-plantilla (Taste Skill)

| Señal | Estado |
| --- | --- |
| Etiquetas en MAYÚSCULAS sobre títulos | No hay |
| Numeraciones decorativas | No hay |
| Tarjetas idénticas con la misma sombra | **Sí**: las notas comparten forma y sombra (ver P1-2) |
| Crema + serif + terracota | Lo pide el brief. La identidad debe venir del papel, no del color |
| Barra de pestañas estándar | **Sí** (ver P1-4) |

## Prioridad para la fase 2 (más valor emocional, menos complejidad visual)

1. Papeles distintos y firma propia: es lo que la otra persona ve.
2. Apertura, doblado y entrega del papel.
3. Corregir pestañas, teclado y áreas seguras.
4. Ambientaciones según la hora, muy sutiles.
5. Álbum de recuerdos.
6. Mural, vales, sonidos y háptica, todo opcional.
