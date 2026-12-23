# Sistema de diseño

## Dirección

Papel sobre un escritorio con luz cálida. La pieza memorable es **la notica misma**: post-its y carticas con cinta washi, esquina levantada, rotación mínima y letra a mano. Todo lo demás (navegación, controles, textos) se mantiene callado para que el papel lleve la emoción.

Qué evitamos a propósito: tarjetas SaaS iguales, gradientes de marca, glassmorphism, sombras pesadas, etiquetas en MAYÚSCULAS sobre los títulos, numeraciones decorativas, emojis como iconos, corazones flotando.

Revisión contra el brief: la paleta crema + serif + terracota que pide el brief es también un patrón común de interfaces generadas. Se respetó (el brief manda) y la identidad propia se buscó en la materialidad del papel, la letra manuscrita y los sobres sellados con el logo, no en el color.

## Color

| Token | Valor | Uso |
| --- | --- | --- |
| `ground` | `#F7F4ED` | Fondo crema con grano de papel |
| `paper` / `crema` | `#FFFDF7` | Papel natural, campos |
| `ink` | `#37332F` | Texto principal |
| `ink-soft` | `#675E56` | Texto secundario (5,4:1 sobre el fondo) |
| `terracota` | `#B97963` | Sellos, cinta, detalles decorativos |
| `terracota-ink` | `#8B4F3C` | Acción principal y texto de acento (ajustado desde `#B97963` para cumplir 4,5:1 con texto blanco) |
| `rosa` `mantequilla` `salvia` `azul` `lavanda` | `#E8BFC5` `#F5E6A8` `#D5E2CF` `#D7E3EF` `#E3D9ED` | Colores de papel; la tinta sobre todos supera 7:1 |
| `line` | `#E6DFD2` | Filetes |

## Tipografía

| Rol | Fuente | Notas |
| --- | --- | --- |
| Títulos | **Fraunces** variable | Eje `SOFT` 100 para un trazo más cálido; `WONK` solo en el nombre «Noticas» |
| Interfaz | **Figtree** variable | Humanista, legible a tamaños pequeños |
| Notas | **Kalam** | Elegida sobre Caveat: más legible en párrafos |

Regla de legibilidad: la letra manuscrita se usa en notas de hasta 320 caracteres. Las más largas se muestran en Fraunces de lectura (17 px, interlineado 1,7). Cada persona puede apagar la manuscrita en su perfil. Fuentes autoalojadas (`@fontsource`), sin llamadas a Google Fonts.

Escala: 2,15–2,6 rem títulos de página · 1,2 rem títulos de sección · 1 rem texto · 0,8125 rem metadatos.

## Materialidad (`app/paper.css`)

Fase 2: el detalle completo está en `docs/fase2/DECISIONES.md`.

- Cuatro papeles con forma propia: `.p-postit`, `.p-carta`, `.p-tarjeta`, `.p-cuaderno`.
- Tintas: `.ink-grafito`, `.ink-azul`, `.ink-sepia`, `.ink-bosque` (≥ 5,1:1 sobre todos los papeles). Metadatos sobre papel con `.meta` (`--color-ink-meta`, ≥ 5:1).
- Estampillas, matasellos, firmas, polaroids y vales (`.stamp`, `.postmark`, `.signature`, `.polaroid`, `.voucher`).
- Ambientes `html[data-ambient]`: amanecer, día, atardecer, luna. Solo cambia el fondo.
- `html[data-decor="off"]` oculta cintas, estampillas, ilustraciones y giros. `html[data-motion="calma"]` equivale a movimiento reducido.

### Base (fase 1)

- `.paper`: fondo del color, reflejo suave, grano SVG, sombra con desplazamiento, radios apenas desiguales.
- `.paper-curl`: esquina inferior derecha levantada.
- `.tape`: cinta washi semitransparente. **Solo en notas sin abrir**: es la diferencia sutil entre nuevas y leídas.
- `.ruled`: renglones de cuaderno para la «Cartica».
- Rotación por nota entre −1,6° y 1,6°, estable (derivada del id).
- Sobre: solapa, sello terracota con el logo. Para sorpresas programadas y «Abre cuando…».

