@echo off
rem ===================================================================
rem  KOLIS - Installation
rem  Installation idempotente : peut etre relance sans perte de donnees.
rem  La logique est dans scripts\kolis-local.mjs (Node.js).
rem ===================================================================
setlocal
chcp 65001 >nul
title KOLIS - Installation
call "%~dp0_kolis.cmd" install %*
exit /b %ERRORLEVEL%
