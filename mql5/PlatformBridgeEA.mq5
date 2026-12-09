//+------------------------------------------------------------------+
//|                                             PlatformBridgeEA.mq5 |
//|   MT5 Bot Management Platform — local bridge expert advisor       |
//|                                                                  |
//|   This EA never connects to the public backend. It talks only to  |
//|   the platform agent on 127.0.0.1. All commands arrive through    |
//|   the agent; all results and snapshots return through the agent.  |
//+------------------------------------------------------------------+
#property copyright "Internal MT5 Platform"
#property version   "1.00"
#property description "Bridge EA for the internal MT5 Bot Management Platform."
#property strict

#include <Trade\Trade.mqh>

// ─────────────────────────── Init-only inputs ───────────────────────────
// These are MQL5 input parameters. They are read once when the EA is
// attached and cannot be changed at runtime. Runtime risk/behaviour settings
// are delivered separately by the platform and are versioned there.
input string AgentBaseUrl      = "http://127.0.0.1:47831"; // Agent local URL
input string LocalToken        = "";                       // Agent local token (from agent enroll)
input string BotKey            = "";                       // Bot key (from web UI)
input string TerminalKey       = "";                       // Terminal key (from web UI)
input long   MagicNumber       = 0;                        // Bot magic number (must match web UI)
input string EaInstanceSuffix  = "01";                     // Suffix to distinguish this terminal instance
input string SymbolOverride    = "";                       // Optional symbol override (default: chart symbol)
input int    HeartbeatSeconds  = 3;                        // Local heartbeat / command poll interval
input bool   DebugLogging      = false;                    // Verbose logging

// ─────────────────────────── Runtime state ───────────────────────────
#define STATE_STOPPED "STOPPED"
#define STATE_PAUSED  "PAUSED"
#define STATE_RUNNING "RUNNING"
#define STATE_CLOSING "CLOSING"

string gState = STATE_STOPPED;
string gDesiredState = STATE_STOPPED;
string gSymbol = "";
long   gMagic = 0;
string gEaInstanceId = "";
bool   gRegistered = false;
datetime gLastRegisterAttempt = 0;
datetime gLastHeartbeat = 0;

// Runtime configuration (versioned on the platform, applied without restart).
int    gConfigVersion = 0;
int    gMaxOpenPositions = 3;
double gRiskPercent = 1.0;
int    gMaxSpreadPoints = 30;
double gDailyLossLimitPercent = 5.0;
int    gTradeStartHour = 0;
int    gTradeEndHour = 23;
bool   gCloseOnEquityStop = false;
double gDayStartEquity = 0.0;
int    gDayOfYear = -1;

CTrade gTrade;

// Command dedup / result replay log.
string gCmdIds[];
string gCmdStatus[];
string gCmdError[];
string gCmdRemPos[];
string gCmdRemOrd[];
string gCommandLogFile = "";
int    gMaxRememberedCommands = 500;

// Results that could not be delivered yet.
string gPendingResults[];

// Closed-deal scan cursor.
datetime gHistoryFrom = 0;

// ─────────────────────────── Small JSON helpers ───────────────────────────

string JsonEscape(const string value)
{
   string out = value;
   StringReplace(out, "\\", "\\\\");
   StringReplace(out, "\"", "\\\"");
   StringReplace(out, "\r", " ");
   StringReplace(out, "\n", " ");
   return out;
}

string IsoFromTime(const datetime value)
{
   MqlDateTime parts;
   TimeToStruct(value, parts);
   return StringFormat("%04d-%02d-%02dT%02d:%02d:%02dZ",
                       parts.year, parts.mon, parts.day,
                       parts.hour, parts.min, parts.sec);
}

string IsoNow()
{
   return IsoFromTime(TimeGMT());
}

string Num(const double value, const int digits = 2)
{
   return DoubleToString(value, digits);
}

int FindKey(const string json, const string key, const int from = 0)
{
   return StringFind(json, "\"" + key + "\":", from);
}

string SubstrObj(const string json, const int openPos)
{
   if(openPos < 0 || openPos >= StringLen(json))
      return "";
   int depth = 0;
   bool inString = false;
   bool escaped = false;
   for(int i = openPos; i < StringLen(json); i++)
   {
      ushort ch = StringGetCharacter(json, i);
      if(inString)
      {
         if(escaped) { escaped = false; continue; }
         if(ch == '\\') { escaped = true; continue; }
         if(ch == '"') inString = false;
         continue;
      }
      if(ch == '"') { inString = true; continue; }
      if(ch == '{') depth++;
      else if(ch == '}')
      {
         depth--;
         if(depth == 0)
            return StringSubstr(json, openPos, i - openPos + 1);
      }
   }
   return "";
}

