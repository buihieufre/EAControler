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
- Applies lifecycle transitions via agent:
  - `START` / `RESUME` re-enable trading (`START` also re-arms one half-manual cycle).
  - `PAUSE` stops new entries and cancels resting orders; open positions keep being managed.
  - `STOP` is graceful: no new cycles, the current cycle is allowed to finish, then the EA reports `STOPPED`.
  - `FORCE_STOP` closes every position and deletes every pending order (magic + symbol) immediately, then stops.
  - `SET_MODE` switches `AUTO` (loop cycles) or `HALF_MANUAL` (one cycle per `START`, then auto-stop). The "cycle done" flag is persisted in an MQL5 terminal global variable so an EA restart cannot silently run an extra cycle.
- Sends heartbeats (`BOT_HEARTBEAT`, account metrics, positions, pending orders,
  closed trades) via agent → gateway.
- Executes config-driven risk limits; closes positions only via issued
  `CLOSE_*` commands (`CLOSE_POSITIONS`, `CLOSE_PENDING_ORDERS`, `CLOSE_ALL`,
  `CLOSE_PROFITABLE`, `CLOSE_LOSING`). The profit-scoped variants close only
  positions with positive/negative floating P/L (including swap), scoped to the
  bot magic and symbol.

## 3. Verification

Close commands only reach `COMPLETED` when the EA confirms zero remaining
positions/pending orders; otherwise the result carries typed error codes
(`POSITIONS_REMAIN`, `PENDING_ORDERS_REMAIN`, `PROFITABLE_POSITIONS_REMAIN`,
`LOSING_POSITIONS_REMAIN`, `VERIFICATION_MISSING`).

## 4. Compilation status

`mql5/BotThePincer_Platform.mq5` compiles clean with MetaEditor 5
(0 errors, 0 warnings) and produces `BotThePincer_Platform.ex5`. The standalone
bridge (`mql5/PlatformBridgeEA.mq5`) still needs a local compile before use.
