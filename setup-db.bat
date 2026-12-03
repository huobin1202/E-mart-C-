@echo off
setlocal

rem Cap nhat cau truc database, sua du lieu mau bi lech va bo sung du lieu thong ke rai theo quy/nam.
rem Database dang co du lieu duoc giu nguyen; chay lai nhieu lan an toan.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0Staff-E-commerce-main\scripts\setup-db.ps1" -SeedDemoData
if errorlevel 1 (
  echo.
  echo Thiet lap database THAT BAI. Xem loi o tren.
  pause
  exit /b 1
)
echo.
echo Thiet lap database xong. Khoi dong lai backend de nap du lieu moi.
pause