string ExtractString(const string json, const string key, const int from = 0)
{
   int keyPos = FindKey(json, key, from);
   if(keyPos < 0) return "";
   int len = StringLen(json);
   int valuePos = keyPos + StringLen(key) + 3;
   while(valuePos < len)
   {
      ushort ch = StringGetCharacter(json, valuePos);
      if(ch != ' ' && ch != '\t' && ch != '\r' && ch != '\n') break;
      valuePos++;
   }
   if(valuePos >= len) return "";
   if(StringSubstr(json, valuePos, 4) == "null") return "";
   if(StringGetCharacter(json, valuePos) != '"') return "";
   int endPos = valuePos + 1;
   bool escaped = false;
   while(endPos < len)
   {
      ushort ch = StringGetCharacter(json, endPos);
      if(escaped) { escaped = false; endPos++; continue; }
      if(ch == '\\') { escaped = true; endPos++; continue; }
      if(ch == '"') break;
      endPos++;
   }
   return StringSubstr(json, valuePos + 1, endPos - valuePos - 1);
}

double ExtractNumber(const string json, const string key, const double fallback, const int from = 0)
{
   int keyPos = FindKey(json, key, from);
   if(keyPos < 0) return fallback;
   int len = StringLen(json);
   int valuePos = keyPos + StringLen(key) + 3;
   while(valuePos < len)
   {
      ushort ch = StringGetCharacter(json, valuePos);
      if(ch != ' ' && ch != '\t' && ch != '\r' && ch != '\n') break;
      valuePos++;
   }
   int endPos = valuePos;
   while(endPos < len)
   {
      ushort ch = StringGetCharacter(json, endPos);
      if((ch >= '0' && ch <= '9') || ch == '-' || ch == '+' || ch == '.' || ch == 'e' || ch == 'E')
         endPos++;
      else
         break;
   }
   if(endPos == valuePos) return fallback;
   string token = StringSubstr(json, valuePos, endPos - valuePos);
   double parsed = StringToDouble(token);
   return parsed;
}

bool ExtractBool(const string json, const string key, const bool fallback, const int from = 0)
{
   int keyPos = FindKey(json, key, from);
   if(keyPos < 0) return fallback;
   int valuePos = keyPos + StringLen(key) + 3;
   if(StringSubstr(json, valuePos, 4) == "true") return true;
   if(StringSubstr(json, valuePos, 5) == "false") return false;
   return fallback;
}

string ExtractObject(const string json, const string key)
{
   int keyPos = FindKey(json, key);
   if(keyPos < 0) return "";
   int openPos = StringFind(json, "{", keyPos);
   if(openPos < 0) return "";
   return SubstrObj(json, openPos);
}

// ─────────────────────────── Local agent HTTP ───────────────────────────

bool LocalPost(const string path, const string body, string &response, int &status)
{
   string url = AgentBaseUrl + path;
   string headers = "Content-Type: application/json\r\nx-agent-token: " + LocalToken + "\r\n";
   char data[];
   char result[];
   string resultHeaders = "";
   int length = StringLen(body);
   ArrayResize(data, length);
   StringToCharArray(body, data, 0, length, CP_UTF8);
   ResetLastError();
   status = WebRequest("POST", url, headers, 5000, data, result, resultHeaders);
   if(status == -1)
   {
      int code = GetLastError();
      if(code == 4060)
         Print("WEBREQUEST NOT ALLOWED: add ", AgentBaseUrl, " to Tools > Options > Expert Advisors > Allow WebRequest for listed URL.");
      else
         Print("Local agent request failed (", path, "), error ", code);
      return false;
   }
   response = CharArrayToString(result, 0, WHOLE_ARRAY, CP_UTF8);
   if(DebugLogging)
      Print("Agent ", path, " -> HTTP ", status);
   return (status >= 200 && status < 300);
}

// ─────────────────────────── Snapshot builders ───────────────────────────

string AccountJson()
{
   long login = AccountInfoInteger(ACCOUNT_LOGIN);
   string broker = JsonEscape(AccountInfoString(ACCOUNT_COMPANY));
   string server = JsonEscape(AccountInfoString(ACCOUNT_SERVER));
   string currency = JsonEscape(AccountInfoString(ACCOUNT_CURRENCY));
   long leverage = AccountInfoInteger(ACCOUNT_LEVERAGE);
   double balance = AccountInfoDouble(ACCOUNT_BALANCE);
   double equity = AccountInfoDouble(ACCOUNT_EQUITY);
   double margin = AccountInfoDouble(ACCOUNT_MARGIN);
   double freeMargin = AccountInfoDouble(ACCOUNT_MARGIN_FREE);
   double floating = AccountInfoDouble(ACCOUNT_PROFIT);
   return StringFormat(
      "{\"login\":\"%I64d\",\"broker\":\"%s\",\"server\":\"%s\",\"currency\":\"%s\",\"leverage\":%I64d,"
      "\"balance\":%s,\"equity\":%s,\"margin\":%s,\"freeMargin\":%s,\"floatingPl\":%s,\"updatedAt\":\"%s\"}",
      login, broker, server, currency, leverage,
      Num(balance), Num(equity), Num(margin), Num(freeMargin), Num(floating), IsoNow());
}

