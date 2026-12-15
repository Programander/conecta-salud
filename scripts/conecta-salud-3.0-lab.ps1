param(
  [Parameter(Mandatory)]
  [ValidateSet('iniciar','detener','estado','probar')]
  [string] $Accion
)
$ErrorActionPreference = 'Stop'
$OutputEncoding = [Text.UTF8Encoding]::new($false)
$docker = Join-Path $env:LOCALAPPDATA 'Programs\DockerDesktop\resources\bin\docker.exe'
if (!(Test-Path -LiteralPath $docker)) { $docker = (Get-Command docker -ErrorAction Stop).Source }
$endpoint = 'npipe:////./pipe/dockerDesktopLinuxEngine'
$project = 'conecta-salud-academica'
$base = Join-Path $PSScriptRoot '../supabase/conecta-salud-3.0'
$private = Join-Path ([IO.Path]::GetTempPath()) $project
$envFile = Join-Path $private 'laboratorio.env'
$recuperada = Join-Path $env:LOCALAPPDATA 'ConectaSalud\LaboratorioAcademico\laboratorio-recuperado.env'
if (!(Test-Path -LiteralPath $envFile) -and (Test-Path -LiteralPath $recuperada)) { $envFile = $recuperada }

function New-Secret {
  $bytes = New-Object byte[] 32
  $random = [Security.Cryptography.RandomNumberGenerator]::Create()
  try { $random.GetBytes($bytes) } finally { $random.Dispose() }
  return ([BitConverter]::ToString($bytes)).Replace('-', '').ToLowerInvariant()
}

if (!(Test-Path -LiteralPath $envFile)) {
  if ($Accion -ne 'iniciar') { throw 'Ejecute iniciar para configurar el laboratorio' }
  $volumes = & $docker -H $endpoint volume ls --format '{{.Name}}'
  if ($LASTEXITCODE -ne 0) { throw 'Docker no pudo listar los volumenes' }
  if ($volumes | Where-Object { $_ -like "$($project)_datos*" }) { throw 'Recupere la configuracion original del volumen 3.0' }
  $null = New-Item -ItemType Directory -Force -Path $private
  $acl = Get-Acl -LiteralPath $private
  $sid = [Security.Principal.WindowsIdentity]::GetCurrent().User
  $acl.SetAccessRuleProtection($true, $false)
  $rule = [Security.AccessControl.FileSystemAccessRule]::new(
    $sid, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow')
  $acl.SetAccessRule($rule)
  Set-Acl -LiteralPath $private -AclObject $acl
  @("CS3_DB_PASSWORD=$(New-Secret)", "CS3_JWT_SECRET=$(New-Secret)") |
    Set-Content -LiteralPath $envFile -Encoding ASCII
}
[Environment]::SetEnvironmentVariable('CS3_DB_PASSWORD', $null, 'Process')
[Environment]::SetEnvironmentVariable('CS3_JWT_SECRET', $null, 'Process')
$compose = @('-H', $endpoint, 'compose', '--project-name', $project,
  '--env-file', $envFile, '-f', (Join-Path $base 'compose.yaml'))

function Invoke-Lab {
  & $docker @compose @args
  if ($LASTEXITCODE -ne 0) { throw 'Docker devolvio un error en el laboratorio 3.0' }
}

function Invoke-Sql([string] $Sql, [string] $Role = 'postgres') {
  $Sql | & $docker @compose exec -T db psql -X -qAt -U $Role -d postgres -v ON_ERROR_STOP=1 --single-transaction -f -
  if ($LASTEXITCODE -ne 0) { throw 'Error de SQL en el laboratorio 3.0' }
}

if ($Accion -eq 'iniciar') {
  Invoke-Lab up -d --wait db
  $bootstrap = @'
\getenv lab_password POSTGRES_PASSWORD
alter role supabase_auth_admin password :'lab_password';
alter role authenticator password :'lab_password';
create schema if not exists cs3_local authorization postgres;
revoke all on schema cs3_local from public, anon, authenticated, service_role;
set local role postgres;
create table if not exists cs3_local.migraciones (archivo text primary key, hash text not null);
'@
  Invoke-Sql $bootstrap 'supabase_admin'
  Invoke-Lab up -d auth
  $ready = $false
  for ($i = 0; $i -lt 30; $i++) {
    try {
      $response = Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:57425/health' -TimeoutSec 2
      if ($response.StatusCode -eq 200) { $ready = $true; break }
    } catch { Start-Sleep -Seconds 1 }
  }
  if (!$ready) { throw 'Error al iniciar Auth local' }
  foreach ($migration in Get-ChildItem -LiteralPath (Join-Path $base 'migrations') -Filter '*.sql' | Sort-Object Name) {
    if ($migration.Name -notmatch '^[0-9]{4}_[a-z_]+\.sql$') { throw 'Nombre de migracion inesperado' }
    $hash = (Get-FileHash -LiteralPath $migration.FullName).Hash
    $applied = Invoke-Sql "select hash from cs3_local.migraciones where archivo = '$($migration.Name)';"
    if ($applied -and $applied -ne $hash) { throw "El hash difiere: $($migration.Name)" }
    if (!$applied) {
      $sql = Get-Content -LiteralPath $migration.FullName -Raw -Encoding UTF8
      $null = Invoke-Sql ($sql + [Environment]::NewLine + "insert into cs3_local.migraciones values ('$($migration.Name)', '$hash');")
      Write-Output "SQL local aplicado: $($migration.Name)"
    }
  }
  Invoke-Lab up -d rest
}
if ($Accion -eq 'detener') { Invoke-Lab stop }
if ($Accion -eq 'probar') {
  $sql = Get-Content -LiteralPath (Join-Path $base 'tests/invariantes.sql') -Raw -Encoding UTF8
  Invoke-Sql $sql
  $node = (Get-Command node -ErrorAction Stop).Source
  & $node (Join-Path $PSScriptRoot 'conecta-salud-3.0-lab.test.mjs') $docker (Join-Path $base 'compose.yaml') $envFile
  if ($LASTEXITCODE -ne 0) { throw 'Error en las pruebas del laboratorio 3.0' }
}
if ($Accion -ne 'probar') { Invoke-Lab ps }
