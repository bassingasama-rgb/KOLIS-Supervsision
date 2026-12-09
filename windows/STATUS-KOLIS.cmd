@echo off
rem ===================================================================
rem  KOLIS - Etat
rem  Etat des services, de la base, de la chaine et des sauvegardes.
rem  La logique est dans scripts\kolis-local.mjs (Node.js).
rem ===================================================================
setlocal
chcp 65001 >nul
title KOLIS - Etat
call "%~dp0_kolis.cmd" status %*
exit /b %ERRORLEVEL%
