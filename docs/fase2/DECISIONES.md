# Fase 2 — Refinamiento artístico y experiencia sensorial

Registro de lo que se hizo, por qué y qué quedó pendiente. Capturas: `antes/` (estado de la fase 1) y `despues/` (estado actual). Auditoría inicial: `AUDITORIA.md`.

## Criterio general

Más valor emocional con la menor complejidad visual. Se conservaron la paleta, la tipografía, la arquitectura y el concepto artesanal. Nada se rediseñó desde cero: cada cambio sale de un hallazgo de la auditoría (puntaje inicial 15/20).

Lo que se descartó a propósito: corazones decorativos, degradados de color, confeti, contadores, rachas, «días juntos», sonidos activados por defecto, partículas, y cualquier copia romántica generada por la app. Los únicos textos que la app escribe son instrucciones y estados.

Cambio posterior: la persona dueña pidió contar los «Pensé en ti» (decisión 65 en `docs/DECISIONS.md`). El resto del criterio sigue igual.

## Los 16 puntos del brief

| # | Pedido | Qué se hizo |
| --- | --- | --- |
| 1 | Composición del inicio | Saludo con la ilustración de la hora. Después: «La notica del día», «Te dejaron unas noticas» (con una pista: «Con cinta: todavía no las abres»), «Esperando su momento», «Lo más reciente» en mural y «Rinconcitos». El bloque pesado de planes salió del inicio. |
| 2 | Vista mural | `NoteWall`: columnas tipo corcho con desfase vertical estable por nota (2/3/4 columnas). La lista se conserva. El selector Mural/Lista se recuerda por dispositivo. |
| 3 | Tipos de papel | Cuatro estilos con forma propia: **post-it** (banda adhesiva y esquina levantada), **cartica** (dos dobleces), **tarjeta** (cartulina con grosor y filete interior) y **hoja de cuaderno** (renglones, margen y borde arrancado). Los sobres siguen siendo el formato de lo programado y del «Abre cuando…». |
| 4 | Variaciones sutiles | Derivadas del id de cada nota y siempre iguales: inclinación (±1,6°), posición, ancho y ángulo de la cinta, patrón de cinta (lisa, rayas, puntos o kraft), desplazamiento del grano y altura de la esquina. |
| 5 | Tintas, sellos, estampillas, firmas | 4 tintas (grafito, azul, sepia, verde bosque), todas ≥ 5,1:1 sobre cada papel. 6 estampillas ilustradas a mano (café, hoja, luna, sol, pájaro, montaña). Matasellos en los sobres. Firma al final de cada notica. |
| 6 | Firma con el dedo | `SignaturePad` en Perfil y en «Detallitos» del editor. Se guarda como un trazo SVG validado. La alternativa sin dibujar es firmar con el nombre en letra manuscrita. |
| 7 | Animaciones de papel | Ver «Coreografía». |
| 8 | Hápticos y sonido | `lib/feel.ts`: vibraciones cortas donde el navegador lo permite. Sonidos de papel sintetizados con Web Audio, sin archivos de audio y **apagados por defecto**. |
| 9 | Navegación | Barra inferior como una tira de papel rasgado. El botón central es un post-it inclinado con lápiz. El destino activo se marca con un subrayado a mano. En pantallas angostas las pestañas son separadores de archivador desplazables. |
| 10 | Recuerdos | Álbum de polaroids: foto o ilustración, cinta en la esquina, pie manuscrito e inclinación propia. La cajita de planes ahora es una hoja de cuaderno liviana. |
| 11 | Ilustraciones | Dibujo lineal propio en SVG (`components/illustrations.tsx`): taza, sobre, planta, lápiz con nota, cámara, avioncito de papel en el suelo, papel arrugado, caja, boleta y las 4 marcas de hora. No hay imágenes de bancos ni de terceros. |
| 12 | Cuatro ambientes | Amanecer (5:00–8:30), día, atardecer (17:00–19:00) y bajo la luna, con la hora de Bogotá. Solo cambia el fondo (todo pasa el contraste) y la pequeña ilustración del saludo. |
| 13 | Vales de cariño | `/vales`: se regalan (con ideas editables y neutras), quien los recibe decide cuándo usarlos y se marcan «Usado» una sola vez. No vencen y no hay conteos. Se pueden ocultar. |
| 14 | Estados | Carga con hojas en blanco que respiran. Error con papel arrugado. 404 con sobre vacío. Sin conexión con avioncito en tierra. Vacíos ilustrados. Éxito con un matasello pequeño. |
| 15 | Desbordes, teclado, áreas seguras | Pestañas desplazables con desvanecido a ambos lados. Con el teclado abierto se oculta la barra inferior (detección por `visualViewport`). `interactive-widget=resizes-content`. Márgenes con `safe-area-inset`. |
| 16 | Desactivar lo sensorial | Perfil → «Sensaciones»: menos movimiento, sonidos, vibración, luz según la hora, detalles decorativos y vales. Se aplica de inmediato y se guarda por dispositivo. |