string PositionsJson()
{
   string json = "[";
   int total = PositionsTotal();
   bool first = true;
   for(int i = 0; i < total; i++)
   {
      ulong ticket = PositionGetTicket(i);
      if(ticket == 0) continue;
      if(!PositionSelectByTicket(ticket)) continue;
      string symbol = JsonEscape(PositionGetString(POSITION_SYMBOL));
      long type = PositionGetInteger(POSITION_TYPE);
      string side = (type == POSITION_TYPE_BUY) ? "BUY" : "SELL";
      double sl = PositionGetDouble(POSITION_SL);
      double tp = PositionGetDouble(POSITION_TP);
      long magic = PositionGetInteger(POSITION_MAGIC);
      datetime opened = (datetime)PositionGetInteger(POSITION_TIME);
      string slJson = (sl > 0.0) ? Num(sl, 5) : "null";
      string tpJson = (tp > 0.0) ? Num(tp, 5) : "null";
      if(!first) json += ",";
      first = false;
      json += StringFormat(
         "{\"ticket\":\"%I64u\",\"symbol\":\"%s\",\"side\":\"%s\",\"volume\":%s,"
         "\"openPrice\":%s,\"currentPrice\":%s,\"stopLoss\":%s,\"takeProfit\":%s,"
         "\"profit\":%s,\"commission\":0,\"swap\":%s,\"magicNumber\":%I64d,\"openedAt\":\"%s\"}",
         ticket, symbol, side,
         Num(PositionGetDouble(POSITION_VOLUME), 2),
         Num(PositionGetDouble(POSITION_PRICE_OPEN), 5),
         Num(PositionGetDouble(POSITION_PRICE_CURRENT), 5),
         slJson, tpJson,
         Num(PositionGetDouble(POSITION_PROFIT)),
         Num(PositionGetDouble(POSITION_SWAP)),
         magic, IsoFromTime(opened));
   }
   return json + "]";
}

string PendingOrdersJson()
{
   string json = "[";
   int total = OrdersTotal();
   bool first = true;
   for(int i = 0; i < total; i++)
   {
      ulong ticket = OrderGetTicket(i);
      if(ticket == 0) continue;
      if(!OrderSelect(ticket)) continue;
      long type = OrderGetInteger(ORDER_TYPE);
      string typeName = "UNKNOWN";
      switch(type)
      {
         case ORDER_TYPE_BUY_LIMIT:      typeName = "BUY_LIMIT"; break;
         case ORDER_TYPE_SELL_LIMIT:     typeName = "SELL_LIMIT"; break;
         case ORDER_TYPE_BUY_STOP:       typeName = "BUY_STOP"; break;
         case ORDER_TYPE_SELL_STOP:      typeName = "SELL_STOP"; break;
         case ORDER_TYPE_BUY_STOP_LIMIT: typeName = "BUY_STOP_LIMIT"; break;
         case ORDER_TYPE_SELL_STOP_LIMIT:typeName = "SELL_STOP_LIMIT"; break;
         default:                        typeName = "UNKNOWN"; break;
      }
      double sl = OrderGetDouble(ORDER_SL);
      double tp = OrderGetDouble(ORDER_TP);
      string slJson = (sl > 0.0) ? Num(sl, 5) : "null";
      string tpJson = (tp > 0.0) ? Num(tp, 5) : "null";
      if(!first) json += ",";
      first = false;
      json += StringFormat(
         "{\"ticket\":\"%I64u\",\"symbol\":\"%s\",\"orderType\":\"%s\",\"volume\":%s,"
         "\"price\":%s,\"stopLoss\":%s,\"takeProfit\":%s,\"magicNumber\":%I64d,\"placedAt\":\"%s\"}",
         ticket, JsonEscape(OrderGetString(ORDER_SYMBOL)), typeName,
         Num(OrderGetDouble(ORDER_VOLUME_INITIAL), 2),
         Num(OrderGetDouble(ORDER_PRICE_OPEN), 5),
         slJson, tpJson,
         OrderGetInteger(ORDER_MAGIC),
         IsoFromTime((datetime)OrderGetInteger(ORDER_TIME_SETUP)));
   }
   return json + "]";
}

