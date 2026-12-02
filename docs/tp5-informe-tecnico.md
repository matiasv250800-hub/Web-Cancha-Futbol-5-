# TP 5 – Mejora del ciclo y automatización (Eje 5)
**Materia:** Metodología de Sistemas II – UTN FRT  **Alumno:** Matías  
**Proyecto:** Sistema de alquiler de canchas de fútbol 5 (HTML/CSS/JS, `localStorage`, `node:test` + Playwright)  
**Repositorio:** https://github.com/matiasv250800-hub/Web-Cancha-Futbol-5-  **Rama de trabajo:** `tp5-ci-refactor`

## 1. Pipeline de integración continua
Archivo: [`.github/workflows/ci.yml`](../.github/workflows/ci.yml). Se dispara solo en cada `push` y `pull_request`, sin intervención manual:

| Paso | Qué hace |
|---|---|
| `actions/checkout@v4` | Descarga el código |
| `actions/setup-node@v4` (Node 22, caché npm) | Prepara el entorno |
| `npm ci` | Instala dependencias exactas del `package-lock.json` (no hay compilación: es JS sin build) |
| `npm run test:cobertura` | Ejecuta las pruebas unitarias e integración **y** mide cobertura |
| `npx playwright install --with-deps chromium` | Instala el navegador |
| `npm run test:e2e` | Ejecuta la prueba funcional CP-21 |

Si cualquier paso falla, el job queda en rojo y el commit queda marcado como fallido.

## 2. Métrica elegida y medición ANTES
Se eligieron dos métricas, medidas siempre con el mismo comando (`npm run test:cobertura`, sobre `js/logica.js`):

1. **Cobertura de pruebas** (líneas / ramas / funciones) con el cubridor nativo de Node.
2. **Duplicación de la lectura de hora**: cantidad de apariciones de `hora.split(':')[0]` (el code smell elegido), contadas con `grep -c "split(':')" js/logica.js`.

**ANTES** (commit `f01264d`, evidencia en `docs/evidencia/cobertura-antes.txt`): 20 pruebas OK; `logica.js` **98,04 % líneas / 100 % ramas / 91,67 % funciones** (sin cubrir líneas 14-15, el método abstracto que lanza error); **4** apariciones de la lectura duplicada.

## 3. Refactor realizado (code smell: código duplicado)
**Diagnóstico.** La expresión `Number(hora.split(':')[0])` estaba repetida 4 veces: en `PrecioDiaSemana`, `PrecioFinDeSemana` y dos veces en `existeReservaSuperpuesta`. Además, las dos estrategias de precio repetían la misma regla (recargo de $5.000 desde las 18 h) con constantes mágicas. Un cambio de regla (p. ej. recargo desde las 19 h) exigía editar varios lugares.

**ANTES**
```js
class PrecioDiaSemana extends EstrategiaPrecio {
  calcular(hora, duracion) {
    const horaNumero = Number(hora.split(':')[0]);
    const precioPorHora = 15000 + (horaNumero >= 18 ? 5000 : 0);
    return precioPorHora * Number(duracion);
  }
}
// PrecioFinDeSemana: igual, con 20000
// existeReservaSuperpuesta: dos veces Number(x.hora.split(':')[0])
```
**DESPUÉS**
```js
const HORA_INICIO_NOCTURNA = 18;
const RECARGO_NOCTURNO = 5000;
function horaANumero(hora) { return Number(hora.split(':')[0]); }

class EstrategiaPrecio {
  constructor(precioBasePorHora) { this.precioBasePorHora = precioBasePorHora; }
  calcular(hora, duracion) {
    const recargo = horaANumero(hora) >= HORA_INICIO_NOCTURNA ? RECARGO_NOCTURNO : 0;
    return (this.precioBasePorHora + recargo) * Number(duracion);
  }
}
class PrecioDiaSemana extends EstrategiaPrecio { constructor() { super(15000); } }
class PrecioFinDeSemana extends EstrategiaPrecio { constructor() { super(20000); } }

function intervaloDeReserva(reserva) {
  const inicio = horaANumero(reserva.hora);
  return { inicio, fin: inicio + Number(reserva.duracion) };
}
```
El patrón Strategy (TP2) se mantiene: cada política sigue siendo una clase; solo cambia que declara su precio base y comparte la regla común. La API pública exportada no cambió, por eso `app.js` no se tocó.

**Cómo se prueba que el comportamiento no cambió** (no solo se afirma):
- Las 20 pruebas existentes (CP-01..CP-20) siguen en verde sin modificarlas, y la E2E CP-21 también.
- Se agregaron pruebas de caracterización **antes de confiar en el refactor**: CP-22 compara `calcularPrecio` contra una réplica literal de la fórmula anterior para 3 tipos de día × 8 horarios × 3 duraciones (72 combinaciones); CP-23 cubre el límite 17:00/18:00; CP-24 cubre reservas contiguas vs. cruzadas.
- Control de sensibilidad: se cambió a propósito `>=` por `>` en el límite nocturno y las pruebas fallaron (3 rojas); al revertir volvieron a 23/23. Es decir, las pruebas detectarían un cambio de comportamiento.

## 4. Medición DESPUÉS y comparación
Evidencia: `docs/evidencia/cobertura-despues.txt`.

