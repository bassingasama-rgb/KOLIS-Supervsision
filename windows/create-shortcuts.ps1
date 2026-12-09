<#
  KOLIS - creation des raccourcis sur le bureau Windows.
  Appele par INSTALL-KOLIS (via : powershell -NoProfile -ExecutionPolicy Bypass -File ...).
  La strategie d'execution n'est contournee QUE pour ce processus : la configuration
  PowerShell de l'ordinateur n'est pas modifiee.
  Les raccourcis existants portant le meme nom sont simplement mis a jour.
#>
param(
  [Parameter(Mandatory = $true)][string]$Root
)
$ErrorActionPreference = 'Stop'

$windowsDir = Join-Path $Root 'windows'
if (-not (Test-Path (Join-Path $windowsDir 'START-KOLIS.cmd'))) {
  throw "Dossier windows introuvable dans $Root"
}
$desktop = [Environment]::GetFolderPath('Desktop')  # gere le bureau redirige (OneDrive)
$shell = New-Object -ComObject WScript.Shell
$icons = Join-Path $env:SystemRoot 'System32\shell32.dll'

function New-KolisShortcut([string]$Name, [string]$Target, [string]$Description, [int]$IconIndex) {
  $path = Join-Path $desktop ($Name + '.lnk')
  $lnk = $shell.CreateShortcut($path)
  $lnk.TargetPath = $Target
  $lnk.WorkingDirectory = $windowsDir
  $lnk.Description = $Description
  if ($IconIndex -ge 0) { $lnk.IconLocation = "$icons,$IconIndex" }
  $lnk.Save()
  Write-Host "  + $path"
}

Write-Host 'Raccourcis KOLIS sur le bureau :'
New-KolisShortcut 'KOLIS - Démarrer' (Join-Path $windowsDir 'START-KOLIS.cmd') 'Démarre KOLIS-BF, KOLIS SUPERVISION ADMIN, l''API et la blockchain locale de test' 137
New-KolisShortcut 'KOLIS - Arrêter' (Join-Path $windowsDir 'STOP-KOLIS.cmd') 'Arrête les services KOLIS (données conservées, sauvegarde automatique)' 27
New-KolisShortcut 'KOLIS - État' (Join-Path $windowsDir 'STATUS-KOLIS.cmd') 'Affiche l''état des services KOLIS, de la base et des sauvegardes' 23
New-KolisShortcut 'KOLIS - Scripts' $windowsDir 'Dossier des scripts KOLIS (installation, tests, sauvegardes, restauration)' 3
