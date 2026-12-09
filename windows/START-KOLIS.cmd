@echo off
rem ===================================================================
rem  KOLIS - Demarrage
rem  Demarre la blockchain locale, l'API, KOLIS-BF et l'administration.
rem  La logique est dans scripts\kolis-local.mjs (Node.js).
rem ===================================================================
setlocal
chcp 65001 >nul
title KOLIS - Demarrage
call "%~dp0_kolis.cmd" start %*
exit /b %ERRORLEVEL%
