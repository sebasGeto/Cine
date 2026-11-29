# Decisiones de persistencia, integración e índices

Resumen de las decisiones de diseño de CineConecta: qué guarda cada motor y por qué, cómo se
integran, dónde viven las reglas de negocio, cómo se controla la concurrencia y qué consulta
atiende cada índice. Las evidencias de rendimiento están en [optimizacion/](optimizacion/README.md).

## 1. Persistencia políglota: qué va en cada motor

| Motor | Datos | Por qué |
|---|---|---|
| **PostgreSQL 17** | `accounts`, `profiles`, `plans`, `subscriptions`, `payments` | Son datos de dinero y de acceso: necesitan transacciones ACID, claves foráneas, unicidad y restricciones que la base garantice sin depender del código. Una suscripción sin pago, dos suscripciones superpuestas o un perfil de más son errores que no pueden ocurrir. |
| **MongoDB 8** | `contents`, `myList`, `viewingSessions`, `viewingProgress`, `adminUsers` | El catálogo es polimórfico (película, serie, documental con campos distintos) y una serie se lee completa con sus temporadas y episodios embebidos. La actividad de reproducción es de alto volumen de escritura, crece sin parar y se consulta por perfil o por rango de fechas: encaja en documentos y en agregaciones. |

Decisiones de modelado en MongoDB:

- **Temporadas y episodios embebidos** en el documento de la serie: siempre se leen junto con la
  serie y tienen tamaño acotado. Cada episodio tiene un `episodeId` propio (único gracias a un
  índice parcial) para que las sesiones lo referencien aunque cambie el número o el título.
- **Validadores `$jsonSchema`** en todas las colecciones (`validationLevel: strict`). En
  `contents` se usa `oneOf` para exigir los campos de cada tipo: reparto en películas,
  temporadas en series y temas en documentales.
- **`viewingSessions` (historial) y `viewingProgress` (estado actual) son colecciones separadas.**
  El historial solo crece y alimenta el informe de consumo; el progreso tiene un documento por
  perfil y contenido que se actualiza en cada evento y alimenta "Continuar viendo".
- **Los administradores (`adminUsers`) están en MongoDB**, aislados de las cuentas de clientes,
  como pide el enunciado. El usuario y el correo son únicos sin distinguir mayúsculas, con
  *collation* en español de fuerza 2.

## 2. Integración entre los dos motores

- **Referencias por identificador.** Los documentos de MongoDB guardan `accountId`, `profileId`,
  `subscriptionId` y `planId` como enteros que apuntan a PostgreSQL. No hay transacciones
  distribuidas: la integración se hace en el backend.
- **Primero se valida en PostgreSQL y luego se escribe en MongoDB.** Antes de agregar a Mi lista
  o de iniciar una reproducción, el backend verifica en PostgreSQL que el perfil pertenezca a la
  cuenta y esté activo, y que haya una suscripción vigente (`fn_current_subscription`). Esa
  validación es de solo lectura: si después falla la escritura en MongoDB, no queda nada a
  medias que deshacer.
- **Copia de datos al iniciar una sesión.** Cada sesión de reproducción guarda la suscripción y
  el plan vigentes **en el momento de iniciarla**. Así, el informe de consumo agrupa por el plan
  que tenía el usuario cuando vio el contenido, aunque después cambie de plan, y la agregación no
  necesita consultar PostgreSQL por cada sesión.
- **Informe de consumo (RF-36).** Agrega en MongoDB por plan y tipo de contenido, y después
  completa los nombres de los planes con una consulta a PostgreSQL. Si aparece un `planId` que
  no existe, lo registra como referencia rota en vez de fallar.

## 3. Las reglas viven en la base de datos

El backend no repite en Java las reglas que la base ya garantiza: deja que la base decida y
traduce su error a una respuesta HTTP clara (`DbErrorTranslator`). Así ninguna ruta, ni un
cliente que llame directo a la base, puede saltarse una regla.

| Regla | Dónde se aplica | Error |
|---|---|---|
| Correo único sin distinguir mayúsculas | Índice único `ux_accounts_email_ci` sobre `LOWER(email)` | 409 `EMAIL_ALREADY_EXISTS` |
| Nombre de perfil único por cuenta | Índice único `ux_profiles_name_ci` | 409 `PROFILE_NAME_EXISTS` |
| Cupo de perfiles activos del plan y suscripción vigente para crear o activar | Trigger `trg_profiles_limit` | 409 `PROFILE_LIMIT_REACHED`, 403 `NO_ACTIVE_SUBSCRIPTION` |
| Contratación: pago aprobado, sin suscripción vigente, sin exceso de perfiles; suscripción y pago juntos | Función `sp_purchase_subscription` (una sola transacción) | 402, 409, 404 según el caso |
| Suscripción de exactamente 30 días | `CHECK ck_subs_30_days` | 400 |
| Sin períodos superpuestos por cuenta | `EXCLUDE ex_subs_no_overlap` (GiST sobre `accountId` y `tsrange`) | 409 |
| Un pago por suscripción y referencia única | `UNIQUE` en `payments` | 409 |
| Mismo contenido dos veces en Mi lista | Índice único `ux_mylist_profile_content` | 409 `ALREADY_IN_LIST` |
| Estructura de cada tipo de contenido | Validador `$jsonSchema` con `oneOf` | 400 |

## 4. Concurrencia y atomicidad

