@echo off
rem ===================================================================
rem  KOLIS - Administrateurs de demonstration
rem  Un administrateur par role ; authentification du proprietaire requise.
rem  La logique est dans scripts\kolis-local.mjs (Node.js).
rem ===================================================================
setlocal
chcp 65001 >nul
title KOLIS - Administrateurs de demonstration
call "%~dp0_kolis.cmd" demo-admins %*
exit /b %ERRORLEVEL%