string ClosedTradesJson()
{
   datetime from = gHistoryFrom;
   if(from <= 0) from = TimeCurrent() - 3600;
   datetime to = TimeCurrent() + 60;
   if(!HistorySelect(from, to))
      return "[]";

   string json = "[";
   bool first = true;
   int total = HistoryDealsTotal();
   for(int i = 0; i < total; i++)
   {
      ulong ticket = HistoryDealGetTicket(i);
      if(ticket == 0) continue;
      long entry = HistoryDealGetInteger(ticket, DEAL_ENTRY);
      if(entry != DEAL_ENTRY_OUT && entry != DEAL_ENTRY_OUT_BY)
         continue;
      long dealType = HistoryDealGetInteger(ticket, DEAL_TYPE);
      string side = (dealType == DEAL_TYPE_SELL) ? "BUY" : "SELL";
      double sl = HistoryDealGetDouble(ticket, DEAL_SL);
      double tp = HistoryDealGetDouble(ticket, DEAL_TP);
      string slJson = (sl > 0.0) ? Num(sl, 5) : "null";
      string tpJson = (tp > 0.0) ? Num(tp, 5) : "null";
      long positionId = HistoryDealGetInteger(ticket, DEAL_POSITION_ID);
      if(!first) json += ",";
      first = false;
      json += StringFormat(
         "{\"ticket\":\"%I64u\",\"orderTicket\":\"%I64d\",\"symbol\":\"%s\",\"side\":\"%s\","
         "\"volume\":%s,\"entryPrice\":null,\"exitPrice\":%s,\"stopLoss\":%s,\"takeProfit\":%s,"
         "\"profit\":%s,\"commission\":%s,\"swap\":%s,\"magicNumber\":%I64d,"
         "\"openedAt\":null,\"closedAt\":\"%s\"}",
         ticket, positionId,
         JsonEscape(HistoryDealGetString(ticket, DEAL_SYMBOL)), side,
         Num(HistoryDealGetDouble(ticket, DEAL_VOLUME), 2),
         Num(HistoryDealGetDouble(ticket, DEAL_PRICE), 5),
         slJson, tpJson,
         Num(HistoryDealGetDouble(ticket, DEAL_PROFIT)),
         Num(HistoryDealGetDouble(ticket, DEAL_COMMISSION)),
         Num(HistoryDealGetDouble(ticket, DEAL_SWAP)),
         HistoryDealGetInteger(ticket, DEAL_MAGIC),
         IsoFromTime((datetime)HistoryDealGetInteger(ticket, DEAL_TIME)));
   }
   gHistoryFrom = TimeCurrent() - 60; // overlap; gateway upserts by ticket
   return json + "]";
}

string BotRegisterBody()
{
   return StringFormat(
      "{\"eaInstanceId\":\"%s\",\"botKey\":\"%s\",\"terminalKey\":\"%s\",\"symbol\":\"%s\","
      "\"magicNumber\":%I64d,\"eaVersion\":\"1.00\",\"account\":%s}",
      JsonEscape(gEaInstanceId), JsonEscape(BotKey), JsonEscape(TerminalKey),
      JsonEscape(gSymbol), gMagic, AccountJson());
}

string BotHeartbeatBody()
{
   return StringFormat(
      "{\"eaInstanceId\":\"%s\",\"botKey\":\"%s\",\"state\":\"%s\",\"runtimeConfigVersion\":%d,"
      "\"lastError\":%s,\"account\":%s,\"positions\":%s,\"pendingOrders\":%s,"
      "\"closedTrades\":%s,\"metric\":{\"floatingPl\":%s,\"openPositions\":%d}}",
      JsonEscape(gEaInstanceId), JsonEscape(BotKey), gState, gConfigVersion,
      "null",
      AccountJson(), PositionsJson(), PendingOrdersJson(),
      ClosedTradesJson(),
      Num(AccountInfoDouble(ACCOUNT_PROFIT)),
      PositionsTotal());
}

// ─────────────────────────── Command log (dedup + replay) ───────────────────────────

string CommandLogPath()
{
   string safeBot = BotKey;
   StringReplace(safeBot, "\\", "_");
   StringReplace(safeBot, "/", "_");
   StringReplace(safeBot, ":", "_");
   return "PlatformBridgeEA_" + safeBot + "_commands.csv";
}

void LoadCommandLog()
{
   gCommandLogFile = CommandLogPath();
   ArrayResize(gCmdIds, 0);
   ArrayResize(gCmdStatus, 0);
   ArrayResize(gCmdError, 0);
   ArrayResize(gCmdRemPos, 0);
   ArrayResize(gCmdRemOrd, 0);

   int handle = FileOpen(gCommandLogFile, FILE_READ | FILE_TXT | FILE_ANSI | FILE_SHARE_READ);
   if(handle == INVALID_HANDLE)
      return;

   while(!FileIsEnding(handle))
   {
      string line = FileReadString(handle);
      if(StringLen(line) == 0) continue;
      string parts[];
      if(StringSplit(line, '|', parts) < 5) continue;
      int n = ArraySize(gCmdIds);
      ArrayResize(gCmdIds, n + 1);
      ArrayResize(gCmdStatus, n + 1);
      ArrayResize(gCmdError, n + 1);
      ArrayResize(gCmdRemPos, n + 1);
      ArrayResize(gCmdRemOrd, n + 1);
      gCmdIds[n] = parts[0];
      gCmdStatus[n] = parts[1];
      gCmdError[n] = parts[2];
      gCmdRemPos[n] = parts[3];
      gCmdRemOrd[n] = parts[4];
   }
   FileClose(handle);
   if(DebugLogging)
      Print("Loaded ", ArraySize(gCmdIds), " remembered commands");
}

