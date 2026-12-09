@echo off
rem ===================================================================
rem  KOLIS - Creation du proprietaire
rem  Procedure securisee de creation du Super Admin (vos identifiants).
rem  La logique est dans scripts\kolis-local.mjs (Node.js).
rem ===================================================================
setlocal
chcp 65001 >nul
title KOLIS - Creation du proprietaire
call "%~dp0_kolis.cmd" create-owner %*
exit /b %ERRORLEVEL%
