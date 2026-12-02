@echo off
cd /d c:\Users\mamaral\Documents\ChemCtrl
echo === START %DATE% %TIME% > ocupado-test-out.txt
npx --yes vite-node@3.2.4 src\modules\transbordo\lib\tankaUnificada.ocupado.test.mjs >> ocupado-test-out.txt 2>&1
echo EXIT=%ERRORLEVEL% >> ocupado-test-out.txt
echo === DONE %DATE% %TIME% >> ocupado-test-out.txt
