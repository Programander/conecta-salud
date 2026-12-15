param([switch] $ValidarConfiguracion)
$ErrorActionPreference = 'Stop'
# La entrega conserva las comprobaciones de contrato contra el transporte de prueba.
$prueba = Join-Path $PSScriptRoot 'verificar-auth-staging.test.mjs'
if ($ValidarConfiguracion) {
  & node --test --test-name-pattern 'validates the staging URL' $prueba
} else {
  & node --test $prueba
}
exit $LASTEXITCODE
