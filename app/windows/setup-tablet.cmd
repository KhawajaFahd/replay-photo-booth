@echo off
rem Double-click this. Windows will ask for permission; choose Yes.
powershell -NoProfile -Command "Start-Process powershell -Verb RunAs -ArgumentList '-NoProfile -ExecutionPolicy Bypass -File \"%~dp0setup-tablet.ps1\"'"