int FindRemembered(const string commandId)
{
   for(int i = ArraySize(gCmdIds) - 1; i >= 0; i--)
      if(gCmdIds[i] == commandId)
         return i;
   return -1;
}

void RememberCommand(const string commandId, const string status, const string errorCode,
                     const string remPos, const string remOrd)
{
   if(FindRemembered(commandId) >= 0) return;

   int n = ArraySize(gCmdIds);
   ArrayResize(gCmdIds, n + 1);
   ArrayResize(gCmdStatus, n + 1);
   ArrayResize(gCmdError, n + 1);
   ArrayResize(gCmdRemPos, n + 1);
   ArrayResize(gCmdRemOrd, n + 1);
   gCmdIds[n] = commandId;
   gCmdStatus[n] = status;
   gCmdError[n] = errorCode;
   gCmdRemPos[n] = remPos;
   gCmdRemOrd[n] = remOrd;

   int handle = FileOpen(gCommandLogFile, FILE_READ | FILE_WRITE | FILE_TXT | FILE_ANSI | FILE_SHARE_READ);
   if(handle == INVALID_HANDLE)
   {
      Print("WARN: cannot persist command log: ", GetLastError());
      return;
   }
   FileSeek(handle, 0, SEEK_END);
   FileWrite(handle, commandId + "|" + status + "|" + errorCode + "|" + remPos + "|" + remOrd);
   FileClose(handle);

   if(ArraySize(gCmdIds) > gMaxRememberedCommands * 2)
      Print("Command log is growing; consider archiving ", gCommandLogFile);
}

// ─────────────────────────── Command results ───────────────────────────

void QueueResult(const string body)
{
   int n = ArraySize(gPendingResults);
   if(n >= 20) return; // bounded; command results are small
   ArrayResize(gPendingResults, n + 1);
   gPendingResults[n] = body;
}

void SendCommandResultBody(const string body)
{
   string response = "";
   int status = 0;
   if(!LocalPost("/v1/ea/command-result", body, response, status) || status != 202)
   {
      Print("Command result not delivered; queued for retry (status ", status, ")");
      QueueResult(body);
   }
}

void SendCommandResult(const string commandId, const string status, const string errorCode,
                       const string errorMessage, const int remainingPositions,
                       const int remainingPendingOrders)
{
   string remPos = (remainingPositions >= 0) ? IntegerToString(remainingPositions) : "null";
   string remOrd = (remainingPendingOrders >= 0) ? IntegerToString(remainingPendingOrders) : "null";
   string body = StringFormat(
      "{\"eaInstanceId\":\"%s\",\"commandId\":\"%s\",\"status\":\"%s\"",
      JsonEscape(gEaInstanceId), JsonEscape(commandId), status);
   if(StringLen(errorCode) > 0)
      body += ",\"errorCode\":\"" + JsonEscape(errorCode) + "\"";
   if(StringLen(errorMessage) > 0)
      body += ",\"errorMessage\":\"" + JsonEscape(errorMessage) + "\"";
   if(remainingPositions >= 0)
      body += ",\"remainingPositions\":" + remPos;
   if(remainingPendingOrders >= 0)
      body += ",\"remainingPendingOrders\":" + remOrd;
   body += "}";

   SendCommandResultBody(body);
   RememberCommand(commandId, status, errorCode, remPos, remOrd);
}

void ReplayRememberedResult(const int index)
{
   string remPos = gCmdRemPos[index];
   string remOrd = gCmdRemOrd[index];
   string body = StringFormat(
      "{\"eaInstanceId\":\"%s\",\"commandId\":\"%s\",\"status\":\"%s\"",
      JsonEscape(gEaInstanceId), JsonEscape(gCmdIds[index]), gCmdStatus[index]);
   if(StringLen(gCmdError[index]) > 0)
      body += ",\"errorCode\":\"" + JsonEscape(gCmdError[index]) + "\"";
   if(remPos != "null")
      body += ",\"remainingPositions\":" + remPos;
   if(remOrd != "null")
      body += ",\"remainingPendingOrders\":" + remOrd;
   body += "}";
   SendCommandResultBody(body);
}

void FlushPendingResults()
{
   if(ArraySize(gPendingResults) == 0) return;
   string remaining[];
   ArrayResize(remaining, 0);
   for(int i = 0; i < ArraySize(gPendingResults); i++)
   {
      string response = "";
      int status = 0;
      if(LocalPost("/v1/ea/command-result", gPendingResults[i], response, status) && status == 202)
         continue;
      int n = ArraySize(remaining);
      ArrayResize(remaining, n + 1);
      remaining[n] = gPendingResults[i];
   }
   ArrayResize(gPendingResults, 0);
   for(int i = 0; i < ArraySize(remaining); i++)
   {
      int n = ArraySize(gPendingResults);
      ArrayResize(gPendingResults, n + 1);
      gPendingResults[n] = remaining[i];
   }
}

// ─────────────────────────── Runtime configuration ───────────────────────────

