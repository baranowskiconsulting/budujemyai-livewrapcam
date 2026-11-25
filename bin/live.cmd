@ECHO off
REM live - plik startowy narzedzia dla cmd.exe (wzorzec npm cmd-shim). Tylko ASCII i CRLF.
GOTO start
:find_dp0
SET dp0=%~dp0
EXIT /b
:start
SETLOCAL
CALL :find_dp0
SET "_prog=node"
endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%" "%dp0%..\src\live.js" %*
