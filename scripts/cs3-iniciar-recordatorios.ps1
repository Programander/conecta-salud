$ErrorActionPreference='Stop'
$directorio=Join-Path $env:LOCALAPPDATA 'ConectaSalud\LaboratorioAcademico\Push'
if(!(Test-Path -LiteralPath $directorio)){New-Item -ItemType Directory -Path $directorio | Out-Null}
$acl=[Security.AccessControl.DirectorySecurity]::new()
$sid=[Security.Principal.WindowsIdentity]::GetCurrent().User
$acl.SetAccessRuleProtection($true,$false)
$regla=[Security.AccessControl.FileSystemAccessRule]::new($sid,'FullControl','ContainerInherit,ObjectInherit','None','Allow')
$acl.SetAccessRule($regla)
[IO.Directory]::SetAccessControl($directorio,$acl)
$script=(Resolve-Path (Join-Path $PSScriptRoot 'cs3-recordatorios.mjs')).Path
$oyente=Get-NetTCPConnection -LocalPort 5184 -State Listen -ErrorAction SilentlyContinue
if($oyente){
 $proceso=Get-CimInstance Win32_Process -Filter "ProcessId=$($oyente.OwningProcess)"
 if($oyente.LocalAddress -ne '127.0.0.1' -or $proceso.Name -ne 'node.exe' -or !$proceso.CommandLine.Contains($script)){throw 'Puerto del planificador ocupado'}
} else {
 $proceso=Start-Process -FilePath (Get-Command node).Source -ArgumentList ('"'+$script+'"') -WindowStyle Hidden -PassThru
 Start-Sleep -Seconds 2
 if($proceso.HasExited){throw 'El planificador local no pudo iniciar'}
}
