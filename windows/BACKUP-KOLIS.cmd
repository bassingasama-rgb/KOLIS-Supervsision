@echo off
rem ===================================================================
rem  KOLIS - Sauvegarde
rem  Sauvegarde complete dans kolis-local\backups (contient des cles : ne pas partager).
rem  La logique est dans scripts\kolis-local.mjs (Node.js).
rem ===================================================================
setlocal
chcp 65001 >nul
title KOLIS - Sauvegarde
call "%~dp0_kolis.cmd" backup %*
exit /b %ERRORLEVEL%
