# Productive+

Productive+ is a Windows-friendly Electron app that sits on the edge of your screen, nudges you into focused 1-hour work blocks, asks for progress updates every hour, tracks pauses with reasons, and exposes a browser dashboard with login.

## What it does

- Shows a side overlay when the system/app starts
- Starts 1-hour work cycles
- Prompts for a progress update after every hour
- Requires a reason when work is paused
- Tracks pause duration separately from work duration
- Generates an end-of-day summary with hour-wise entries and total work time
- Serves a dashboard website with login for reviewing day and week progress

## Run it

```powershell
npm.cmd install
npm.cmd start
```

## Default dashboard login

- Username: `sri`
- Password: `letswork`

You can later replace the default credentials in the app data folder once the app has been launched the first time.
