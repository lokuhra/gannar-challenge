@echo off
rem Prints the first 12 hex characters of the SHA-256 of a Dockerfile, to tag build images by content (V-B6):
rem a changed Dockerfile gives a new tag, so the scripts rebuild instead of reusing an old image.
rem Usage:  scripts\image-tag.cmd <path-to-Dockerfile>
setlocal
if "%~1"=="" exit /b 2
if not exist "%~1" exit /b 2
set "SC_HASH="
for /f "skip=1 delims=" %%H in ('certutil -hashfile "%~1" SHA256') do if not defined SC_HASH set "SC_HASH=%%H"
if not defined SC_HASH exit /b 1
echo %SC_HASH:~0,12%
exit /b 0
