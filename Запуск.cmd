@echo off
setlocal
pushd "%~dp0" || exit /b 1
where.exe node.exe >nul 2>nul
if errorlevel 1 (
  echo Please install Node.js 22 LTS, then run this file again.
  goto failed
)
node.exe -e "fetch('http://localhost:8081/',{signal:AbortSignal.timeout(1200)}).then(r=>r.text()).then(s=>process.exit(s.includes('<title>\u0421\u0442\u0430\u043d\u0446\u0438\u044f \u0443\u043f\u0440\u0430\u0432\u043b\u0435\u043d\u0438\u044f</title>')?0:1)).catch(()=>process.exit(1))"
if not errorlevel 1 (
  start "" "http://localhost:8081/"
  popd
  exit /b 0
)
if not exist "node_modules\.bin\expo.cmd" (
  call npm.cmd ci
  if errorlevel 1 goto failed
)
call npm.cmd run web
if errorlevel 1 goto failed
popd
exit /b 0

:failed
pause
popd
exit /b 1
