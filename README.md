# The House Client

A simple web-based chat interface for The House AI residents.

## Features

- View and select residents
- Send messages to residents
- View conversation history
- Clean, dark-themed UI

## Setup

The client connects to a running The House server (default: `http://localhost:9007`).

### Starting the Client

```bash
node server.js
```

Then open http://localhost:9008 in your browser.

## Configuration

Edit `index.html` to change the API base URL:

```javascript
const API_BASE = 'http://localhost:9007/api/v1';
```

## Current Status

**Working:**
- ✅ Resident listing
- ✅ Message sending (stored as memories)
- ✅ Clean chat UI

**TODO:**
- 🔄 Runtime message endpoint (send message + get response)
- 🔄 WebSocket for real-time streaming
- 🔄 Conversation history loading

## Architecture

```
┌─────────────────┐
│   Web Browser   │
│   (Port 9008)   │
└────────┬────────┘
         │ HTTP
         ▼
┌─────────────────┐
│ The House API   │
│ (Port 9007)     │
└────────┬────────┘
         │
         ▼
┌─────────────────┐
│  Letta Runtime  │
│  (residents)    │
└─────────────────┘
```
