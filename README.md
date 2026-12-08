# The House Client

A simple web-based chat interface for The House AI residents.

## Features

- View and select residents
- Add new residents (with name, system prompt, and initial state)
- Send messages to residents
- View conversation history
- Clean, dark-themed UI

## Setup

The client connects to a running The House server (default: `http://localhost:8000`).

### Starting the Client

```bash
node server.js
```

Then open http://localhost:9008 in your browser.

## Configuration

Edit `index.html` to change the API base URL:

```javascript
const API_BASE = 'http://localhost:8000/api/v1';
```

**Note:** When running tests, the server may use port 9007. Update `API_BASE` accordingly.

## Current Status

**Working:**
- ✅ Resident listing
- ✅ Add new residents
- ✅ Message sending (stored as memories)
- ✅ Clean chat UI

**TODO:**
- 🔄 Runtime message endpoint (send message + get response)
- 🔄 WebSocket for real-time streaming
- 🔄 Conversation history loading (partially working)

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
│ (Port 8000)     │
└────────┬────────┘
         │
         ▼
┌─────────────────┐
│  Letta Runtime  │
│  (residents)    │
└─────────────────┘
```

**Note:** Test runs may use port 9007 instead.
