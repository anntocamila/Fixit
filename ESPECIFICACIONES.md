# Fixit — Especificaciones del producto

> Documento maestro del proyecto. Sirve como referencia para Claude Code y para vos.
> Si algo en el código contradice este documento, gana este documento (o lo actualizamos a propósito).

---

## 1. Qué es Fixit (en una frase)

Un editor visual para apps web (React + Tailwind) donde agarrás cualquier elemento de tu app con el mouse, lo movés y lo cambiás como en Canva, y un agente de IA reescribe tu código real para que quede como vos lo dejaste — sin que tengas que escribir prompts ni tocar el código a mano.

El usuario objetivo es el que codea con IA (vibe coding) y no quiere ni promptear para cada cambio visual ni meterse en el CSS a mano.

---

## 2. El principio rector

**Libre al editar, inteligente al aplicar.**

- **Mientras el usuario edita:** se siente libre como Canva. Arrastra a donde quiera, cambia tamaños, colores, lo que sea. Instantáneo, sin esperar, sin gastar IA. Esto pasa en una **capa de borrador** que NO toca el código real.
- **Cuando el usuario aprieta "Aplicar":** el agente traduce ese borrador a **código limpio y responsive** que no se rompe en celular. Acá entra la IA, una sola vez por sesión.

Esto resuelve la tensión central del producto: el arrastre libre estilo Canva produce posiciones fijas en píxeles que rompen el diseño en otras pantallas; el código responsive no se rompe pero es menos "libre". Fixit le da al usuario la libertad de Canva al editar, y la sanidad del código responsive al guardar. La traducción entre esos dos mundos es el corazón del producto.

---

## 3. Las dos mitades del producto

### Mitad A — La cara visual (la parte "fácil")
- Carga la app del usuario y la muestra renderizada.
- Permite seleccionar un elemento con clic.
- Permite editarlo: mover, redimensionar, cambiar color/tipografía/espaciado.
- Todo en una capa de borrador, en vivo, determinístico, sin IA, sin costo.

### Mitad B — El motor (la parte "difícil", la que vale plata)
- Toma el borrador editado + el código fuente real.
- Reescribe el código respetando el design system del proyecto.
- Es lo que decide si el producto tiene futuro. Si el motor no traduce bien, ninguna cara linda lo salva.

**Regla de oro de prioridad:** ante la duda de dónde poner esfuerzo, va siempre en la Mitad B. La cara puede ser fea en las primeras versiones.

---

## 4. El flujo "borrador y commit"

1. El usuario abre su app en Fixit.
2. Selecciona un elemento (clic).
3. Lo edita visualmente. Cada edición se guarda como una **intención estructurada** (no se toca el código todavía):
   `{ refFuente, propiedad, valorNuevo, tokenRef?, alcance }`
4. Para cambios respaldados por un token (ej: color), Fixit pregunta el **alcance** con un toggle: "solo este elemento" vs "el token en todos lados". (En v0 NO infiere la intención, la pregunta.)
5. El usuario aprieta **"Aplicar"**.
6. El agente recibe: el código actual de los archivos tocados + las intenciones + el catálogo de tokens, y reescribe el código en una sola pasada.
7. Fixit muestra el **diff antes/después**.
8. El usuario acepta (escribe el archivo) o descarta.

Costo de IA: una llamada por sesión de aplicar, no por gesto. Por eso el editar es gratis e instantáneo.

---

## 5. Decisiones de producto ya tomadas

Estas están validadas o decididas a propósito. No reabrir sin motivo.

- **Token-aware, nunca hardcodeado.** El usuario edita eligiendo de los tokens del proyecto (sus colores, tipografías, espaciados definidos). El código resultante usa siempre clases de token (`bg-sol`), nunca valores arbitrarios (`bg-[#FF8C42]`). Las clases utilitarias estándar de Tailwind (`px-4`, `rounded-full`, `flex`) son válidas y NO cuentan como hardcodeo.
- **Alcance instancia vs token.** El diferencial central. Cuando varios elementos comparten un token, Fixit distingue entre cambiar uno solo o cambiar el token globalmente. En v0 se pregunta con toggle; inferir la intención automáticamente es una mejora posterior.
- **Libre al editar, inteligente al aplicar** (ver sección 2). El arrastre libre vive en el borrador; la traducción a layout responsive (flex/grid/reorder, no posiciones absolutas en px) ocurre al aplicar.
- **v0 arranca por estilos token-aware + reordenar**, no por arrastre posicional libre. El arrastre libre a coordenadas es la traducción a CSS más sucia y se construye después, una vez que el motor de traducción demostró que funciona en lo más simple.

---

## 6. Arquitectura técnica

| Pieza | Elección | Razón |
|---|---|---|
| Carcasa | Extensión de VS Code / Cursor | Corre donde el usuario ya codea; acceso nativo a workspace y archivos |
| UI de edición | Webview panel (HTML/CSS/JS propio) | Control total del rendering y la UX de edición visual |
| Acceso al código del usuario | VS Code Extension API (`workspace.fs`, `TextDocument`) | Lee/escribe archivos del proyecto sin servidor propio |
| Formato de edición | JSON estructurado (intenciones) | Reduce ambigüedad para el LLM |
| Motor de aplicar | API de Anthropic (Claude Sonnet) | La traducción difícil |
| Diff | librería `diff` de Node | Determinístico |
| Análisis de código | `@babel/parser` (AST) | Para validar cambios |
| Persistencia | Ninguna salvo resultados de test (`results.json`) | Stateless a propósito |