- **Contratación (RF-12).** `sp_purchase_subscription` bloquea la fila de la cuenta con
  `SELECT … FOR UPDATE` antes de validar. Dos compras simultáneas de la misma cuenta quedan en
  fila: la segunda espera, ve la suscripción que creó la primera y se rechaza. La restricción
  `EXCLUDE` queda como segunda defensa. Todo ocurre en una transacción: si algo falla después de
  insertar la suscripción (el "fallo simulado" de la demo), se deshace también la suscripción.
  Se demuestra con `scripts/demo_concurrencia.sh` y `scripts/demo_fallo_simulado.sh`.
- **Cupo de perfiles.** El trigger también bloquea la cuenta con `FOR UPDATE`, para que dos
  activaciones simultáneas no superen el cupo.
- **Catálogo (MongoDB).** Agregar temporadas y episodios se hace con un `updateOne` atómico cuya
  condición va en el filtro (por ejemplo, "que no exista ya ese número") y con `arrayFilters`.
  Dos administradores no pueden crear el mismo episodio: uno lo crea y el otro recibe 409.
- **Reproducción (MongoDB).** Control optimista: cada evento actualiza la sesión solo si
  `lastActionAt` sigue igual al que se leyó. Si llegaron dos eventos a la vez, el segundo recibe
  409 `CONCURRENT_UPDATE` en vez de pisar al primero.

Se descartó un *constraint trigger* diferido que validaba "suscripción con pago" al final de la
transacción: no hace parte del contenido del curso, y la función de compra ya garantiza la regla
porque inserta los dos registros en la misma transacción.

## 5. Seguridad y mínimo privilegio

- **PostgreSQL** sigue el esquema de roles del curso:
  - `cine_admin` es el dueño del esquema.
  - `cineconecta_app` (el backend) solo puede leer y escribir cuentas y perfiles, leer planes,
    suscripciones, pagos y sus vistas, y ejecutar las dos funciones. No puede insertar
    suscripciones ni pagos directamente: solo a través de `sp_purchase_subscription`, que es
    `SECURITY DEFINER` y tiene `EXECUTE` revocado a `PUBLIC`.
  - `cineconecta_report` solo puede leer la vista `v_revenue_by_plan`. El informe de ingresos
    usa una segunda conexión con este usuario.
- **MongoDB:** el backend se conecta con un usuario que solo tiene `readWrite` sobre la base de la
  aplicación.
- **Credenciales:** las contraseñas y las cadenas de conexión están en `.env`, que no se sube al
  repositorio. Las contraseñas de los usuarios se guardan con BCrypt, y la API usa JWT sin estado.

## 6. Índices y la consulta que atiende cada uno

### PostgreSQL

| Índice | Definición | Consulta que atiende |
|---|---|---|
| `ux_accounts_email_ci` | único, `LOWER(email)` | Registro e inicio de sesión (RF-01, RF-02) |
| `ux_profiles_name_ci` | único, `(accountId, LOWER(name))` | Nombre de perfil único por cuenta (RF-05) |
| `ix_subs_account_starts` | `(accountId, startsAt DESC)` | Suscripción vigente e historial de la cuenta (RF-04, RF-13) |
| `ix_subs_plan` | `(planId)` | Clave foránea hacia `plans` y agrupación por plan |
| `ix_payments_paid_at` | `(paidAt)` | Rango de fechas del informe de ingresos (RF-35) |
| `ix_profiles_account_active` | `(accountId) WHERE isActive = 'Y'` (parcial) | Conteo de perfiles activos y selección de perfil (RF-09, RF-10) |
| `ex_subs_no_overlap` | GiST `(accountId, tsrange)` | Impide períodos superpuestos; también sirve para buscar por cuenta |

### MongoDB

| Índice | Definición | Consulta que atiende |
|---|---|---|
| `ix_contents_browse` | `{status, type, releaseYear: -1, ageRating}` | Búsqueda del cliente con filtros (RF-21). Sigue la regla ESR: igualdad, orden, rango |
| `ix_contents_genres` | `{status, genres, releaseYear: -1}` (multikey) | Filtro por género |
| `ix_contents_audio` | `{status, audioLanguages}` (multikey) | Filtro por idioma |
| `tx_contents_title` | texto sobre `title`, idioma `none` | Búsqueda por palabras del título |
| `ux_contents_episode_id` | único y parcial (`type: 'series'`) sobre `seasons.episodes.episodeId` | Episodio único y búsqueda de su serie al reproducir (RF-27) |
| `ux_mylist_profile_content` | único `{profileId, contentId}` | Sin duplicados en Mi lista (RF-24) |
| `ix_mylist_profile_added` | `{profileId, addedAt: -1}` | Mi lista ordenada (RF-26) |
| `ix_sessions_profile_started` | `{profileId, startedAt: -1}` | Historial de un perfil (RF-31) |
| `ix_sessions_report` | `{startedAt, planId, contentType}` | Rango de fechas del informe de consumo (RF-36) |
| `ix_sessions_open` | `{lastActionAt}` parcial (`status: 'open'`) | Cierre de sesiones abandonadas (RF-32) |
| `ux_progress_profile_content` | único `{profileId, contentId}` | Un progreso por perfil y contenido |
| `ix_progress_continue` | `{profileId, completed, lastActivityAt: -1}` | "Continuar viendo" (RF-31) |
| `ux_admin_username`, `ux_admin_email` | únicos con *collation* `es`, fuerza 2 | Inicio de sesión de administradores (RF-33) |

Las mediciones antes y después del índice, con volumen, planes de ejecución y tiempos, están en
[optimizacion/README.md](optimizacion/README.md).
