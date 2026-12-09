# NeoLend Financial Corp.

Plataforma académica de crédito digital. La demo incluye solicitud y aprobación de créditos, scoring explicable con SHAP, desembolso, cobranza, cartera de inversionistas, educación financiera y auditoría con firmas Ed25519.

## Instalación con Docker Compose

Necesitas Git y Docker con el complemento Docker Compose. En Windows, inicia Docker Desktop antes de ejecutar los comandos. Compose incluye Node.js y PostgreSQL, por lo que basta con instalar Docker y Git en el equipo.

```bash
git clone https://github.com/EduardM173/NeoLend.git
cd NeoLend
docker compose up --build -d --wait
docker compose ps
```

Abre [NeoLend](http://127.0.0.1:8080). El [estado del gateway](http://127.0.0.1:8080/health) debe indicar `ready: true`. En el primer arranque, Compose crea las cuatro bases PostgreSQL, sus roles y los datos de prueba. El inicializador `databases` termina con código 0 y el resto de los servicios sigue en ejecución.

Si el puerto `8080` está ocupado, crea un archivo `.env` con `NEOLEND_PUBLIC_PORT=8180`, vuelve a ejecutar el arranque y abre [NeoLend en el puerto 8180](http://127.0.0.1:8180). El archivo [`.env.example`](.env.example) muestra las variables disponibles. Para un volumen nuevo puedes establecer `NEOLEND_POSTGRES_PASSWORD` antes del primer arranque.

Para detener la demo y conservar sus datos:

```bash
docker compose stop
```

Puedes volver a iniciarla con `docker compose up -d --wait`. Conserva los volúmenes de Compose para mantener los expedientes, las firmas y las claves de la instalación.

### Migrar una instalación nativa existente

Con el PostgreSQL nativo de NeoLend en ejecución y las operaciones de la demo detenidas, ejecuta `node storage/export.mjs` desde el proyecto. Necesitas Node.js 24 y las dependencias instaladas con `pnpm install --frozen-lockfile`. El exportador guarda una copia lógica local en `.data/compose-import/snapshot.json`. Mantén ese archivo privado: contiene datos y claves locales.

Si la app nativa usa el puerto 8080, detenla tras exportar. Ejecuta `docker compose up --build -d --wait` en un proyecto Compose con volúmenes nuevos. El inicializador importa la copia una sola vez y preserva las firmas. Los arranques posteriores usan los datos guardados en los volúmenes.

## Cuentas de demostración

Todas usan la contraseña de prueba `NeoLendDemo2026!`.

| Rol | Correo | Uso |
| --- | --- | --- |
| Solicitante | `solicitante@neolend.demo` | Solicitudes, desembolso, créditos y cursos |
| Aprendiz | `aprendiz@neolend.demo` | Educación financiera desde cero en una instalación nueva; identidad demo de Nora Méndez vinculada |
| Analista | `analista@neolend.demo` | Scoring, SHAP y decisión manual |
| Gestor | `gestor@neolend.demo` | Cronogramas, pagos, acuerdos y reestructuración |
| Inversionista | `inversionista@neolend.demo` | Indicadores del Fondo Altiplano |
| Inversionista | `inversionista.oriente@neolend.demo` | Indicadores del Fondo Oriente |
| Regulador | `regulador@neolend.demo` | Trazabilidad, firmas y reportes |

Usa exclusivamente los archivos de **Documentos demo** y datos de prueba. El primer documento que envíes vincula esa identidad a tu cuenta.

## Recorridos de uso

1. **Solicitar y evaluar.** Entra como solicitante, descarga el documento de **Alba Vargas** desde **Solicitar** y adjúntalo para pedir **USD 450**. Verás la aprobación automática. Envía otra solicitud por **USD 750** con el mismo documento. Entra como analista, abre **Ver evaluación**, revisa las cuatro fuentes y las contribuciones SHAP, escribe un motivo y aprueba o rechaza.
2. **Desembolsar.** Como solicitante, abre un crédito aprobado y pulsa **Elegir desembolso**. Usa datos de prueba de billetera o cuenta bancaria. Si eliges **Corresponsal**, selecciona un punto y confirma después la entrega con el código que muestra la demo. El préstamo se activa al confirmar la entrega.
3. **Gestionar cartera y consultar indicadores.** Como gestor, abre un préstamo para consultar cuotas, abonos y recordatorios de prueba. Puedes registrar un pago, crear un acuerdo y reestructurar las cuotas. Entra con las cuentas de inversionista para comparar los indicadores de ambos fondos.
4. **Completar educación financiera.** Como solicitante con identidad vinculada, completa las tres actividades de **Aprender**. La recompensa se aplica una sola vez: suma hasta 20 puntos y reduce en un punto porcentual la tasa nominal de una nueva solicitud.
5. **Comprobar fraude y auditoría.** Con otra cuenta de solicitante, usa el documento de **Inés Vega** para probar el bloqueo por coincidencia académica. Como regulador, entra en **Auditoría**, selecciona un expediente y pulsa **Verificar firma**.

## Arquitectura y alcance comprobado

Compose ejecuta un frontend y un gateway independientes, cuatro microservicios (créditos, scoring, cartera y educación) y PostgreSQL 18 con una base y credencial por servicio. El gateway publica el único puerto del proyecto en el host. Las bases, los estados y las claves se conservan en volúmenes.

La demo funciona con proveedores académicos. Las conexiones reales con bancos, billeteras, corresponsales, burós y el regulador requieren sus contratos y accesos. El despliegue activo-activo en dos regiones y la retención regulatoria efectiva de diez años quedan pendientes de infraestructura productiva.
