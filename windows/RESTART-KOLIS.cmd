@echo off
rem ===================================================================
rem  KOLIS - Redemarrage
rem  STOP puis START.
rem  La logique est dans scripts\kolis-local.mjs (Node.js).
rem ===================================================================
setlocal
chcp 65001 >nul
title KOLIS - Redemarrage
call "%~dp0_kolis.cmd" restart %*
exit /b %ERRORLEVEL%
