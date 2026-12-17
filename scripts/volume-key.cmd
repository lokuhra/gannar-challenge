@echo off
rem Prints the key that names the build volumes of the working tree at %1 (gn-nm-<key>...).
rem Every script that names a volume calls this one, so the name is the same however the drive letter or the
rem folders were typed (D: against d:): Docker names are case sensitive, and two spellings once left two
rem volumes of 41 and 53 GB for one tree.
setlocal EnableDelayedExpansion
set "KEY=%~1"
set "KEY=!KEY:\=_!"
set "KEY=!KEY::=!"
set "KEY=!KEY: =_!"
for %%L in (a b c d e f g h i j k l m n o p q r s t u v w x y z) do set "KEY=!KEY:%%L=%%L!"
echo !KEY!
