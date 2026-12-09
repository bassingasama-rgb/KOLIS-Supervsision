@echo off
rem ===================================================================
rem  KOLIS - Avance du temps de la chaine locale
rem  Pour tester les delais (liberation automatique, expiration d'un litige).
rem  La logique est dans scripts\kolis-local.mjs (Node.js).
rem ===================================================================
setlocal
chcp 65001 >nul
title KOLIS - Avance du temps de la chaine locale
set /p "KOLIS_DAYS=Nombre de jours a ajouter au temps de la chaine LOCALE (ex. 22) : "
call "%~dp0_kolis.cmd" advance-time %KOLIS_DAYS% %*
exit /b %ERRORLEVEL%