bool HourInWindow(const int hour)
{
   if(gTradeStartHour == gTradeEndHour) return true;
   if(gTradeStartHour < gTradeEndHour)
      return (hour >= gTradeStartHour && hour < gTradeEndHour);
   return (hour >= gTradeStartHour || hour < gTradeEndHour);
}

void ApplyConfigJson(const string configJson)
{
   gMaxOpenPositions      = (int)ExtractNumber(configJson, "maxOpenPositions", gMaxOpenPositions);
   gRiskPercent           = ExtractNumber(configJson, "riskPercent", gRiskPercent);
   gMaxSpreadPoints       = (int)ExtractNumber(configJson, "maxSpreadPoints", gMaxSpreadPoints);
   gDailyLossLimitPercent = ExtractNumber(configJson, "dailyLossLimitPercent", gDailyLossLimitPercent);
   gTradeStartHour        = (int)ExtractNumber(configJson, "tradeStartHour", gTradeStartHour);
   gTradeEndHour          = (int)ExtractNumber(configJson, "tradeEndHour", gTradeEndHour);
   gCloseOnEquityStop     = ExtractBool(configJson, "closeOnEquityStop", gCloseOnEquityStop);

   if(gMaxOpenPositions < 0) gMaxOpenPositions = 0;
   if(gRiskPercent < 0.1) gRiskPercent = 0.1;
   if(gRiskPercent > 10.0) gRiskPercent = 10.0;
   if(gMaxSpreadPoints < 0) gMaxSpreadPoints = 0;
   if(gDailyLossLimitPercent < 0.0) gDailyLossLimitPercent = 0.0;
   if(gDailyLossLimitPercent > 100.0) gDailyLossLimitPercent = 100.0;
   if(gTradeStartHour < 0) gTradeStartHour = 0;
   if(gTradeStartHour > 23) gTradeStartHour = 23;
   if(gTradeEndHour < 0) gTradeEndHour = 0;
   if(gTradeEndHour > 23) gTradeEndHour = 23;
}

int CountBotPositions()
{
   int count = 0;
   for(int i = 0; i < PositionsTotal(); i++)
   {
      ulong ticket = PositionGetTicket(i);
      if(ticket == 0) continue;
      if(!PositionSelectByTicket(ticket)) continue;
      if(PositionGetString(POSITION_SYMBOL) != gSymbol) continue;
      if(PositionGetInteger(POSITION_MAGIC) != gMagic) continue;
      count++;
   }
   return count;
}

int CountBotOrders()
{
   int count = 0;
   for(int i = 0; i < OrdersTotal(); i++)
   {
      ulong ticket = OrderGetTicket(i);
      if(ticket == 0) continue;
      if(!OrderSelect(ticket)) continue;
      if(OrderGetString(ORDER_SYMBOL) != gSymbol) continue;
      if(OrderGetInteger(ORDER_MAGIC) != gMagic) continue;
      count++;
   }
   return count;
}

int CloseBotPositions()
{
   int failures = 0;
   for(int i = PositionsTotal() - 1; i >= 0; i--)
   {
      ulong ticket = PositionGetTicket(i);
      if(ticket == 0) continue;
      if(!PositionSelectByTicket(ticket)) continue;
      if(PositionGetString(POSITION_SYMBOL) != gSymbol) continue;
      if(PositionGetInteger(POSITION_MAGIC) != gMagic) continue;
      if(!gTrade.PositionClose(ticket))
      {
         failures++;
         Print("Position close failed for #", ticket, ": ", gTrade.ResultRetcodeDescription());
      }
      Sleep(50);
   }
   return failures;
}

int DeleteBotOrders()
{
   int failures = 0;
   for(int i = OrdersTotal() - 1; i >= 0; i--)
   {
      ulong ticket = OrderGetTicket(i);
      if(ticket == 0) continue;
      if(!OrderSelect(ticket)) continue;
      if(OrderGetString(ORDER_SYMBOL) != gSymbol) continue;
      if(OrderGetInteger(ORDER_MAGIC) != gMagic) continue;
      if(!gTrade.OrderDelete(ticket))
      {
         failures++;
         Print("Pending order delete failed for #", ticket, ": ", gTrade.ResultRetcodeDescription());
      }
      Sleep(50);
   }
   return failures;
}

// ─────────────────────────── Command execution ───────────────────────────

