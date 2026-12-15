# Conecta Salud 3.0 · Presentación del rediseño

**Laboratorio del 7 de diciembre de 2026.** La portada, el paciente, SOME y la jefatura comparten el mismo servidor local. Auth, PostgreSQL y PostgREST conservan los datos sintéticos entre sesiones. El hospital conserva la autoridad sobre las atenciones reales.

## Abrir la demostración

En PowerShell, desde la raíz del proyecto y con Docker Desktop ejecutándose, usa estos comandos.

```powershell
.\scripts\cs3-demo.ps1 -Accion iniciar
.\scripts\cs3-demo.ps1 -Accion estado
.\scripts\cs3-demo.ps1 -Accion accesos
```

La primera orden inicia el laboratorio y el planificador de recordatorios. La segunda comprueba la portada, Auth, el rechazo de lectura anónima y los hashes de las migraciones. La tercera muestra en tu consola los seis accesos sintéticos vigentes. Si el equipo restringe scripts, invoca cada orden con `powershell -NoProfile -ExecutionPolicy Bypass -File scripts/cs3-demo.ps1 -Accion iniciar`, cambiando la acción según corresponda.

| Entrada local | Perfil | Uso |
|---|---|---|
| [Portada](http://127.0.0.1:5283/) | Público | Servicios, hospital, guía e instalación |
| [Paciente](http://127.0.0.1:5283/cs3/paciente) | paciente-a | Medicina interna, calendario y validación |
| [Paciente](http://127.0.0.1:5283/cs3/paciente) | paciente-b | Solicitud especial de la generación recién preparada |
| [Paciente](http://127.0.0.1:5283/cs3/paciente) | paciente-c | Traumatología y aislamiento de especialidades |
| [SOME](http://127.0.0.1:5283/cs3/some) | some / some-b | Medicina interna / Traumatología |
| [Jefatura](http://127.0.0.1:5283/cs3/cae) | jefatura | Indicadores agregados de ambas especialidades |

Abre los perfiles en ventanas independientes. Cada pestaña mantiene la sesión en memoria de pestaña. Si la cuenta ya tiene movimientos, puedes mostrar su historial o preparar otra generación antes de la reunión.

## Recorrido para la reunión

| Momento | Acción y comprobación |
|---|---|
| Portada | Abre el directorio hospitalario y la guía. Muestra que el enlace al Portal Paciente MINSAL conduce al servicio oficial. La autenticación de ese servicio ocurre fuera de Conecta Salud. |
| Paciente | Abre **Mis citas → Registrar cita**. Elige la especialidad sintética asignada a la cuenta, una fecha futura, una sala y los recordatorios. Guarda, recarga la página y localiza el día en el mes correspondiente. La ficha muestra **Registro personal**. |
| Validación | Selecciona **Solicitar validación**. En **SOME → Validaciones** revisa el registro presentado y la identidad. Para vincular una citación existente introduce su referencia exacta y comprueba especialidad, minuto, lugar y destinatario. También puedes pedir corrección o rechazar con un motivo. |
| Representación autorizada | Si la citación confirmada en el registro sintético todavía carece de representación, marca la opción de creación, indica una referencia nueva y la fecha de confirmación efectiva. La presentación puede hacerse antes de acreditar la identidad. Para aprobarla, la cuenta necesita un vínculo verificado. En el laboratorio, el operador utiliza `-Accion acreditar -Correo <correo-sintético>` después de la comprobación administrativa. |
| Calendario | Vuelve a Mis citas. Comprueba que hay una sola ficha vinculada, descarga el ICS e impórtalo en un calendario de prueba. El UID es estable para el registro exportado, con secuencia y alarmas. Una importación es una copia. Tras un cambio, el cliente externo decide cómo trata la reimportación. Al pasar de registro personal a citación vinculada, la exportación usa el UID de la citación oficial. Si ya importaste el registro personal, revisa esa copia en tu calendario externo. |
| Cancelación | Comprueba la fecha límite y confirma la solicitud. Desde 72 horas exactas de anticipación se clasifica como oportuna. Con menos de 72 horas y antes del inicio se admite como especial. El servidor toma la decisión. |
| Gestión SOME | Abre **Cancelaciones**, toma la solicitud y registra la cancelación oficial simulada. Confirma liberación y registra reasignación como actuaciones separadas. Consulta **Historial**. En **Notificaciones** del paciente aparece el agradecimiento tras la reasignación. |
| Jefatura | Selecciona especialidad y fechas. Revisa la cohorte de citaciones vigentes por fecha de atención, la evolución mensual y los cupos reasignados sobre liberados. Las validaciones pendientes usan su fecha de presentación. El tiempo medio solo usa solicitudes con resolución. |
| Permisos | Cambia al segundo SOME y verifica la separación de especialidades. En Perfil del paciente muestra las preferencias de horarios y el permiso de este dispositivo. |

Para mantener dos citas comparables durante la presentación, usa A para el flujo oportuno y B para el especial. Las horas de los fixtures avanzan con el reloj real. Cuando sea necesario, `-Accion nuevo-escenario` crea cuentas, especialidades y citas nuevas para el recorrido. La base conserva las generaciones anteriores y el fichero local de accesos pasa a mostrar la nueva. Las pruebas de navegador y de API usan ficheros de accesos independientes.

## PWA y notificaciones

En un navegador compatible, usa el botón de instalación de la portada cuando esté disponible. En Android, abre el menú de Chrome y elige instalar o añadir a la pantalla de inicio. En iPhone, abre Safari, toca Compartir y añade a la pantalla de inicio. La dirección de loopback corresponde al computador de demostración. Los afiches reservan el espacio del QR para una futura URL institucional autorizada.

En Edge del computador local, abre el portal de paciente con una cuenta sintética y ve a **Perfil → Activar notificaciones**. Acepta el permiso solo en el dispositivo de prueba. Pulsa **Enviar notificación de prueba** y comprueba el aviso genérico del navegador. Para probar la programación, guarda una cita que empiece dentro de dos horas y unos minutos, elige el recordatorio de dos horas y cierra la pestaña del paciente. Mantén Edge, Docker y el planificador en ejecución. Usa **Desactivar notificaciones** al terminar. La bandeja interna y las alarmas ICS están disponibles independientemente del permiso push.

El planificador escucha exclusivamente en loopback en el puerto 5184 para evitar procesos duplicados. Revisa la agenda cada 30 segundos. Los envíos habilitados usan VAPID y mensajes sin contenido clínico. La clave privada permanece en una carpeta de Windows con acceso restringido. La cola guarda el resultado de transporte. La recepción observada por el navegador se documenta por separado en [la evidencia de prueba](capturas-rediseno/prueba-push.json).

## Recuperar acceso

Para los seis perfiles preparados, el operador puede consultar las credenciales iniciales con `-Accion accesos`. Para restablecer una contraseña, comprueba primero la identidad sintética. En una consola privada usa `-Accion recuperar -Correo <correo-sintético>`. Entrega al participante el código temporal que emite Auth. En el formulario de acceso debe elegir **Recuperar contraseña**, escribir el código y definir una contraseña nueva. La consola de accesos conserva las claves iniciales de los fixtures. Una contraseña cambiada por el participante sustituye la inicial en Auth.

## Respaldo, archivos y materiales

El respaldo independiente anterior al rediseño está en `<carpeta-de-proyectos>\conecta-salud-3.0-respaldo-demo-20261207-092840`. Contiene el árbol previo, el bundle de Git y el manifiesto SHA-256. El punto de recuperación de Git es `b363e92`. El respaldo del repositorio y los archivos de configuración privados del laboratorio se administran por separado.

- La portada y el portal están en `src/routes/index.tsx` y `src/components/app/`. Los componentes específicos terminan en `Cs3`. Los contratos de lectura, el acceso RPC y el ICS están en `src/lib/conecta-salud-3.0/api.ts`.
- Las migraciones nuevas son `0009_agenda_validaciones`, `0010_recordatorios_dispositivos`, `0011_resumen_cohortes`, `0012_listados_operativos`, `0013_auditoria_validacion`, `0014_concurrencia_validacion` y `0015_presentacion_sin_acreditar`. Las ocho anteriores conservan sus hashes.
- El proceso de recordatorios está en `scripts/cs3-recordatorios.mjs`. La recepción y apertura de avisos se gestionan en `scripts/pwa/trabajador.js`. El arranque, los fixtures, la recuperación y los recorridos de aceptación están en los scripts `cs3-*`.
- [Capturas del rediseño](capturas-rediseno/), [grabación del recorrido](capturas-rediseno/recorrido.webm), [tres afiches imprimibles en A4](afiches-rediseno.html) y [demostración anterior](capturas/).

## Fuentes públicas

Consulta del 7 de diciembre de 2026. La portada cita la fuente de la dirección, las oficinas OIRS, sus teléfonos y horarios. El directorio y el plano de unidades se abren en el sitio del establecimiento. Los números OIRS se presentan para información y orientación. [Contacto](https://www.hospitalcoquimbo.cl/contacto/) · [Teléfonos](https://www.hospitalcoquimbo.cl/numeros-telefonicos-del-hospital/) · [Oficinas OIRS](https://www.hospitalcoquimbo.cl/oficinas-oirs/) · [Ubicación de unidades](https://www.hospitalcoquimbo.cl/ubicacion-en-el-hospital/)

La adopción institucional requiere definir responsables de identidad y conciliación, validar los plazos y canales, aprobar privacidad y retención y determinar la infraestructura. La demostración utiliza datos sintéticos y confirmaciones administrativas simuladas.