| Métrica (`js/logica.js`) | Antes | Después |
|---|---|---|
| Pruebas unitarias + integración | 20 / 20 OK | 23 / 23 OK |
| Cobertura de líneas | 98,04 % | 100 % |
| Cobertura de ramas | 100 % | 100 % |
| Cobertura de funciones | 91,67 % | 100 % |
| Apariciones de `split(':')` | 4 | 1 |
| Líneas del archivo | 102 | 112 |

**Interpretación (con sus límites).** La duplicación bajó de 4 a 1: la regla "cómo se lee una hora" y "desde cuándo hay recargo" tiene ahora un único punto de cambio. Pero el archivo creció 10 líneas, porque se agregaron helpers y constantes con nombre: menos duplicación no significa menos código. Sobre la cobertura: la mejora de 98,04 % → 100 % **no se debe solo a las pruebas nuevas**; en gran parte se debe a que el refactor eliminó el método abstracto `calcular()` que lanzaba un error y nunca se ejecutaba (líneas 14-15). Por eso la cobertura por sí sola sería una métrica engañosa para juzgar el refactor; se la complementa con la duplicación y con CP-22..CP-24, que son las que realmente respaldan "mismo comportamiento". Además, 100 % de cobertura no garantiza ausencia de errores (solo que cada línea se ejecutó).

## 5. Deuda técnica asumida
| # | Qué se posterga | Por qué | Condición para resolverla |
|---|---|---|---|
| D1 | Los precios ($15.000 / $20.000 / recargo $5.000) y el horario nocturno siguen como constantes en `js/logica.js`, no en configuración editable | El alcance actual tiene una sola tarifa fija; una pantalla de tarifas excede el TP | Cuando el dueño necesite cambiar precios sin tocar código o aparezca una tercera tarifa (p. ej. feriados) |
| D2 | La superposición trabaja con horas enteras: `horaANumero` descarta los minutos (`20:30` se leería como 20) | El formulario solo ofrece horarios en punto (`<select>`), por lo que hoy no hay error | Si se habilitan turnos de 30 minutos, hay que cambiar `horaANumero`/`intervaloDeReserva` a minutos y ampliar CP-24 |
| D3 | El pipeline no exige un umbral mínimo de cobertura ni corre en varias versiones de Node | Se priorizó un pipeline simple y rápido; con una métrica que se movió 2 puntos no tiene sentido fijar un umbral | Cuando el proyecto sume más módulos con lógica: agregar umbral (p. ej. `--test-coverage-lines=90`) y matriz de versiones |
| D4 | Persistencia solo en `localStorage` (sin backend) | Decisión de alcance desde el TP1; no se afecta con este refactor | Si se necesitan reservas compartidas entre dispositivos |

## 6. Uso de IA: reflexión
- **Problema.** Hacer el TP5: pipeline, refactor probado y medición, sobre un código con pruebas ya existentes.
- **Propuesta de la IA.** Claude propuso (a) un workflow de GitHub Actions, (b) extraer `horaANumero`, `intervaloDeReserva` y unificar las estrategias de precio con un precio base, y (c) medir cobertura + duplicación.
- **Análisis.** Se revisó que la propuesta mantuviera la API exportada y el patrón Strategy del TP2. Se detectó que unificar `calcular()` en la clase base elimina el método abstracto que lanzaba error: es un cambio de diseño (de "método abstracto" a "método plantilla") y no solo mover código.
- **Verificación.** Se ejecutaron las 20 pruebas existentes (verdes), se escribieron 3 pruebas de caracterización contra la fórmula anterior, se hizo una mutación deliberada (`>=` → `>`) que hizo fallar 3 pruebas, y se re-midió con el mismo comando. La E2E pasó en el entorno de trabajo usando un Chromium ya instalado.
- **Corrección.** (1) Al medir se vio que parte de la mejora de cobertura era artificial (código muerto eliminado), y se dejó explicado en la interpretación en lugar de presentarla como mérito de las pruebas. (2) El primer borrador del workflow usaba `npm install`; se cambió a `npm ci` con `package-lock.json` versionado para que las instalaciones sean reproducibles. (3) La E2E fallaba en el entorno de la IA por una versión de navegador distinta a la de Playwright (no por el código); en el pipeline se resuelve con `npx playwright install --with-deps chromium`.
- **Justificación.** Se aceptó la propuesta porque el cambio es pequeño, reversible (commits separados) y quedó respaldado por pruebas que fallan cuando se rompe el comportamiento. Se rechazó presentar el 100 % de cobertura como logro del refactor. Cualquier cambio de reglas de negocio quedó fuera del alcance.

## 7. Historial de cambios y evidencia de ejecución
Commits en la rama `tp5-ci-refactor` (verificables en GitHub → Commits):
1. `f01264d` – ci: pipeline de GitHub Actions y línea base de cobertura (código **sin refactorizar**; el pipeline debe quedar en verde).
2. `b1f1f70` – test: pruebas de caracterización CP-22..CP-24.
3. `8263a82` – refactor: eliminación de la duplicación en `logica.js`.

**Ejecución local equivalente al pipeline** (salida completa en `docs/evidencia/`): 23/23 pruebas OK y cobertura 100 % en el commit final; 20/20 OK y 98,04 % en la línea base.

**Evidencia de ejecución del pipeline en GitHub Actions:** *(pegar aquí el enlace a la corrida en la pestaña Actions y una captura de pantalla; ver README, sección TP 5, para el paso a paso. Corrida en verde esperada para los commits 1, 2 y 3; para mostrar un caso de falla se puede ver el ejemplo de mutación de la sección 3.)*