void ExecuteCommand(const string commandId, const string commandType, const string payload)
{
   if(DebugLogging)
      Print("Executing command ", commandType, " id=", commandId);

   string status = "COMPLETED";
   string errorCode = "";
   string errorMessage = "";
   int remainingPositions = -1;
   int remainingPendingOrders = -1;

   if(commandType == "START" || commandType == "RESUME")
   {
      gState = STATE_RUNNING;
   }
   else if(commandType == "PAUSE")
   {
      gState = STATE_PAUSED;
   }
   else if(commandType == "STOP")
   {
      gState = STATE_STOPPED;
   }
   else if(commandType == "UPDATE_CONFIG")
   {
      string configJson = ExtractObject(payload, "config");
      if(StringLen(configJson) == 0)
      {
         status = "FAILED";
         errorCode = "INVALID_CONFIG";
         errorMessage = "Config command did not contain a configuration object.";
      }
      else
      {
         ApplyConfigJson(configJson);
         gConfigVersion = (int)ExtractNumber(payload, "configVersion", gConfigVersion);
      }
   }
   else if(commandType == "CLOSE_POSITIONS" || commandType == "CLOSE_PENDING_ORDERS" || commandType == "CLOSE_ALL")
   {
      string scope = ExtractString(payload, "scope");
      if(commandType == "CLOSE_POSITIONS") scope = "POSITIONS";
      if(commandType == "CLOSE_PENDING_ORDERS") scope = "PENDING";
      if(scope != "POSITIONS" && scope != "PENDING" && scope != "BOTH") scope = "BOTH";

      gState = STATE_CLOSING;
      int failedCloses = 0;
      if(scope == "POSITIONS" || scope == "BOTH")
         failedCloses += CloseBotPositions();
      if(scope == "PENDING" || scope == "BOTH")
         failedCloses += DeleteBotOrders();

      remainingPositions = CountBotPositions();
      remainingPendingOrders = CountBotOrders();

      bool positionsRemain = ((scope == "POSITIONS" || scope == "BOTH") && remainingPositions > 0);
      bool ordersRemain = ((scope == "PENDING" || scope == "BOTH") && remainingPendingOrders > 0);
      if(positionsRemain)
      {
         status = "FAILED";
         errorCode = "POSITIONS_REMAIN";
         errorMessage = IntegerToString(remainingPositions) + " position(s) still open.";
      }
      else if(ordersRemain)
      {
         status = "FAILED";
         errorCode = "PENDING_ORDERS_REMAIN";
         errorMessage = IntegerToString(remainingPendingOrders) + " pending order(s) still open.";
      }
      else if(failedCloses > 0 && status == "COMPLETED")
      {
         // A close attempt failed but nothing matching remains; the goal state
         // was reached. Keep COMPLETED and let the counts be the proof.
         Print("Some close attempts reported errors, but no scoped positions/orders remain.");
      }

      // Return to the desired operating state after closing.
      gState = gDesiredState;
   }
   else
   {
      status = "FAILED";
      errorCode = "UNSUPPORTED_COMMAND";
      errorMessage = "Command type is not supported by this EA version.";
   }

   SendCommandResult(commandId, status, errorCode, errorMessage,
                     remainingPositions, remainingPendingOrders);
}

void ProcessCommandObject(const string commandJson)
{
   string commandId = ExtractString(commandJson, "commandId");
   string commandType = ExtractString(commandJson, "commandType");
   string expiresAt = ExtractString(commandJson, "expiresAt");
   if(StringLen(commandId) == 0 || StringLen(commandType) == 0)
      return;

   if(StringLen(expiresAt) > 0 && StringCompare(IsoNow(), expiresAt) > 0)
   {
      Print("Ignoring expired command ", commandId, " (", commandType, ")");
      return;
   }

   int remembered = FindRemembered(commandId);
   if(remembered >= 0)
   {
      ReplayRememberedResult(remembered);
      return;
   }

   string payload = ExtractObject(commandJson, "payload");
   ExecuteCommand(commandId, commandType, payload);
}

void ProcessCommands(const string response)
{
   int keyPos = FindKey(response, "commands");
   if(keyPos < 0) return;
   int openPos = StringFind(response, "[", keyPos);
   if(openPos < 0) return;

   int index = openPos + 1;
   int length = StringLen(response);
   while(index < length)
   {
      ushort ch = StringGetCharacter(response, index);
      if(ch == ' ' || ch == '\t' || ch == '\r' || ch == '\n' || ch == ',')
      {
         index++;
         continue;
      }
      if(ch == ']') break;
      if(ch != '{') break;
      string objectJson = SubstrObj(response, index);
      if(StringLen(objectJson) == 0) break;
      ProcessCommandObject(objectJson);
      index += StringLen(objectJson);
   }
}

// ─────────────────────────── Registration / heartbeat ───────────────────────────

void ApplyConfigFromResponse(const string response, const bool force)
{
   int version = (int)ExtractNumber(response, "configVersion", gConfigVersion);
   if(!force && version <= gConfigVersion)
      return;
   string configJson = ExtractObject(response, "runtimeConfig");
   if(StringLen(configJson) == 0)
   {
      // runtimeConfig may be null at version 0.
      gConfigVersion = version;
      return;
   }
   ApplyConfigJson(configJson);
   gConfigVersion = version;
   Print("Runtime configuration applied: version ", gConfigVersion);
}

void ReconcileDesiredState(const string response)
{
   string desired = ExtractString(response, "desiredState");
   if(desired == "RUNNING" || desired == "PAUSED" || desired == "STOPPED")
   {
      gDesiredState = desired;
      if(gState != STATE_CLOSING)
         gState = desired;
   }
}

