@echo off
rem ===================================================================
rem  KOLIS - Tests
rem  Tous les tests ; rapport horodate dans kolis-local\reports.
rem  La logique est dans scripts\kolis-local.mjs (Node.js).
rem ===================================================================
setlocal
chcp 65001 >nul
title KOLIS - Tests
call "%~dp0_kolis.cmd" test %*
exit /b %ERRORLEVEL%
