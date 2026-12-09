# MQL5 EA (PlatformBridgeEA)

Source: `mql5/PlatformBridgeEA.mq5`.

## 1. Init-only inputs

The EA reads inputs once at initialization and does not re-read them afterwards:

| Input | Meaning |
| --- | --- |
| `AgentBaseUrl` | Agent local URL, e.g. `http://127.0.0.1:47831` |
| `LocalToken` | Agent local token (from enrollment) |
| `BotKey` | Bot key issued by the platform (unique per account) |
| `TerminalKey` | Terminal key from web UI |
| `MagicNumber` | Bot magic number (must match web UI) |
| `EaInstanceSuffix` | Instance suffix to disambiguate terminals |
| `SymbolOverride` | Optional symbol override (default chart symbol) |
| `HeartbeatSeconds` | Local heartbeat / poll interval (default 3) |
| `DebugLogging` | Verbose logging |

## 2. Runtime loop

- Polls agent local API for commands (`desiredState`, `configVersion`,
  `runtimeConfig`, `commands`).
- Applies lifecycle transitions (start/pause/stop) via agent.
- Sends heartbeats (`BOT_HEARTBEAT`, account metrics, positions, pending orders,
  closed trades) via agent → gateway.
- Executes config-driven risk limits; closes positions only via issued
  `CLOSE_*` commands.

## 3. Verification

Close commands only reach `COMPLETED` when the EA confirms zero remaining
positions/pending orders; otherwise the result carries typed error codes
(`POSITIONS_REMAIN`, `PENDING_ORDERS_REMAIN`, `VERIFICATION_MISSING`).

## 4. Compilation status

**Not compiled in this environment.** The EA source is complete but must be
compiled inside a Windows environment with MetaTrader 5 terminal + MetaEditor
before it can run. See `docs/DEPLOYMENT_CHECKLIST.md`.
