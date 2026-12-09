@echo off
rem ===================================================================
rem  KOLIS - lanceur commun des scripts Windows (ne pas lancer seul).
rem  Se place a la racine du projet (chemins avec espaces pris en charge),
rem  verifie Node.js puis appelle scripts\kolis-local.mjs.
rem ===================================================================
setlocal
cd /d "%~dp0.."
where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo  [KOLIS] Node.js est introuvable sur ce PC.
  echo          Installez Node.js 22 LTS ^(ou 24 LTS^) depuis https://nodejs.org
  echo          puis relancez ce fichier. Aucun droit administrateur n'est requis
  echo          pour KOLIS lui-meme.
  echo.
  if not defined KOLIS_NO_PAUSE pause
  exit /b 1
)
node "%~dp0..\scripts\kolis-local.mjs" %*
set "KOLIS_RC=%ERRORLEVEL%"
echo.
if not "%KOLIS_RC%"=="0" echo  [KOLIS] Termine avec un probleme ^(code %KOLIS_RC%^) : lisez les messages ci-dessus.
if not defined KOLIS_NO_PAUSE pause
exit /b %KOLIS_RC%
