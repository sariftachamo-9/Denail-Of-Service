@echo off
echo [INFO] Installing dependencies...
pip install -r requirements.txt
if %ERRORLEVEL% NEQ 0 (
    echo [ERROR] Failed to install dependencies. Please ensure Python and pip are installed and in your PATH.
    pause
    exit /b
)

echo.
echo [INFO] Starting DDoS Monitor...
echo [INFO] Open http://localhost:5000 in your browser.
python dos_flask.py
pause
