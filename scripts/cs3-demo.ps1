param([ValidateSet('iniciar','estado','nuevo-escenario','accesos','acreditar','actualizar','recuperar')][string]$Accion='iniciar',[string]$Correo)
$ErrorActionPreference='Stop'
Set-Location (Join-Path $PSScriptRoot '..')
$docker=Join-Path $env:LOCALAPPDATA 'Programs\DockerDesktop\resources\bin\docker.exe'
$ep='npipe:////./pipe/dockerDesktopLinuxEngine'
$db='conecta-salud-academica-db-1'
$privado=Join-Path ([IO.Path]::GetTempPath()) 'conecta-salud-academica'
$accesos=Join-Path $privado 'accesos-demo.json'
if($Accion -eq 'recuperar'){
  & node scripts/cs3-recuperar.mjs $Correo
  if($LASTEXITCODE){throw 'No se pudo recuperar la cuenta sintetica'}
  return
}
if($Accion -eq 'acreditar'){
  & node scripts/cs3-escenario.mjs $docker --acreditar $Correo
  if($LASTEXITCODE){throw 'Identidad no acreditada'}
  return
}
if($Accion -eq 'accesos'){
  $cuentas=(Get-Content -Raw -LiteralPath $accesos | ConvertFrom-Json).cuentas
  $cuentas.psobject.Properties | Where-Object Name -in 'paciente-a','paciente-b','paciente-c','some','some-b','jefatura' | ForEach-Object { [pscustomobject]@{Rol=$_.Name;Correo=$_.Value.email;ClaveDemo=$_.Value.password} }
  return
}
if($Accion -eq 'estado'){
  & $docker -H $ep ps -a --filter 'label=com.docker.compose.project=conecta-salud-academica' --format '{{.Names}} {{.Status}} {{.Ports}}'
  foreach($url in 'http://127.0.0.1:57425/health','http://127.0.0.1:5283/'){
    try { "$url HTTP "+(Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 3).StatusCode } catch { "$url sin respuesta" }
  }
  try {
    $rest=Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:57421/citaciones' -Headers @{'Accept-Profile'='cs3_api'} -TimeoutSec 3
    throw 'REST aceptó una lectura anónima inesperada'
  } catch {
    if (!$_.Exception.Response -or [int]$_.Exception.Response.StatusCode -notin 401,403,406){throw}
    'REST local responde y rechaza la lectura anonima'
  }
  $registro=@(& $docker -H $ep exec $db psql -XAt -U postgres -d postgres -c 'select archivo,hash from cs3_local.migraciones order by archivo')
  $local=@(Get-ChildItem 'supabase/conecta-salud-3.0/migrations/*.sql' | Sort-Object Name)
  if($LASTEXITCODE -or $registro.Count -ne $local.Count){throw 'Registro de migraciones incompleto'}
  for($i=0;$i -lt $local.Count;$i++){
    $esperado=$local[$i].Name+'|'+(Get-FileHash $local[$i].FullName).Hash
    if($esperado -ne $registro[$i]){throw 'Hash de migracion distinto'}
  }
  "$($registro.Count) migraciones verificadas por SHA-256"
  return
}
$vol=& $docker -H $ep inspect --format '{{range .Mounts}}{{.Name}}{{end}}' $db
if($LASTEXITCODE -or $vol -ne 'conecta-salud-academica_datos_v2'){throw 'Abra Docker Desktop y compruebe el volumen existente de la Etapa 2.'}
& $docker -H $ep start $db
for($i=0;$i -lt 25;$i++){ & $docker -H $ep exec $db pg_isready -U postgres | Out-Null; if(!$LASTEXITCODE){break}; Start-Sleep 1 }
$filas=@(& $docker -H $ep exec $db psql -XAt -U postgres -d postgres -c 'select archivo,hash from cs3_local.migraciones order by archivo')
if($LASTEXITCODE -or $filas.Count -lt 3){throw 'Faltan registros de la base original'}
$archivos=@(Get-ChildItem 'supabase/conecta-salud-3.0/migrations/*.sql' | Sort-Object Name)
for($i=0;$i -lt $filas.Count;$i++){
  $nombre,$hash=$filas[$i].Split('|')
  if($i -ge $archivos.Count -or $nombre -ne $archivos[$i].Name -or $hash -ne (Get-FileHash $archivos[$i].FullName).Hash){throw 'Historial de migraciones inconsistente'}
}
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/conecta-salud-3.0-lab.ps1 -Accion iniciar
if($LASTEXITCODE){throw 'Fallo en el laboratorio'}
$extra=@()
if($Accion -eq 'nuevo-escenario'){$extra=@('--nuevo')}
& node scripts/cs3-escenario.mjs $docker @extra
if($LASTEXITCODE){throw 'Fallo al preparar las cuentas'}
if($Accion -eq 'nuevo-escenario'){return}
& (Join-Path $PSScriptRoot 'cs3-iniciar-recordatorios.ps1')
$env:NITRO_HOST='127.0.0.1'
$env:NITRO_PORT='5283'
$env:NITRO_PRESET='node-server'
$env:VITE_SUPABASE_URL='http://127.0.0.1:57425'
$env:VITE_SUPABASE_PUBLISHABLE_KEY='sb_publishable_laboratorio'
try{$respuesta=Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:5283/' -TimeoutSec 2}catch{$respuesta=$null}
if($Accion -eq 'actualizar'){
  $index=(Resolve-Path '.output/server/index.mjs').Path
  $oyente=Get-NetTCPConnection -State Listen -LocalPort 5283 -ErrorAction SilentlyContinue
  if($oyente){
    $proceso=Get-CimInstance Win32_Process -Filter "ProcessId=$($oyente.OwningProcess)"
    if($oyente.LocalAddress -ne '127.0.0.1' -or $proceso.Name -ne 'node.exe' -or !$proceso.CommandLine.Contains($index)){throw 'El puerto 5283 pertenece a otro proceso'}
  }
  & node node_modules/vite/bin/vite.js build
  if($LASTEXITCODE){throw 'Error de compilacion'}
  if($oyente){Stop-Process -Id $oyente.OwningProcess -ErrorAction Stop}
  Start-Process -FilePath (Get-Command node).Source -ArgumentList ('"'+$index+'"') -WorkingDirectory (Get-Location).Path -WindowStyle Hidden
  Start-Sleep -Seconds 2
  $respuesta=Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:5283/' -TimeoutSec 5
}
if($respuesta){if($respuesta.Content -notmatch 'Conecta Salud 3.0'){throw 'El puerto 5283 pertenece a otro servicio'} }
else {
  & node node_modules/vite/bin/vite.js build
  if($LASTEXITCODE){throw 'Fallo en la compilación'}
  Start-Process -FilePath (Get-Command node).Source -ArgumentList ('"'+(Resolve-Path '.output/server/index.mjs').Path+'"') -WorkingDirectory (Get-Location).Path -WindowStyle Hidden
  $ok=$false
  for($i=0;$i -lt 20;$i++){try{$ok=(Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:5283/' -TimeoutSec 2).StatusCode -eq 200}catch{};if($ok){break};Start-Sleep 1}
  if(!$ok){throw 'La portada no respondió'}
}
'Portada: http://127.0.0.1:5283/'
'Accesos sintéticos: .\scripts\cs3-demo.ps1 -Accion accesos'