**Stack del target soportado en v0:** solo React + Tailwind + TypeScript (`.tsx`). Asumir Tailwind v4 con `@theme` / CSS custom properties como fuente de tokens, con fallback a `tailwind.config.ts` para v3. Generalizar a otros stacks viene después.

### Pieza técnica clave (no esquivar): mapeo elemento → fuente
Al clickear un elemento renderizado, Fixit tiene que saber exactamente qué archivo + línea + columna del `.tsx` lo generó (vía source location de JSX: plugin de babel `__source` o data-attributes inyectados en build). El formato de intención ya incluye un campo de ubicación de fuente (`file+line+column`). En el spike este mapeo se simula a mano; se resuelve de verdad en fases posteriores usando la API de extensiones para correlacionar posiciones. Es deuda técnica conocida y prioritaria.

### Qué se eliminó (y por qué)
- **Servidor Express propio:** innecesario — la extensión tiene acceso directo al filesystem vía la API de VS Code.
- **Instancia Vite aislada para renderizar el target:** innecesario — el webview puede cargar HTML propio y eventualmente renderizar componentes del usuario, pero el mapeo elemento→fuente se resuelve por AST/source maps, no por una instancia de build separada.

---

## 7. Estado actual (lo que ya existe)

**Fase 0 — Spike del motor: HECHA.**
- Proyecto base con scanner de tokens, bridge a la API de Claude, evaluador de rúbrica, y CLI de test.
- Corre 10 casos de prueba sobre componentes reales contra Claude y mide resultados.
- **Resultado:** todos los checks mecánicos pasan 10/10 (SINGLE_FILE, PARSES, NO_SIDE_EFFECTS, SCOPE, LIMPIO).
- El scoping (instancia vs token) funcionó — cambió 1 de 2 ocurrencias de una clase compartida correctamente.
- Check de LIMPIO recalibrado: acepta utilidades estándar de Tailwind, solo marca como fallo valores arbitrarios entre corchetes.
- **Pendiente:** revisión manual del criterio CORRECTO (con `--mark`).

---

## 8. Roadmap de fases

- **Fase 0 — Spike del motor.** [HECHA]
- **Fase 1 — Esqueleto de la extensión.** Proyecto de extensión VS Code, comando que abre webview, lectura de archivos .tsx del workspace, scanner de tokens integrado.
- **Fase 2 — Mapeo elemento→fuente.** Parsear componentes con Babel para extraer JSX elements y sus source locations. El webview muestra una lista de elementos; al seleccionar uno, se sabe qué archivo+línea+columna.
- **Fase 3 — UI de edición.** Panel de controles token-aware (color, espaciado, tipografía, tamaño) en el webview. Toggle de alcance (instancia vs token). Capa de borrador visual.
- **Fase 4 — Aplicar.** Botón Aplicar → motor Claude → diff → aceptar/descartar → escritura a disco vía extensión API.
- **Fase 5 — Borrador libre + traducción inteligente.** Arrastre estilo Canva + traducción a layout responsive al aplicar. El principio rector completo.
- **Fase 6 — Pulido.** Estados de carga, errores, testing end-to-end.

Cada fase termina con algo corrible y testeable. No avanzar a la siguiente sin que la anterior funcione sobre código real.

---

## 9. El riesgo central y cómo se mide

**La pregunta que decide si Fixit es negocio:** ¿puede el agente, mirando el código actual + el borrador editado, escupir el cambio correcto, limpio (respeta tokens), seguro (no rompe responsive ni otros elementos), y hacerlo bien de forma confiable?

**Métrica de gate:** hit-rate de **CORRECTO + LIMPIO de una** (sin reintentos), sobre casos de prueba reales.
- **CORRECTO:** ¿el cambio hizo lo que se pidió? (manual, lo marca el usuario, vara: "¿lo mergearías a prod tal cual?")
- **LIMPIO:** ¿usó tokens del proyecto, sin valores arbitrarios entre corchetes?
- Los otros checks (single-file, parses, no side-effects, scope) son **diagnóstico**, no el gate.

**Umbral go/no-go:** ≥ 80% en CORRECTO + LIMPIO de una. Por debajo, hay un problema de fondo que resolver antes de invertir en la cara visual.

**Los casos de prueba se diseñan sobre código real del usuario** (no fixtures generados y limpios, que inflan el resultado), e incluyen casos difíciles a propósito: componentes con `cn()`/ternarios/variants, elementos que comparten tokens (para los casos de alcance), y tokens de nombre parecido (para detectar confusiones).

---

## 10. Lo que NO entra (cortes de alcance deliberados)

- Soporte para frameworks que no sean React.
- Soporte para CSS-in-JS o CSS modules (solo clases Tailwind).
- Inferencia automática de alcance (en v0 se pregunta con toggle).
- Auth, colaboración, guardar/publicar, modo cloud.
- Multi-archivo más allá de los componentes tocados.
- Undo/redo, persistencia de sesiones.

---

## 11. Posicionamiento (por qué Fixit y no Cursor)

Cursor ya tiene un editor visual en su Browser, pero: está enterrado detrás de un toggle beta, sigue aplicando los cambios vía el agente (prompt-mediated, no determinístico), y al mover elementos los manda a cualquier lado porque traduce mal el gesto a CSS. El foso de Fixit no es "tener editor visual" —eso lo copia cualquiera— es la **calidad de la traducción y la fidelidad al design system**: que el cambio salga limpio, con tokens, responsive, y que el arrastre libre se convierta en buen código en vez de píxeles clavados. Si eso funciona meaningfully mejor que pedírselo al agente pelado, hay producto. Si no, no.
