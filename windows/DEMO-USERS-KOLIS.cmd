@echo off
rem ===================================================================
rem  KOLIS - Comptes de demonstration
rem  Acheteur et vendeur de DEMONSTRATION (KOLIS doit etre demarre).
rem  La logique est dans scripts\kolis-local.mjs (Node.js).
rem ===================================================================
setlocal
chcp 65001 >nul
title KOLIS - Comptes de demonstration
call "%~dp0_kolis.cmd" demo-users %*
exit /b %ERRORLEVEL%
