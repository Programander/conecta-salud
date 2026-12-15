# Conecta Salud 3.0

**Entrega académica de Ingeniería Civil Industrial · Universidad Católica del Norte**  
Propuesta para el Centro de Atención de Especialidades (CAE) de Traumatología del Hospital San Pablo de Coquimbo.

Una persona que confirmó su asistencia puede descubrir más tarde que le será imposible acudir. Conecta Salud permite que avise a tiempo, que SOME registre qué ocurrió con esa hora y que la jefatura distinga cuántos avisos se tradujeron en atenciones efectivas.

[Informe técnico](docs/actualizacion-entel/informe-tecnico.md) · [Plantilla ficticia](public/plantilla-entel-ficticia.xlsx) · [Capturas](docs/actualizacion-entel/evidencias/) · [Procedencia y pruebas](docs/actualizacion-entel/publicacion.md)

> Demostración local con datos ficticios. El proyecto carece de conexión con la agenda hospitalaria y con los sistemas de Entel. Utilice exclusivamente información sintética. El aviso del paciente por sí solo no cancela ni libera una hora.

## Flujo de trabajo

| Participante | Tarea | Qué queda registrado |
| --- | --- | --- |
| SOME | Selecciona la especialidad, asocia columnas de un Excel, revisa los errores y confirma la carga. | Citas creadas, actualizadas, sin cambios y filas rechazadas. La reimportación conserva las citas sin duplicarlas. |
| Paciente | Ingresa con RUT y contraseña, consulta sus citas y elige un motivo obligatorio entre diez opciones. | Aviso asociado a una cita y momento del envío. |
| SOME | Toma el aviso, lo revisa y documenta el cierre o las actuaciones oficiales posteriores. | Responsable, tiempos y trazabilidad de cancelación, liberación, reasignación y atención efectiva. |
| Jefatura CAE | Revisa los indicadores, la distribución de motivos y el diagrama de Pareto. | Frecuencias y porcentaje acumulado. El indicador de inasistencia (NSP) queda pendiente sin el consolidado institucional del período. |

![Panel CAE con distribución de motivos y Pareto en el escenario ficticio](docs/actualizacion-entel/evidencias/05-estadisticas-cae.png)

El objetivo es estimar las oportunidades de recuperación de horas y seguir cada etapa. Para calcular el porcentaje NSP se divide el número de inasistencias por las citas programadas elegibles y se multiplica por cien. Los avisos anticipados por sí solos no permiten medir ese resultado.

## Arquitectura

- **Interfaz** en React, TypeScript y TanStack Start. La PWA ofrece una pantalla sin conexión y guarda recursos públicos. La consulta y el envío de datos requieren conexión al laboratorio.
- **Servidor** Nitro con proxy local para Supabase Auth. PostgREST transmite la sesión a funciones del esquema `cs3_api`, que comprueban la identidad, la vigencia del acceso y la especialidad.
- **Persistencia** en PostgreSQL con seguridad por fila (RLS) en `cs3_private`, migraciones versionadas y auditoría. Docker Compose levanta los servicios locales en un proyecto independiente.

## Instalación en Windows

Se probó en PowerShell con Node.js 26.13.1, npm 11.20.0, Docker Desktop en modo Linux y Microsoft Edge. Se requiere acceso al repositorio privado. Desde una carpeta de trabajo nueva, ejecute lo siguiente.

```powershell
git clone --branch v3.0-academica-entel https://github.com/Programander/conecta-salud.git
Set-Location conecta-salud
npm.cmd ci --ignore-scripts
```

Inicie Docker Desktop. El laboratorio usa imágenes fijadas por versión y espera encontrarlas en el equipo. Descargue las que falten antes del primer inicio.

