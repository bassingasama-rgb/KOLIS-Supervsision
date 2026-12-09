@echo off
rem ===================================================================
rem  KOLIS - Arret
rem  Arrete uniquement les services KOLIS, puis sauvegarde automatique.
rem  La logique est dans scripts\kolis-local.mjs (Node.js).
rem ===================================================================
setlocal
chcp 65001 >nul
title KOLIS - Arret
call "%~dp0_kolis.cmd" stop %*
exit /b %ERRORLEVEL%
