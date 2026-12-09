@echo off
rem ===================================================================
rem  KOLIS - Diagnostic (lecture seule)
rem  Verifie systeme, Node.js, dependances, configuration, processus,
rem  ports, reponses HTTP, blockchain locale, base et journaux.
rem  Ne demarre, n'arrete, ne modifie et ne supprime rien.
rem  Rapport (secrets masques) : kolis-local\reports\diagnostic-*.txt
rem ===================================================================
setlocal
chcp 65001 >nul
title KOLIS - Diagnostic
call "%~dp0_kolis.cmd" diagnose %*
exit /b %ERRORLEVEL%