```powershell
$docker = Join-Path $env:LOCALAPPDATA 'Programs\DockerDesktop\resources\bin\docker.exe'
if (!(Test-Path -LiteralPath $docker)) { $docker = (Get-Command docker).Source }
& $docker pull public.ecr.aws/supabase/postgres:17.12.0.002
& $docker pull public.ecr.aws/supabase/gotrue:v2.198.0
& $docker pull public.ecr.aws/supabase/postgrest:v16.6
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/cs3-academica.ps1
```

El script inicia los servicios, aplica las migraciones, prepara las cuentas ficticias, compila y sirve la [portada local](http://127.0.0.1:5297/). Mantenga la consola abierta. Los puertos locales 5297, 57421 y 57425 deben estar libres al iniciar. El laboratorio genera sus propios accesos fuera de Git. No requiere credenciales de Supabase alojado.

### Demostración guiada

1. En una segunda consola privada, desde la raíz, ejecute `powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/cs3-demo.ps1 -Accion accesos`. Evite compartir la pantalla o copiar los accesos al repositorio.
2. Ingrese a [SOME](http://127.0.0.1:5297/cs3/some) con el perfil **some-b**. Elija Traumatología y **Carga de pacientes**. Abra la plantilla ficticia, asocie las columnas, valide y confirme. Contiene tres citas de enero de 2027 para dos identidades ficticias. Si las fechas ya pasaron, cámbielas por fechas futuras en una copia local.
3. Cierre la sesión. En [Paciente](http://127.0.0.1:5297/cs3/paciente), use el RUT y la contraseña de prueba de `%TEMP%\conecta-salud-academica\accesos-entel.json`. El primer ingreso requiere la importación confirmada. Seleccione una cita, elija un motivo y envíe el aviso.
4. Revise y cierre el aviso en SOME. Ingrese con el perfil **jefatura** al [portal CAE](http://127.0.0.1:5297/cs3/cae) y observe la distribución de motivos.

Para terminar, detenga el servidor con `Ctrl+C` y ejecute `powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/conecta-salud-3.0-lab.ps1 -Accion detener` al finalizar las pruebas.

## Verificación de la entrega

En el laboratorio independiente del 14 de diciembre de 2026 pasaron **111 pruebas de Vitest** en 14 archivos y **6 pruebas con respuestas simuladas** del verificador de autenticación. La compilación y el control de tipos finalizaron correctamente. Se aplicaron 19 migraciones y se comprobó RLS en 31 de 31 tablas privadas. El recorrido automatizado en Edge cubrió la carga, los tres portales y la pantalla sin conexión.

```powershell
npm.cmd test
node node_modules/typescript/bin/tsc --noEmit
node --test scripts/verificar-auth-staging.test.mjs
```

Con el servidor y los servicios en marcha, ejecute las pruebas de integración en el laboratorio ficticio. Estas pruebas crean y cambian registros de demostración.

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/conecta-salud-3.0-lab.ps1 -Accion probar
node scripts/cs3-entel.test.mjs
node scripts/cs3-entel-navegador.mjs
```

## Límites y próximos pasos

Antes de un piloto, el hospital y el proveedor tendrían que validar el formato de intercambio, la acreditación de identidad, la gestión de contactos y el procedimiento para liberar horas. Quedan por definir los criterios del denominador NSP, la retención de datos y la protección de grupos pequeños en los informes. También están pendientes las pruebas de accesibilidad con usuarios y de instalación de la PWA en dispositivos físicos. La demostración no acredita impacto clínico ni una reducción observada de inasistencias.

## Versión y procedencia

El [manifiesto del respaldo](docs/actualizacion-entel/manifiesto-entel-v1.0.json) identifica el commit de origen `3bcba527bb4cbe8b3d3051d8a69cd001c25c3602`. La [versión académica](https://github.com/Programander/conecta-salud/tree/v3.0-academica-entel) comienza un historial independiente. Para obtener el hash de publicación, ejecute `git rev-parse 'v3.0-academica-entel^{commit}'`. El [registro de publicación](docs/actualizacion-entel/publicacion.md) detalla las diferencias con el respaldo y separa los resultados actuales de las pruebas históricas.
