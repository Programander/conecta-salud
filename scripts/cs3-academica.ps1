$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')
$docker = Join-Path $env:LOCALAPPDATA 'Programs\DockerDesktop\resources\bin\docker.exe'
if (!(Test-Path -LiteralPath $docker)) { $docker = (Get-Command docker -ErrorAction Stop).Source }

& powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/conecta-salud-3.0-lab.ps1 -Accion iniciar
if ($LASTEXITCODE) { throw 'No se pudo iniciar el laboratorio local' }
& node scripts/cs3-escenario.mjs $docker
if ($LASTEXITCODE) { throw 'No se pudo preparar el escenario' }
& node scripts/cs3-pacientes-entel.mjs
if ($LASTEXITCODE) { throw 'No se pudo acreditar las dos identidades ficticias' }

$env:NITRO_PRESET = 'node-server'
$env:NITRO_HOST = '127.0.0.1'
$env:NITRO_PORT = '5297'
$env:VITE_SUPABASE_URL = 'http://127.0.0.1:57425'
$env:VITE_SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_laboratorio'
if (Get-NetTCPConnection -State Listen -LocalPort 5297 -ErrorAction SilentlyContinue) {
  throw 'El puerto 5297 ya tiene un servidor. Compruebe http://127.0.0.1:5297 antes de iniciar otra instancia.'
}
& npm.cmd run build
if ($LASTEXITCODE) { throw 'Falló la compilación de la plataforma' }
Write-Output 'Conecta Salud 3.0 en http://127.0.0.1:5297'
& node .output/server/index.mjs
