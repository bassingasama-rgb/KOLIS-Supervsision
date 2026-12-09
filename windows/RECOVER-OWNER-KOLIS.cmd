@echo off
rem ===================================================================
rem  KOLIS - Recuperation du proprietaire
rem  Reinitialise l'acces du Super Admin (motif obligatoire, journalise).
rem  La logique est dans scripts\kolis-local.mjs (Node.js).
rem ===================================================================
setlocal
chcp 65001 >nul
title KOLIS - Recuperation du proprietaire
call "%~dp0_kolis.cmd" recover-owner %*
exit /b %ERRORLEVEL%
