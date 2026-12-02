@echo off
cd /d "%~dp0"
echo Serving this folder at http://127.0.0.1:8899/shell.html
echo Keep this window open while using the prototype. Press Ctrl+C to stop.
start "" "http://127.0.0.1:8899/shell.html"
python -m http.server 8899