## Coreografía (principios de Emil Kowalski)

Solo `transform`, `opacity` y `clip-path`. Las respuestas a una acción son rápidas. Los momentos especiales son raros y se dan una vez.

| Momento | Movimiento | Duración |
| --- | --- | --- |
| Enviar | La hoja se dobla en tres (scaleY por fotogramas) y se va hacia arriba | 820 ms, vibración «doblar» y luego «sello» |
| Abrir un sobre | El sobre baja y se desvanece; después aparece la hoja | ~600 ms |
| Abrir un post-it | Se despega desde arriba | 500 ms |
| Abrir una cartica | Se desdobla desde un tercio de su alto | 550 ms |
| Abrir una tarjeta | Gira sobre la bisagra izquierda como un libro | 520 ms |
| Abrir una hoja de cuaderno | Sube con un leve giro | 450 ms |
| Reaccionar | Sello de tinta que cae con resorte corto | ~300 ms |
| Notica recién llegada (<90 s) | Cae una vez en el mural | 520 ms |
| Usar un vale | El sello «Usado» se estampa | 260 ms |

Con «menos movimiento» o con `prefers-reduced-motion` no hay desplazamientos, giros ni escalas, solo fundidos de 140 ms. Una prueba lo verifica.

## Seguridad de lo nuevo

- **Firma:** el trazo se reconstruye en el servidor desde tokens (`M`, `L`, `Q` y números acotados). En la base de datos hay un `check` con expresión regular y longitud. La firma que lleva cada notica la copia un trigger en el momento de enviar, así que el cliente no puede inyectarla ni cambiarla después.
- **Vales:** RLS para que solo los vean quien regala y quien recibe. Solo quien recibe puede marcarlo usado, y solo la columna `status`. Una vez usado no se edita, no se revierte y no se retira. Límite de 20 por hora.
- **Cookie de sensaciones:** solo guarda preferencias visuales (nada sentimental ni identificable). Es legible por el cliente para poder aplicarla sin parpadeo.
- Nada de esto agrega rastreo, analítica ni confirmaciones de lectura.

## Limitaciones reales

- **iOS Safari no vibra.** `navigator.vibrate` no existe ahí; el interruptor lo explica cuando el navegador no lo permite.
- **iOS ignora `interactive-widget`.** Por eso la barra se oculta según `visualViewport` y no según el alto de la ventana. Está probado con emulación en Chromium, **no en un iPhone real**.
- **WebKit no se pudo instalar** en este entorno: toda la verificación es en Chromium.
- **Supabase real sin probar.** La migración nueva (`20261211000000_papeleria.sql`) sí se probó contra PostgreSQL 16 (21 pruebas). Hay que aplicarla en el proyecto (`supabase db push`).
- **El detector automático de Impeccable no se ejecutó**: el entorno bloqueó el comando. La auditoría se hizo a mano siguiendo su guía y la de Taste.
- **El enlace de ChatGPT compartido no se pudo leer**: la página solo entrega metadatos. Si quieres que incorpore algo de esa conversación, pégame el texto.
- Los sonidos son sintéticos: suaves y cortos, pero no son grabaciones de papel real.