void Register()
{
   gLastRegisterAttempt = TimeCurrent();
   string response = "";
   int status = 0;
   if(!LocalPost("/v1/ea/register", BotRegisterBody(), response, status))
   {
      gRegistered = false;
      if(status == 409)
         Print("Agent rejected registration: ", response);
      return;
   }
   if(status != 200)
   {
      gRegistered = false;
      Print("Registration failed with HTTP ", status);
      return;
   }

   gRegistered = true;
   Print("Registered with local agent as ", gEaInstanceId);
   ReconcileDesiredState(response);
   ApplyConfigFromResponse(response, true);
   ProcessCommands(response);
}

void Heartbeat()
{
   gLastHeartbeat = TimeCurrent();
   string response = "";
   int status = 0;
   if(!LocalPost("/v1/ea/heartbeat", BotHeartbeatBody(), response, status))
   {
      if(status == 409)
      {
         Print("Agent reports registration required; registering again.");
         gRegistered = false;
      }
      return;
   }
   if(status != 200)
      return;

   ApplyConfigFromResponse(response, false);
   ProcessCommands(response);
}

// ─────────────────────────── Strategy gate ───────────────────────────

// Strategies built on top of this bridge must call this before opening trades.
bool PlatformTradingAllowed()
{
   if(!gRegistered) return false;
   if(gState != STATE_RUNNING) return false;

   MqlDateTime now;
   TimeToStruct(TimeCurrent(), now);
   if(!HourInWindow(now.hour)) return false;

   if(CountBotPositions() >= gMaxOpenPositions) return false;

   double spread = (double)SymbolInfoInteger(gSymbol, SYMBOL_SPREAD);
   if(spread > gMaxSpreadPoints) return false;

   if(gDayStartEquity <= 0.0 || gDayOfYear != now.day_of_year)
   {
      gDayStartEquity = AccountInfoDouble(ACCOUNT_EQUITY);
      gDayOfYear = now.day_of_year;
   }
   if(gDailyLossLimitPercent > 0.0)
   {
      double floorEquity = gDayStartEquity * (1.0 - gDailyLossLimitPercent / 100.0);
      if(AccountInfoDouble(ACCOUNT_EQUITY) <= floorEquity)
         return false;
   }
   return true;
}

// ─────────────────────────── Lifecycle ───────────────────────────

int OnInit()
{
   gSymbol = (StringLen(SymbolOverride) > 0) ? SymbolOverride : _Symbol;
   gMagic = MagicNumber;

   if(StringLen(AgentBaseUrl) == 0 || StringLen(LocalToken) == 0 ||
      StringLen(BotKey) == 0 || StringLen(TerminalKey) == 0)
   {
      Print("Missing required inputs: AgentBaseUrl, LocalToken, BotKey and TerminalKey are mandatory.");
      return INIT_PARAMETERS_INCORRECT;
   }
   if(gMagic <= 0)
   {
      Print("MagicNumber must match the bot magic configured in the web UI.");
      return INIT_PARAMETERS_INCORRECT;
   }
   if(StringLen(EaInstanceSuffix) == 0)
      gEaInstanceId = BotKey + "-default";
   else
      gEaInstanceId = BotKey + "-" + EaInstanceSuffix;

   gTrade.SetExpertMagicNumber(gMagic);
   gTrade.SetDeviationInPoints(30);
   gTrade.SetTypeFillingBySymbol(gSymbol);
   gTrade.SetMarginMode();

   gHistoryFrom = TimeCurrent() - 3600;
   LoadCommandLog();

   if(!TerminalInfoInteger(TERMINAL_TRADE_ALLOWED))
      Print("WARNING: Algo trading is disabled at the terminal level.");
   if(!MQLInfoInteger(MQL_TRADE_ALLOWED))
      Print("WARNING: Algo trading is disabled for this expert.");

   gDayStartEquity = AccountInfoDouble(ACCOUNT_EQUITY);
   MqlDateTime now;
   TimeToStruct(TimeCurrent(), now);
   gDayOfYear = now.day_of_year;

   EventSetTimer(1);
   Print("PlatformBridgeEA started. Bot=", BotKey, " Magic=", gMagic, " Symbol=", gSymbol,
         " Terminal=", TerminalKey);
   Register();
   return INIT_SUCCEEDED;
}

void OnDeinit(const int reason)
{
   EventKillTimer();
   Print("PlatformBridgeEA stopped. Reason=", reason);
}

void OnTimer()
{
   FlushPendingResults();

   if(!gRegistered)
   {
      if(gLastRegisterAttempt == 0 || (TimeCurrent() - gLastRegisterAttempt) >= 5)
         Register();
      return;
   }

   if(gLastHeartbeat == 0 || (TimeCurrent() - gLastHeartbeat) >= HeartbeatSeconds)
      Heartbeat();
}

void OnTick()
{
   // The bridge EA does not implement an entry strategy. Strategy code should
   // call PlatformTradingAllowed() before opening positions.
}