## Logo

Una notica con la esquina doblada (terracota) y un trazo de tinta. Funciona como favicon (SVG), icono de app (192/512, maskable, Apple 180), badge monocromo de notificación (96) y sello de los sobres. No usa corazón.

## Movimiento (principios de Emil Kowalski)

| Momento | Animación | Duración |
| --- | --- | --- |
| Pulsar cualquier control | `scale(0.97)` | 160 ms, ease-out fuerte |
| Hover de nota (solo puntero fino) | sube 2 px, sombra mayor | 220 ms |
| Tablero → lectura | View Transition compartida (`note-<id>`) | 280 ms |
| Abrir una nota nueva | el papel se despliega (clip-path + scaleY) | 550 ms, momento especial |
| Enviar | el papel se dobla y se va (rotateX + escala) | 500 ms |
| Reaccionar | el icono aparece con un resorte corto (bounce 0,3) | ~350 ms |
| Bienvenida (primera vez) | papel que se despliega | 900 ms, una sola vez |
| Toasts | entra desde abajo | 220 ms |

Solo `transform`, `opacity` y `clip-path`. Nada parte de `scale(0)`. Con `prefers-reduced-motion` o «Menos movimiento» no hay desplazamientos, giros ni escalas: solo fundidos de 140 ms (verificado por prueba). La coreografía de papel de la fase 2 (doblar al enviar, abrir según el tipo de papel, sellos) está en `docs/fase2/DECISIONES.md`.

## Navegación

Móvil: tira de papel rasgado con cuatro pestañas (Inicio, Noticas, Rincones, Perfil), subrayado a mano para la activa y un post-it con lápiz al centro (fase 2), al alcance del pulgar; se oculta con el teclado abierto. «Rincones» no navega: abre una hoja inferior (`<dialog>` modal) con filas grandes e ilustradas para Compromisos, Nosotros, Nuestra playlist, Vales de cariño (según la preferencia), Cajita de planes, Recuerdos y Guardadas; las siete caben sin desplazar en 320 × 568. Sube en 260 ms y con menos movimiento aparece de una vez. Queda marcada en `/compromisos`, `/nosotros`, `/playlist`, `/vales`, `/planes`, `/recuerdos` y `/guardadas`. Cada rincón es su propia vista: ninguna página amontona los demás al final. Escritorio (≥1024 px): columna lateral tranquila con el botón «Dejar una notica» y esos destinos a la vista bajo «Rincones», sin hoja.

## Compromisos y Nosotros

- **Compromisos**: lo pendiente es una tarjeta con sus acciones; lo sellado lleva el sello de lacre, «Rige desde el…» y los dos nombres, y no tiene ningún botón. Firmar se confirma en la misma tarjeta, repitiendo el título y diciendo que no se podrá editar ni borrar.
- **Nosotros**: dos fichas con pestañas («De …» y «La mía»). Los datos van agrupados en hojas de papel; solo se muestra lo que está lleno y la propia se edita por grupos en una hoja inferior.
- El texto de estas dos secciones usa español neutro con «tú».

## Microcopy

Español colombiano, cercano y sin cursilería. Textos del brief usados tal cual: estado vacío, «Te dejaron una notica», «Un poquito de ti acaba de llegar a su rinconcito», «Hay palabras que uno quiere guardar cerquita», error de guardado, sin conexión, «Una pequeña sorpresa te espera». Los errores dicen qué pasó y cómo seguir. No hay mensajes románticos generados en nombre de nadie: los sobres «Abre cuando…» se crean vacíos y cada quien escribe el suyo.

## Accesibilidad

Objetivo WCAG 2.2 AA: contraste verificado con axe, foco visible terracota, áreas táctiles ≥44 px, etiquetas en todos los controles, `aria-pressed` en reacciones y chips, `role="switch"` en preferencias, regiones `aria-live` para avisos, sin desbordes horizontales en los 5 tamaños probados.
