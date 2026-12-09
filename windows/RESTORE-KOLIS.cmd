@echo off
rem ===================================================================
rem  KOLIS - Restauration
rem  Restauration avec confirmation explicite ; l'etat actuel est conserve.
rem  La logique est dans scripts\kolis-local.mjs (Node.js).
rem ===================================================================
setlocal
chcp 65001 >nul
title KOLIS - Restauration
call "%~dp0_kolis.cmd" restore %*
exit /b %ERRORLEVEL%
