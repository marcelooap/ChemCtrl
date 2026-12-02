@echo off
cd /d "%~dp0.."
echo === DRY-RUN ===
node scripts\fix-repclean-all-overdraws.mjs
if errorlevel 1 (
  echo DRY-RUN FALHOU
  pause
  exit /b 1
)
echo.
echo === APPLY ===
node scripts\fix-repclean-all-overdraws.mjs --apply
if errorlevel 1 (
  echo APPLY FALHOU
  pause
  exit /b 1
)
echo.
echo === AUDIT ===
node scripts\audit-repclean-saldos.mjs > scripts\audit-repclean-saldos-after.txt 2>&1
type scripts\audit-repclean-saldos-after.txt
echo.
echo Concluido. Saida do audit em scripts\audit-repclean-saldos-after.txt
pause
