//+------------------------------------------------------------------+
//|                                                 BotThePincer.mq5 |
//|  Tái hiện cơ chế THE PINCER (Dr. Smart Ai)                       |
//|  - Lưới Stop 2 đầu đối xứng quanh giá neo P0 (20 mức mặc định)   |
//|  - Bước giá động P0 / 3000 (hoặc cố định theo Points)            |
//|  - Chia 3 tầng lot (VD: 6 x 0.01 | 7 x 0.04 | 7 x 0.16)          |
//|  - Trailing ảo từng lệnh + rải lại slot trống khi giá hồi        |
//|  - Basket Trailing Profit đóng toàn bộ chu kỳ & rải lại ngay     |
//+------------------------------------------------------------------+
#property copyright "THE PINCER Recreation"
#property version   "1.00"
#property strict

#include <Trade\Trade.mqh>

#define MAX_PINCER_LEVELS 30

input group "=== Cấu Hình Lưới THE PINCER (2 Đầu Buy/Sell Stop) ==="
input long   InpMagic                 = 990030; // Magic Number
input int    InpLevelsPerSide         = 20;     // Số mức mỗi đầu (1..30)
input bool   InpUseDynamicStep        = true;   // Bước giá động theo giá (P0 / Hệ số chia)
input double InpDynamicStepDiv        = 3000.0; // Hệ số chia bước giá động (mặc định 3000)
input int    InpFixedStepPts          = 123;    // Bước giá cố định (Points, khi tắt động)
input int    InpTier1Count            = 6;      // Số lệnh tầng 1 (gần giá nhất)
input double InpTier1Lot              = 0.01;   // Lot tầng 1
input int    InpTier2Count            = 7;      // Số lệnh tầng 2 (giữa)
input double InpTier2Lot              = 0.04;   // Lot tầng 2
input double InpTier3Lot              = 0.16;   // Lot tầng 3 (các lệnh còn lại)

input group "=== Ladder Trailing SL Sàn (Lệnh Lãi) & Tỉa Lệnh Âm Tầng 2+ ==="
input bool   InpUseBrokerTrailSL      = true;   // Bật Ladder Trailing SL sàn cho lệnh đang lãi
input int    InpTrailActivateLevel    = 5;      // Kích hoạt Trailing SL khi giá đạt mốc lệnh thứ N
input int    InpTrailBehindLevels     = 1;      // Kéo SL về sau giá K - N mức (VD: mốc 5 -> SL mốc 4)
input int    InpTrailMinMovePts       = 5;      // Bước dịch SL tối thiểu (Points)
input double InpOrderFixedTpSteps     = 0.0;    // TP ảo cố định từng lệnh (x Step, 0 = tắt)
input bool   InpUseTierLossCut        = true;   // Bật tỉa riêng lệnh âm tầng 2+ (tầng 1 giữ nguyên)
input double InpTierCutSteps          = 7.8;    // Khoảng cách âm để tỉa lệnh tầng 2+ (x Step)
input double InpTierCutUSD            = 0.0;    // HOẶC: Lỗ tiền ($) để tỉa lệnh tầng 2+, 0 = dùng x Step
input bool   InpCutTier3Too           = true;   // Áp dụng tỉa cả tầng 3
input bool   InpRearmClosedSlots      = true;   // Rải lại lệnh chờ tại slot đã chốt/tỉa khi giá hồi

input group "=== Thoát Toàn Bộ Chu Kỳ (Basket Trailing Profit) ==="
input bool   InpUseBasketTrail        = true;   // Bật Trailing lãi cả chu kỳ (đóng tất cả)
input bool   InpIncludeCycleRealized  = true;   // Tính gộp lãi đã chốt trong chu kỳ + đang nổi
input double InpBasketTrailStartUSD   = 5.0;    // Lãi chu kỳ ($) bắt đầu Trailing tổng
input double InpBasketTrailBackPct    = 20.0;   // Tụt % từ đỉnh lãi chu kỳ để đóng hết
input double InpBasketTrailMinBackUSD = 2.0;    // Tụt tối thiểu ($) để đóng hết
input double InpBasketHardTpUSD       = 0.0;    // TP cứng cả chu kỳ ($, 0 = thả trôi theo trend)
input bool   InpUseT2RetraceExit      = true;   // Cắt xóa vị thế xấu khi chạm tầng 2 (0.04) rồi hồi & quay lại dương
input int    InpT2ExitMinOppCnt       = 1;      // Số lệnh ngược chiều bị kẹt tối thiểu (VD: >= 1 lệnh đối diện)
input double InpT2RetraceSteps        = 2.0;    // Số bước giá hồi ngược tối thiểu sau khi chạm 0.04 để bật chờ cắt
input double InpT2ExitMinProfitUSD    = 0.01;   // Tổng lãi chu kỳ tối thiểu ($) để cắt xóa vị thế xấu
input bool   InpT2HoldOnStrongBreak   = true;   // Nếu giá đi mạnh vượt qua tầng 2 (0.04) -> giữ & trailing có khóa lãi
input double InpT2StrongImpulseSteps  = 3.0;    // Lực đẩy mạnh (x Step trong 2 nến M1) để chuyển sang giữ & trailing
input double InpT2TrailBackPct        = 25.0;   // Tụt % từ đỉnh lãi khi giữ sóng mạnh (sàn bảo vệ >= MinProfitUSD)

input group "=== Quản Lý Rủi Ro & Thời Gian ==="
input bool   InpUseHardStop           = true;   // Bật Hard Stop cắt lỗ chu kỳ theo Equity
input double InpHardStopPct           = 15.0;   // % Equity tối đa được phép mất
input double InpHardStopMoney         = 0.0;    // HOẶC: Số tiền lỗ tối đa ($), 0 = dùng %
input bool   InpStopDayOnHardStop     = false;  // Dừng tới ngày hôm sau khi chạm Hard Stop
input int    InpMaxSpreadPts          = 80;     // Spread tối đa cho phép rải lệnh (Points, 0 = tắt)
input bool   InpUseTimeFilter         = false;  // Bật lọc khung giờ giao dịch
input int    InpStartHour             = 2;      // Giờ bắt đầu (Server time)
input int    InpEndHour               = 21;     // Giờ kết thúc (Server time)
input bool   InpCloseEod              = false;  // Đóng hết lệnh mở cuối ngày
input int    InpEodCloseHour          = 22;     // Giờ đóng cuối ngày (Server time)
input int    InpEodCloseMin           = 45;     // Phút đóng cuối ngày

input group "=== Thực Thi Async (Hủy / Đóng / Dời SL / Rải Lệnh Mượt) ==="
input bool   InpAsyncCloseCancel      = true;   // Async khi hủy lệnh chờ & đóng vị thế (bulk & tỉa lẻ)
input bool   InpAsyncModifySL         = true;   // Async khi dời Ladder Trailing SL hàng loạt
input bool   InpAsyncPlaceOrders      = true;   // Async khi rải lệnh chờ & rải lại slot trống
input int    InpAsyncRetryMs          = 500;    // Timeout dự phòng tối đa (ms) nếu mất gói; lỗi/từ chối retry ngay, 0 = tắt khóa

input group "=== Giao Diện & Thống Kê Tester ==="
input bool   InpShowInfo              = true;   // Hiển thị bảng thông tin trên Chart
input string InpStatsTag              = "";     // Tag thư mục xuất thống kê run.txt / week_XX.txt
input int    InpOptWeek               = 0;      // Tuần test độc lập 2026 (0 = tắt, 1..48)

input group "=== Platform Bridge (quan ly tu web) ==="
input bool   PlatformEnabled   = true;  // Bat bridge ket noi Agent local (tat = chay doc lap nhu ban goc)
input string AgentBaseUrl      = "http://127.0.0.1:47831"; // Agent local URL
input string LocalToken        = ""; // Agent local token (from agent enroll)
input string BotKey            = ""; // Bot key (from web UI)
input string TerminalKey       = ""; // Terminal key (from web UI)
input string EaInstanceSuffix  = "01"; // Instance suffix
input int    HeartbeatSeconds  = 3; // Heartbeat / command poll interval (s)
input bool   DebugLogging      = false; // Verbose logging

CTrade trade;

// ================= Platform Bridge (tich hop tu PlatformBridgeEA.mq5) =================
// Dang ky Agent local, heartbeat, nhan lenh START/PAUSE/STOP/UPDATE_CONFIG/CLOSE_*.
// Logic strategy ben duoi giu nguyen; chi them gate PlatformTradingAllowed() o ProcessEngineBody.
// ─────────────────────────── Runtime state ───────────────────────────
#define STATE_STOPPED "STOPPED"
#define STATE_PAUSED  "PAUSED"
#define STATE_RUNNING "RUNNING"
#define STATE_CLOSING "CLOSING"

string gState = STATE_STOPPED;
string gDesiredState = STATE_STOPPED;
string gTradingMode = "AUTO";
bool   gHalfManualDone = false;
string gSymbol = "";
long   gMagic = 0;
string gEaInstanceId = "";
bool   gRegistered = false;
datetime gLastRegisterAttempt = 0;
datetime gLastHeartbeat = 0;
ulong    gLastCommandPollMs = 0;
datetime gLastResultFlush = 0;
bool     gPlatformEngineKick = false;
// Desired/mode set by a locally executed command whose result the server has
// not confirmed into the DB yet. Server payloads are briefly stale in that
// window; reconciling them must not undo the command the EA just ran (the
// "START applies only after a timeframe switch" bug). Cleared when the server
// catches up, or after the guard window expires.
string   gUnconfirmedDesired = "";
datetime gUnconfirmedDesiredUntil = 0;
string   gUnconfirmedMode = "";
datetime gUnconfirmedModeUntil = 0;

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

CTrade gPlatformTrade;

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

bool LocalPost(const string path, const string body, string &response, int &status,
               const int timeoutMs = 5000)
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
   status = WebRequest("POST", url, headers, timeoutMs, data, result, resultHeaders);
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
       if(magic != gMagic) continue;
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
       if(OrderGetInteger(ORDER_MAGIC) != gMagic) continue;
      string typeName = "UNKNOWN";
      switch((int)type)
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
       if(HistoryDealGetInteger(ticket, DEAL_MAGIC) != gMagic) continue;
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
      CountBotPositions());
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
   // The timer fires every 50ms; retrying instantly would spin on WebRequest
   // when the agent is unreachable and starve the strategy engine.
   if(gLastResultFlush != 0 && (TimeCurrent() - gLastResultFlush) < 1) return;
   gLastResultFlush = TimeCurrent();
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

int CountBotPositionsByProfit(const bool profitable)
{
   int count = 0;
   for(int i = 0; i < PositionsTotal(); i++)
   {
      ulong ticket = PositionGetTicket(i);
      if(ticket == 0) continue;
      if(!PositionSelectByTicket(ticket)) continue;
      if(PositionGetString(POSITION_SYMBOL) != gSymbol) continue;
      if(PositionGetInteger(POSITION_MAGIC) != gMagic) continue;
      double p = PositionGetDouble(POSITION_PROFIT) + PositionGetDouble(POSITION_SWAP);
      if(profitable ? (p > 0.0) : (p < 0.0)) count++;
   }
   return count;
}

// Bulk close exactly like the strategy's own cycle close (CloseAllPositions /
// AsyncPositionClose): fire every close request back-to-back in async mode —
// no waiting for each fill, no per-order Sleep trickle. The server fills them
// together; WaitBotPositionsGone then mops up any remainder the server
// requoted/rejected, until flat or timeout. profitMode: 0 = all positions,
// 1 = profitable only, -1 = losing only. Returns the number of failed sends.
int BulkCloseBotPositions(const int profitMode)
{
   int failures = 0;
   int fired = 0;
   bool useAsync = (InpAsyncCloseCancel && !MQLInfoInteger(MQL_TESTER));
   gPlatformTrade.SetAsyncMode(useAsync);
   for(int i = PositionsTotal() - 1; i >= 0; i--)
   {
      ulong ticket = PositionGetTicket(i);
      if(ticket == 0) continue;
      if(!PositionSelectByTicket(ticket)) continue;
      if(PositionGetString(POSITION_SYMBOL) != gSymbol) continue;
      if(PositionGetInteger(POSITION_MAGIC) != gMagic) continue;
      if(profitMode != 0)
      {
         double p = PositionGetDouble(POSITION_PROFIT) + PositionGetDouble(POSITION_SWAP);
         if(profitMode > 0 ? !(p > 0.0) : !(p < 0.0)) continue;
      }
      if(gPlatformTrade.PositionClose(ticket))
         fired++;
      else
      {
         failures++;
         Print("Bulk position close send failed for #", ticket, ": ", gPlatformTrade.ResultRetcodeDescription());
      }
   }
   gPlatformTrade.SetAsyncMode(false);
   if(fired > 0)
      Print("Bulk close fired for ", fired, " position(s) (async=", useAsync, ")");
   return failures;
}

int BulkDeleteBotOrders()
{
   int failures = 0;
   int fired = 0;
   bool useAsync = (InpAsyncCloseCancel && !MQLInfoInteger(MQL_TESTER));
   gPlatformTrade.SetAsyncMode(useAsync);
   for(int i = OrdersTotal() - 1; i >= 0; i--)
   {
      ulong ticket = OrderGetTicket(i);
      if(ticket == 0) continue;
      if(!OrderSelect(ticket)) continue;
      if(OrderGetString(ORDER_SYMBOL) != gSymbol) continue;
      if(OrderGetInteger(ORDER_MAGIC) != gMagic) continue;
      if(gPlatformTrade.OrderDelete(ticket))
         fired++;
      else
      {
         failures++;
         Print("Bulk pending delete send failed for #", ticket, ": ", gPlatformTrade.ResultRetcodeDescription());
      }
   }
   gPlatformTrade.SetAsyncMode(false);
   if(fired > 0)
      Print("Bulk delete fired for ", fired, " pending order(s) (async=", useAsync, ")");
   return failures;
}

// After a bulk fire: give the server a beat to fill, then re-fire at whatever
// remains, until flat or the deadline. Only then may the command report
// COMPLETED (send alone is never success).
bool WaitBotPositionsGone(const int profitMode, const int timeoutMs)
{
   ulong deadline = GetTickCount64() + (ulong)timeoutMs;
   while(true)
   {
      int rem = (profitMode == 0) ? CountBotPositions() : CountBotPositionsByProfit(profitMode > 0);
      if(rem == 0) return true;
      if(GetTickCount64() >= deadline) return false;
      Sleep(120);
      rem = (profitMode == 0) ? CountBotPositions() : CountBotPositionsByProfit(profitMode > 0);
      if(rem == 0) return true;
      if(GetTickCount64() >= deadline) return false;
      BulkCloseBotPositions(profitMode);
   }
}

bool WaitBotOrdersGone(const int timeoutMs)
{
   ulong deadline = GetTickCount64() + (ulong)timeoutMs;
   while(true)
   {
      if(CountBotOrders() == 0) return true;
      if(GetTickCount64() >= deadline) return false;
      Sleep(120);
      if(CountBotOrders() == 0) return true;
      if(GetTickCount64() >= deadline) return false;
      BulkDeleteBotOrders();
   }
}

// Half-manual "cycle already done" flag survives an EA restart via a terminal
// global variable, so a restart cannot silently run an extra cycle.
string HalfManualMarkerName()
{
   string name = "PBR_HM_" + IntegerToString(gMagic) + "_" + gSymbol;
   if(StringLen(name) > 63) name = StringSubstr(name, 0, 63);
   return name;
}

bool HalfManualDoneStored()
{
   string name = HalfManualMarkerName();
   return (GlobalVariableCheck(name) && GlobalVariableGet(name) > 0.5);
}

void SetHalfManualDone(const bool done)
{
   gHalfManualDone = done;
   string name = HalfManualMarkerName();
   if(done) GlobalVariableSet(name, 1.0);
   else     GlobalVariableDel(name);
   GlobalVariablesFlush();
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
      SetHalfManualDone(false);
      // Keep desired in sync: ProcessEngineBody flips a flat bot to STOPPED
      // whenever desired is STOPPED, which would undo START before the first
      // cycle is ever deployed.
      gDesiredState = STATE_RUNNING;
      gState = STATE_RUNNING;
      gUnconfirmedDesired = STATE_RUNNING;
      gUnconfirmedDesiredUntil = TimeCurrent() + 60;
      // Run the engine NOW (timer path), don't wait for the next chart tick:
      // START must apply on any timeframe and even with no ticks at all.
      gPlatformEngineKick = true;
   }
   else if(commandType == "PAUSE")
   {
      gDesiredState = STATE_PAUSED;
      gState = STATE_PAUSED;
      gUnconfirmedDesired = STATE_PAUSED;
      gUnconfirmedDesiredUntil = TimeCurrent() + 60;
   }
   else if(commandType == "STOP")
   {
      // Graceful: block new cycles, let the running cycle finish on its own.
      gDesiredState = STATE_STOPPED;
      gUnconfirmedDesired = STATE_STOPPED;
      gUnconfirmedDesiredUntil = TimeCurrent() + 60;
      if(gTradingMode == "HALF_MANUAL") SetHalfManualDone(true);
      if(CountBotPositions() == 0 && CountBotOrders() == 0)
         gState = STATE_STOPPED;
   }
   else if(commandType == "FORCE_STOP")
   {
      gDesiredState = STATE_STOPPED;
      gUnconfirmedDesired = STATE_STOPPED;
      gUnconfirmedDesiredUntil = TimeCurrent() + 120;
      SetHalfManualDone(true);
      gState = STATE_CLOSING;
      // Cut everything at once like the strategy's own cycle close: async
      // bulk fire, then mop up remainders until flat (bounded).
      BulkCloseBotPositions(0);
      BulkDeleteBotOrders();
      WaitBotPositionsGone(0, 6000);
      WaitBotOrdersGone(3000);
      remainingPositions = CountBotPositions();
      remainingPendingOrders = CountBotOrders();
      if(remainingPositions > 0)
      {
         status = "FAILED";
         errorCode = "POSITIONS_REMAIN";
         errorMessage = IntegerToString(remainingPositions) + " position(s) still open.";
      }
      else if(remainingPendingOrders > 0)
      {
         status = "FAILED";
         errorCode = "PENDING_ORDERS_REMAIN";
         errorMessage = IntegerToString(remainingPendingOrders) + " pending order(s) still open.";
      }
      gState = STATE_STOPPED;
   }
   else if(commandType == "CLOSE_PROFITABLE" || commandType == "CLOSE_LOSING")
   {
      bool profitable = (commandType == "CLOSE_PROFITABLE");
      gState = STATE_CLOSING;
      int profitMode = profitable ? 1 : -1;
      BulkCloseBotPositions(profitMode);
      WaitBotPositionsGone(profitMode, 6000);
      remainingPositions = CountBotPositionsByProfit(profitable);
      if(remainingPositions > 0)
      {
         status = "FAILED";
         errorCode = profitable ? "PROFITABLE_POSITIONS_REMAIN" : "LOSING_POSITIONS_REMAIN";
         errorMessage = IntegerToString(remainingPositions) + " scoped position(s) still open.";
      }
      gState = gDesiredState;
   }
   else if(commandType == "SET_MODE")
   {
      string mode = ExtractString(payload, "mode");
      if(mode == "AUTO" || mode == "HALF_MANUAL")
      {
         gTradingMode = mode;
         gUnconfirmedMode = mode;
         gUnconfirmedModeUntil = TimeCurrent() + 60;
         if(mode == "AUTO") SetHalfManualDone(false);
         else if(HalfManualDoneStored()) gHalfManualDone = true;
         Print("Trading mode set to ", mode);
      }
      else
      {
         status = "FAILED";
         errorCode = "INVALID_MODE";
         errorMessage = "mode must be AUTO or HALF_MANUAL.";
      }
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
         gPlatformEngineKick = true;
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
         failedCloses += BulkCloseBotPositions(0);
      if(scope == "PENDING" || scope == "BOTH")
         failedCloses += BulkDeleteBotOrders();
      if(scope == "POSITIONS" || scope == "BOTH")
         WaitBotPositionsGone(0, 6000);
      if(scope == "PENDING" || scope == "BOTH")
         WaitBotOrdersGone(3000);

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
      // A just-executed command (e.g. START) is not in the DB yet, so this
      // payload can carry the pre-command value. Never let it undo the
      // command: keep the locally confirmed intent until the server catches
      // up or the guard window expires.
      if(StringLen(gUnconfirmedDesired) > 0)
      {
         if(desired == gUnconfirmedDesired)
         {
            gUnconfirmedDesired = "";
            gUnconfirmedDesiredUntil = 0;
         }
         else if(TimeCurrent() <= gUnconfirmedDesiredUntil)
         {
            if(DebugLogging)
               Print("Ignoring stale desiredState ", desired, "; local command intent is ", gUnconfirmedDesired);
            return;
         }
         else
         {
            gUnconfirmedDesired = "";
            gUnconfirmedDesiredUntil = 0;
         }
      }
      gDesiredState = desired;
      if(gState == STATE_CLOSING) return;

      if(desired == STATE_STOPPED)
      {
         // Graceful stop: keep managing the current cycle; the engine flips to
         // STOPPED once the bot is flat (see ProcessEngineBody).
         if(CountBotPositions() == 0 && CountBotOrders() == 0)
            gState = STATE_STOPPED;
         return;
      }
      // Half-manual finished its one cycle; ignore the RUNNING intent until START.
      if(desired == STATE_RUNNING && gHalfManualDone)
         return;
      gState = desired;
   }
}

void ReconcileTradingMode(const string response)
{
   string mode = ExtractString(response, "tradingMode");
   if(mode != "AUTO" && mode != "HALF_MANUAL") return;
   if(StringLen(gUnconfirmedMode) > 0)
   {
      if(mode == gUnconfirmedMode)
      {
         gUnconfirmedMode = "";
         gUnconfirmedModeUntil = 0;
      }
      else if(TimeCurrent() <= gUnconfirmedModeUntil)
         return; // stale payload; the SET_MODE just executed wins for now
      else
      {
         gUnconfirmedMode = "";
         gUnconfirmedModeUntil = 0;
      }
   }
   if(mode != gTradingMode)
      Print("Trading mode: ", mode);
   gTradingMode = mode;
   if(mode == "AUTO")
      SetHalfManualDone(false);
   else if(HalfManualDoneStored())
      gHalfManualDone = true; // survive an EA restart after the one cycle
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
   // Mode first: a half-manual bot that already finished its cycle must not
   // re-arm just because the stored desired state is still RUNNING.
   ReconcileTradingMode(response);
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
   ReconcileTradingMode(response);
   // DB desired only advances after a COMPLETED command, so reconciling it
   // every heartbeat is self-healing (restart, missed ack) and keeps the
   // flat-stop check in ProcessEngineBody from undoing a confirmed START.
   ReconcileDesiredState(response);
   ProcessCommands(response);
}

// Fast command poll: independent of the heavy heartbeat snapshot and of the
// chart timeframe/ticks. Click on web = sent; sent = executed here in the
// same response cycle. Millisecond throttle (GetTickCount64) because
// TimeCurrent() only has 1s resolution. 500ms cadence keeps worst-case pickup
// latency at ~0.5s while a localhost poll costs only a few ms.
void PollCommands()
{
   if(!PlatformEnabled || MQLInfoInteger(MQL_TESTER) || !gRegistered) return;
   ulong nowMs = GetTickCount64();
   if(gLastCommandPollMs != 0 && (nowMs - gLastCommandPollMs) < 500) return;
   gLastCommandPollMs = nowMs;
   string response = "";
   int status = 0;
   // POST (same proven transport as heartbeat/result) with a tiny body.
   string body = StringFormat("{\"eaInstanceId\":\"%s\"}", JsonEscape(gEaInstanceId));
   if(!LocalPost("/v1/ea/poll", body, response, status, 1000))
   {
      if(status == 409)
      {
         Print("Agent reports registration required; registering again.");
         gRegistered = false;
      }
      return;
   }
   if(status != 200) return;
   ApplyConfigFromResponse(response, false);
   ReconcileTradingMode(response);
   ReconcileDesiredState(response);
   ProcessCommands(response);
}

// ─────────────────────────── Strategy gate ───────────────────────────

// Strategies built on top of this bridge must call this before opening trades.
bool PlatformTradingAllowed()
{
   if(MQLInfoInteger(MQL_TESTER)) return true;
   if(!PlatformEnabled) return true;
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

bool PlatformBridgeInit()
{
   gSymbol = _Symbol;
   gMagic = InpMagic;
   if(!PlatformEnabled || MQLInfoInteger(MQL_TESTER)) return true;
   if(StringLen(AgentBaseUrl) == 0 || StringLen(LocalToken) == 0 ||
      StringLen(BotKey) == 0 || StringLen(TerminalKey) == 0)
   {
      Print("Platform bridge: missing required inputs AgentBaseUrl/LocalToken/BotKey/TerminalKey.");
      return false;
   }
   if(gMagic <= 0)
   {
      Print("Platform bridge: InpMagic must match the bot magic configured in the web UI.");
      return false;
   }
   if(StringLen(EaInstanceSuffix) == 0)
      gEaInstanceId = BotKey + "-default";
   else
      gEaInstanceId = BotKey + "-" + EaInstanceSuffix;
   gPlatformTrade.SetExpertMagicNumber(gMagic);
   gPlatformTrade.SetDeviationInPoints(30);
   gPlatformTrade.SetTypeFillingBySymbol(gSymbol);
   gPlatformTrade.SetMarginMode();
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
   Print("BotThePincer platform bridge started. Bot=", BotKey, " Magic=", gMagic, " Symbol=", gSymbol, " Terminal=", TerminalKey);
   Register();
   return true;
}

void PlatformTimerTick()
{
   if(!PlatformEnabled || MQLInfoInteger(MQL_TESTER)) return;
   FlushPendingResults();
   if(!gRegistered)
   {
      if(gLastRegisterAttempt == 0 || (TimeCurrent() - gLastRegisterAttempt) >= 5)
         Register();
      return;
   }
   // Commands first (500ms cadence): a FORCE_STOP must not wait for the full
   // heartbeat snapshot, and a START must execute before the next heartbeat
   // snapshot is taken. The timer is timeframe-independent by construction.
   PollCommands();
   if(!gRegistered) return;
   if(gLastHeartbeat == 0 || (TimeCurrent() - gLastHeartbeat) >= HeartbeatSeconds)
      Heartbeat();
}

double   g_point    = 0.01;
int      g_digits   = 2;
double   g_stops    = 0.0;
double   g_volMin   = 0.01;
double   g_volMax   = 100.0;
double   g_volStep  = 0.01;
int      g_volDigits= 2;

//--- cycle state
bool     g_cycleActive    = false;
bool     g_cycleDeployed  = false;
bool     g_closingCycle   = false;
bool     g_hadOpenInCycle = false;
bool     g_dayStopped     = false;
int      g_curSessionDay  = -1;
int      g_cycleId        = 0;
datetime g_cycleStartAt   = 0;
ulong    g_cycleStartDealTicket = 0;
double   g_cycleStartEq   = 0.0;
double   g_cycleRealized  = 0.0;
double   g_cyclePeakPnl   = 0.0;
double   g_anchorPrice    = 0.0;
double   g_stepPrice      = 0.0;
int      g_levels         = 20;
int      g_buyMaxLvl      = 0;
int      g_sellMaxLvl     = 0;
int      g_buyT2State     = 0;   // 0=idle, 1=touched T2, 2=retraced armed, 3=strong break hold+trail
int      g_sellT2State    = 0;
double   g_buyT2PeakPx    = 0.0;
double   g_sellT2DeepestPx= 0.0;
double   g_t2HoldPeakPnl  = 0.0;
double   g_buyPrices[MAX_PINCER_LEVELS];
double   g_sellPrices[MAX_PINCER_LEVELS];
double   g_buyLots[MAX_PINCER_LEVELS];
double   g_sellLots[MAX_PINCER_LEVELS];
datetime g_buyLockAt[MAX_PINCER_LEVELS];
datetime g_sellLockAt[MAX_PINCER_LEVELS];
ulong    g_buyLockMs[MAX_PINCER_LEVELS];
ulong    g_sellLockMs[MAX_PINCER_LEVELS];

//--- async in-flight trackers (live/demo only; disabled in Strategy Tester)
#define ASYNC_TK_MAX  256
#define ASYNC_REQ_MAX 128
enum ENUM_TK_KIND { TK_CLOSE = 1, TK_CANCEL = 2, TK_SLTP = 3 };

ulong    g_tkId[ASYNC_TK_MAX];
int      g_tkKind[ASYNC_TK_MAX];
ulong    g_tkMs[ASYNC_TK_MAX];
double   g_tkSl[ASYNC_TK_MAX];
int      g_tkCount = 0;

uint     g_reqId[ASYNC_REQ_MAX];
ulong    g_reqMs[ASYNC_REQ_MAX];
bool     g_reqIsBuy[ASYNC_REQ_MAX];
int      g_reqSlot[ASYNC_REQ_MAX];
int      g_reqCount = 0;

bool     g_needImmediateRun = false;
bool     g_inProcess        = false;

//--- weekly tester window
datetime g_wkStart        = 0;
datetime g_wkCloseAt      = 0;
bool     g_wkDone         = false;

//--- stats
int      g_cyclesCompleted  = 0;
int      g_trailSlMoves     = 0;
int      g_tierLossCuts     = 0;
int      g_slotRearms       = 0;
int      g_hardStopHits     = 0;
int      g_dupEvents        = 0;
int      g_t2RetraceExits   = 0;

void ResetT2ExitState()
  {
   g_buyT2State      = 0;
   g_sellT2State     = 0;
   g_buyT2PeakPx     = 0.0;
   g_sellT2DeepestPx = 0.0;
   g_t2HoldPeakPnl   = 0.0;
  }

bool IsAsyncActive(const bool flag)
  {
   return (flag && !MQLInfoInteger(MQL_TESTER));
  }

void ResetAsyncTrackers()
  {
   g_tkCount          = 0;
   g_reqCount         = 0;
   g_needImmediateRun = false;
   ArrayInitialize(g_buyLockMs, 0);
   ArrayInitialize(g_sellLockMs, 0);
  }

void UnlockSlotByComment(const string cmt)
  {
   bool isBuy = false; int slot = -1;
   if(!ParseSlotComment(cmt, isBuy, slot) || slot < 0 || slot >= MAX_PINCER_LEVELS) return;
   if(isBuy) g_buyLockMs[slot]  = 0;
   else      g_sellLockMs[slot] = 0;
  }

void TkDrop(const int idx)
  {
   if(idx < 0 || idx >= g_tkCount) return;
   for(int k = idx; k < g_tkCount - 1; k++)
     {
      g_tkId[k]   = g_tkId[k + 1];
      g_tkKind[k] = g_tkKind[k + 1];
      g_tkMs[k]   = g_tkMs[k + 1];
      g_tkSl[k]   = g_tkSl[k + 1];
     }
   g_tkCount--;
  }

void TkPurge()
  {
   if(InpAsyncRetryMs <= 0) { g_tkCount = 0; return; }
   ulong now = GetTickCount64();
   ulong ttl = (ulong)InpAsyncRetryMs;
   for(int i = g_tkCount - 1; i >= 0; i--)
      if(now - g_tkMs[i] > ttl) TkDrop(i);
  }

bool TkIsBusy(const ulong ticket, const int kind, const double newSl = 0.0, const bool isBuy = true, const double minMove = 0.0)
  {
   if(MQLInfoInteger(MQL_TESTER) || ticket == 0 || InpAsyncRetryMs <= 0) return false;
   ulong now = GetTickCount64();
   ulong ttl = (ulong)InpAsyncRetryMs;
   for(int i = g_tkCount - 1; i >= 0; i--)
     {
      if(g_tkId[i] != ticket) continue;
      if(now - g_tkMs[i] > ttl) { TkDrop(i); continue; }
      if(kind == TK_SLTP)
        {
         if(g_tkKind[i] == TK_CLOSE) return true;
         if(g_tkKind[i] == TK_SLTP)
           {
            if(newSl > 0.0 && g_tkSl[i] > 0.0 &&
               (isBuy ? (newSl >= g_tkSl[i] + minMove) : (newSl <= g_tkSl[i] - minMove)))
               return false;
            return true;
           }
        }
      else if(g_tkKind[i] == kind)
        {
         return true;
        }
     }
   return false;
  }

void TkMark(const ulong ticket, const int kind, const double slPx = 0.0)
  {
   if(ticket == 0 || InpAsyncRetryMs <= 0) return;
   ulong now = GetTickCount64();
   for(int i = 0; i < g_tkCount; i++)
     {
      if(g_tkId[i] == ticket && g_tkKind[i] == kind)
        {
         g_tkMs[i] = now;
         g_tkSl[i] = slPx;
         return;
        }
     }
   if(g_tkCount >= ASYNC_TK_MAX) TkDrop(0);
   g_tkId[g_tkCount]   = ticket;
   g_tkKind[g_tkCount] = kind;
   g_tkMs[g_tkCount]   = now;
   g_tkSl[g_tkCount]   = slPx;
   g_tkCount++;
  }

void TkClear(const ulong ticket, const int kind = 0)
  {
   if(ticket == 0) return;
   for(int i = g_tkCount - 1; i >= 0; i--)
     {
      if(g_tkId[i] == ticket && (kind == 0 || g_tkKind[i] == kind))
         TkDrop(i);
     }
  }

void ReqDrop(const int idx)
  {
   if(idx < 0 || idx >= g_reqCount) return;
   for(int k = idx; k < g_reqCount - 1; k++)
     {
      g_reqId[k]    = g_reqId[k + 1];
      g_reqMs[k]    = g_reqMs[k + 1];
      g_reqIsBuy[k] = g_reqIsBuy[k + 1];
      g_reqSlot[k]  = g_reqSlot[k + 1];
     }
   g_reqCount--;
  }

void ReqPurge()
  {
   ulong now = GetTickCount64();
   ulong ttl = (InpAsyncRetryMs > 0) ? (ulong)InpAsyncRetryMs : 250;
   for(int i = g_reqCount - 1; i >= 0; i--)
      if(now - g_reqMs[i] > ttl) ReqDrop(i);
  }

void ReqMarkPlace(const uint reqId, const bool isBuy, const int slot)
  {
   if(reqId == 0) return;
   ulong now = GetTickCount64();
   for(int i = 0; i < g_reqCount; i++)
     {
      if(g_reqId[i] == reqId)
        {
         g_reqMs[i]    = now;
         g_reqIsBuy[i] = isBuy;
         g_reqSlot[i]  = slot;
         return;
        }
     }
   if(g_reqCount >= ASYNC_REQ_MAX) ReqDrop(0);
   g_reqId[g_reqCount]    = reqId;
   g_reqMs[g_reqCount]    = now;
   g_reqIsBuy[g_reqCount] = isBuy;
   g_reqSlot[g_reqCount]  = slot;
   g_reqCount++;
  }

void ReqComplete(const uint reqId, const bool ok)
  {
   if(reqId == 0) return;
   for(int i = g_reqCount - 1; i >= 0; i--)
     {
      if(g_reqId[i] != reqId) continue;
      if(!ok)
        {
         int s = g_reqSlot[i];
         if(s >= 0 && s < MAX_PINCER_LEVELS)
           {
            if(g_reqIsBuy[i]) g_buyLockMs[s]  = 0;
            else              g_sellLockMs[s] = 0;
           }
        }
      ReqDrop(i);
      return;
     }
  }

bool HasInFlightPlace()
  {
   if(MQLInfoInteger(MQL_TESTER)) return false;
   ReqPurge();
   return (g_reqCount > 0);
  }

bool IsSlotLocked(const bool isBuy, const int slot, const datetime tc)
  {
   if(MQLInfoInteger(MQL_TESTER))
      return ((tc - (isBuy ? g_buyLockAt[slot] : g_sellLockAt[slot])) < 2);
   if(InpAsyncRetryMs <= 0) return false;
   ulong ms = isBuy ? g_buyLockMs[slot] : g_sellLockMs[slot];
   if(ms == 0) return false;
   return ((GetTickCount64() - ms) < (ulong)InpAsyncRetryMs);
  }

bool AsyncOrderDelete(const ulong tk)
  {
   if(TkIsBusy(tk, TK_CANCEL)) return false;
   bool useAsync = IsAsyncActive(InpAsyncCloseCancel);
   trade.SetAsyncMode(useAsync);
   bool ok = trade.OrderDelete(tk);
   trade.SetAsyncMode(false);
   if(ok && useAsync) TkMark(tk, TK_CANCEL);
   else if(!ok && useAsync) g_needImmediateRun = true;
   return ok;
  }

bool AsyncPositionClose(const ulong tk)
  {
   if(TkIsBusy(tk, TK_CLOSE)) return false;
   bool useAsync = IsAsyncActive(InpAsyncCloseCancel);
   trade.SetAsyncMode(useAsync);
   bool ok = trade.PositionClose(tk, 30);
   trade.SetAsyncMode(false);
   if(ok && useAsync) TkMark(tk, TK_CLOSE);
   else if(!ok && useAsync) g_needImmediateRun = true;
   return ok;
  }

bool AsyncPositionModify(const ulong tk, const double sl, const double tp, const bool isBuy, const double minMove)
  {
   if(TkIsBusy(tk, TK_SLTP, sl, isBuy, minMove)) return false;
   bool useAsync = IsAsyncActive(InpAsyncModifySL);
   trade.SetAsyncMode(useAsync);
   bool ok = trade.PositionModify(tk, sl, tp);
   trade.SetAsyncMode(false);
   if(ok && useAsync) TkMark(tk, TK_SLTP, sl);
   else if(!ok && useAsync) g_needImmediateRun = true;
   return ok;
  }

bool AsyncPlaceStop(const bool isBuy, const int slot, const double lot, const double px, const datetime tc)
  {
   bool useAsync = IsAsyncActive(InpAsyncPlaceOrders);
   trade.SetAsyncMode(useAsync);
   string cmt = MakeSlotComment(isBuy, slot);
   bool ok = isBuy ? trade.BuyStop(lot, px, _Symbol, 0.0, 0.0, ORDER_TIME_GTC, 0, cmt)
                   : trade.SellStop(lot, px, _Symbol, 0.0, 0.0, ORDER_TIME_GTC, 0, cmt);
   trade.SetAsyncMode(false);
   if(!ok)
     {
      if(useAsync) g_needImmediateRun = true;
      return false;
     }
   if(isBuy)
     {
      g_buyLockAt[slot] = tc;
      g_buyLockMs[slot] = GetTickCount64();
     }
   else
     {
      g_sellLockAt[slot] = tc;
      g_sellLockMs[slot] = GetTickCount64();
     }
   if(useAsync)
     {
      MqlTradeResult res;
      ZeroMemory(res);
      trade.Result(res);
      ReqMarkPlace(res.request_id, isBuy, slot);
     }
   return true;
  }

double NormalizePrice(const double p) { return NormalizeDouble(p, g_digits); }

double NormalizeVolume(double v)
  {
   v = MathMax(g_volMin, MathMin(g_volMax, v));
   v = MathRound(v / g_volStep) * g_volStep;
   return NormalizeDouble(v, g_volDigits);
  }

void RefreshSymbolInfo()
  {
   g_point   = SymbolInfoDouble(_Symbol, SYMBOL_POINT);
   g_digits  = (int)SymbolInfoInteger(_Symbol, SYMBOL_DIGITS);
   g_stops   = (double)SymbolInfoInteger(_Symbol, SYMBOL_TRADE_STOPS_LEVEL);
   g_volMin  = SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_MIN);
   g_volMax  = SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_MAX);
   g_volStep = SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_STEP);
   if(g_volStep <= 0.0) g_volStep = 0.01;
   g_volDigits = (int)MathMax(0.0, MathRound(-MathLog10(g_volStep)));
  }

double TierLotForIndex(const int idx)
  {
   if(idx < InpTier1Count) return NormalizeVolume(InpTier1Lot);
   if(idx < InpTier1Count + InpTier2Count) return NormalizeVolume(InpTier2Lot);
   return NormalizeVolume(InpTier3Lot);
  }

string MakeSlotComment(const bool isBuy, const int idx)
  {
   return StringFormat("PINCER_%s_%02d", (isBuy ? "B" : "S"), idx + 1);
  }

bool ParseSlotComment(const string cmt, bool &isBuy, int &idx)
  {
   if(StringFind(cmt, "PINCER_B_") == 0)
     {
      isBuy = true;
      idx = (int)StringToInteger(StringSubstr(cmt, 9)) - 1;
      return (idx >= 0 && idx < MAX_PINCER_LEVELS);
     }
   if(StringFind(cmt, "PINCER_S_") == 0)
     {
      isBuy = false;
      idx = (int)StringToInteger(StringSubstr(cmt, 9)) - 1;
      return (idx >= 0 && idx < MAX_PINCER_LEVELS);
     }
   return false;
  }

double CalcStepPrice(const double refPrice)
  {
   double step = 0.0;
   if(InpUseDynamicStep && InpDynamicStepDiv > 0.0)
      step = NormalizePrice(refPrice / InpDynamicStepDiv);
   else
      step = NormalizePrice((double)MathMax(1, InpFixedStepPts) * g_point);
   double minAllowed = MathMax(g_point, (g_stops + 2.0) * g_point);
   if(step < minAllowed) step = NormalizePrice(minAllowed);
   return step;
  }

bool IsTimeAllowed()
  {
   if(!InpUseTimeFilter) return true;
   MqlDateTime dt;
   TimeToStruct(TimeCurrent(), dt);
   if(InpStartHour <= InpEndHour)
      return (dt.hour >= InpStartHour && dt.hour <= InpEndHour);
   return (dt.hour >= InpStartHour || dt.hour <= InpEndHour);
  }

void CancelAllPendings()
  {
   for(int i = OrdersTotal() - 1; i >= 0; i--)
     {
      ulong tk = OrderGetTicket(i);
      if(tk == 0) continue;
      if(OrderGetString(ORDER_SYMBOL) != _Symbol) continue;
      if(OrderGetInteger(ORDER_MAGIC) != InpMagic) continue;
      AsyncOrderDelete(tk);
     }
  }

void CloseAllPositions()
  {
   for(int i = PositionsTotal() - 1; i >= 0; i--)
     {
      ulong tk = PositionGetTicket(i);
      if(tk == 0) continue;
      if(PositionGetString(POSITION_SYMBOL) != _Symbol) continue;
      if(PositionGetInteger(POSITION_MAGIC) != InpMagic) continue;
      AsyncPositionClose(tk);
     }
  }

void CollectState(int &posTotal, int &pendTotal, int &bCnt, int &sCnt, double &bVol, double &sVol,
                  double &totalFlt, bool &hasBuyPos[], bool &hasSellPos[], bool &hasBuyPend[], bool &hasSellPend[])
  {
   posTotal = 0; pendTotal = 0;
   bCnt = 0; sCnt = 0; bVol = 0.0; sVol = 0.0; totalFlt = 0.0;
   ArrayInitialize(hasBuyPos, false);
   ArrayInitialize(hasSellPos, false);
   ArrayInitialize(hasBuyPend, false);
   ArrayInitialize(hasSellPend, false);

   double tol = (g_stepPrice > 0.0) ? (0.45 * g_stepPrice) : (10.0 * g_point);

   for(int i = PositionsTotal() - 1; i >= 0; i--)
     {
      ulong tk = PositionGetTicket(i);
      if(tk == 0) continue;
      if(PositionGetString(POSITION_SYMBOL) != _Symbol) continue;
      if(PositionGetInteger(POSITION_MAGIC) != InpMagic) continue;
      posTotal++;
      ENUM_POSITION_TYPE pt = (ENUM_POSITION_TYPE)PositionGetInteger(POSITION_TYPE);
      double vol = PositionGetDouble(POSITION_VOLUME);
      double openPx = PositionGetDouble(POSITION_PRICE_OPEN);
      totalFlt += PositionGetDouble(POSITION_PROFIT) + PositionGetDouble(POSITION_SWAP);
      if(pt == POSITION_TYPE_BUY) { bCnt++; bVol += vol; }
      else                        { sCnt++; sVol += vol; }

      bool matched = false;
      bool cBuy = false; int slot = -1;
      if(ParseSlotComment(PositionGetString(POSITION_COMMENT), cBuy, slot) && slot >= 0 && slot < g_levels)
        {
         if(pt == POSITION_TYPE_BUY)
           {
            if(hasBuyPos[slot]) g_dupEvents++;
            hasBuyPos[slot] = true;
           }
         else
           {
            if(hasSellPos[slot]) g_dupEvents++;
            hasSellPos[slot] = true;
           }
         matched = true;
        }
      if(!matched && g_cycleActive)
        {
         for(int k = 0; k < g_levels; k++)
           {
            if(pt == POSITION_TYPE_BUY && MathAbs(openPx - g_buyPrices[k]) <= tol)
              {
               if(hasBuyPos[k]) g_dupEvents++;
               hasBuyPos[k] = true;
               break;
              }
            if(pt == POSITION_TYPE_SELL && MathAbs(openPx - g_sellPrices[k]) <= tol)
              {
               if(hasSellPos[k]) g_dupEvents++;
               hasSellPos[k] = true;
               break;
              }
           }
        }
     }

   for(int i = OrdersTotal() - 1; i >= 0; i--)
     {
      ulong tk = OrderGetTicket(i);
      if(tk == 0) continue;
      if(OrderGetString(ORDER_SYMBOL) != _Symbol) continue;
      if(OrderGetInteger(ORDER_MAGIC) != InpMagic) continue;
      pendTotal++;
      ENUM_ORDER_TYPE ot = (ENUM_ORDER_TYPE)OrderGetInteger(ORDER_TYPE);
      bool isBuyOrd = (ot == ORDER_TYPE_BUY_STOP || ot == ORDER_TYPE_BUY_LIMIT);
      double ordPx = OrderGetDouble(ORDER_PRICE_OPEN);

      bool matched = false;
      bool cBuy = false; int slot = -1;
      if(ParseSlotComment(OrderGetString(ORDER_COMMENT), cBuy, slot) && slot >= 0 && slot < g_levels)
        {
         if(cBuy) { if(hasBuyPend[slot]) g_dupEvents++; hasBuyPend[slot] = true; }
         else     { if(hasSellPend[slot]) g_dupEvents++; hasSellPend[slot] = true; }
         matched = true;
        }
      if(!matched && g_cycleActive)
        {
         for(int k = 0; k < g_levels; k++)
           {
            if(isBuyOrd && MathAbs(ordPx - g_buyPrices[k]) <= tol)
              {
               if(hasBuyPend[k]) g_dupEvents++;
               hasBuyPend[k] = true;
               break;
              }
            if(!isBuyOrd && MathAbs(ordPx - g_sellPrices[k]) <= tol)
              {
               if(hasSellPend[k]) g_dupEvents++;
               hasSellPend[k] = true;
               break;
              }
           }
        }
     }
  }

bool HasAnyAtLevel(const bool isBuy, const int slot)
  {
   double targetPx = isBuy ? g_buyPrices[slot] : g_sellPrices[slot];
   double tol = (g_stepPrice > 0.0) ? (0.45 * g_stepPrice) : (10.0 * g_point);
   ENUM_POSITION_TYPE wantPt = isBuy ? POSITION_TYPE_BUY : POSITION_TYPE_SELL;

   for(int i = PositionsTotal() - 1; i >= 0; i--)
     {
      ulong tk = PositionGetTicket(i);
      if(tk == 0) continue;
      if(PositionGetString(POSITION_SYMBOL) != _Symbol || PositionGetInteger(POSITION_MAGIC) != InpMagic) continue;
      if((ENUM_POSITION_TYPE)PositionGetInteger(POSITION_TYPE) != wantPt) continue;
      bool cBuy = false; int s = -1;
      if(ParseSlotComment(PositionGetString(POSITION_COMMENT), cBuy, s) && s == slot) return true;
      if(MathAbs(PositionGetDouble(POSITION_PRICE_OPEN) - targetPx) <= tol) return true;
     }

   for(int i = OrdersTotal() - 1; i >= 0; i--)
     {
      ulong tk = OrderGetTicket(i);
      if(tk == 0) continue;
      if(OrderGetString(ORDER_SYMBOL) != _Symbol || OrderGetInteger(ORDER_MAGIC) != InpMagic) continue;
      ENUM_ORDER_TYPE ot = (ENUM_ORDER_TYPE)OrderGetInteger(ORDER_TYPE);
      bool ordBuy = (ot == ORDER_TYPE_BUY_STOP || ot == ORDER_TYPE_BUY_LIMIT);
      if(ordBuy != isBuy) continue;
      bool cBuy = false; int s = -1;
      if(ParseSlotComment(OrderGetString(ORDER_COMMENT), cBuy, s) && s == slot) return true;
      if(MathAbs(OrderGetDouble(ORDER_PRICE_OPEN) - targetPx) <= tol) return true;
     }
   return false;
  }

void ManageLadderTrailingSL()
  {
   if(!InpUseBrokerTrailSL && InpOrderFixedTpSteps <= 0.0) return;
   if(g_stepPrice <= 0.0 || g_levels <= 0) return;

   RefreshSymbolInfo();
   double bid = SymbolInfoDouble(_Symbol, SYMBOL_BID);
   double ask = SymbolInfoDouble(_Symbol, SYMBOL_ASK);
   if(bid <= 0.0 || ask <= 0.0) return;

   //--- Xác định mốc level hiện tại theo giá thị trường (1..g_levels)
   int curBuyLvl = 0, curSellLvl = 0;
   for(int k = g_levels; k >= 1; k--)
     {
      if(ask >= g_buyPrices[k - 1] - g_point * 0.5) { curBuyLvl = k; break; }
     }
   for(int k = g_levels; k >= 1; k--)
     {
      if(bid <= g_sellPrices[k - 1] + g_point * 0.5) { curSellLvl = k; break; }
     }
   if(curBuyLvl > g_buyMaxLvl)   g_buyMaxLvl  = curBuyLvl;
   if(curSellLvl > g_sellMaxLvl) g_sellMaxLvl = curSellLvl;

   double minStopDist = (g_stops + 2.0) * g_point;
   double minMove     = MathMax(g_point, (double)MathMax(1, InpTrailMinMovePts) * g_point);
   int actLvl         = MathMax(2, InpTrailActivateLevel);
   int behind         = MathMax(1, InpTrailBehindLevels);

   double buyTargetSL  = 0.0;
   if(g_buyMaxLvl >= actLvl && curBuyLvl > behind)
     {
      int slIdx = MathMin(g_levels - 1, curBuyLvl - behind - 1);
      buyTargetSL = g_buyPrices[slIdx];
     }

   double sellTargetSL = 0.0;
   if(g_sellMaxLvl >= actLvl && curSellLvl > behind)
     {
      int slIdx = MathMin(g_levels - 1, curSellLvl - behind - 1);
      sellTargetSL = g_sellPrices[slIdx];
     }

   for(int i = PositionsTotal() - 1; i >= 0; i--)
     {
      ulong tk = PositionGetTicket(i);
      if(tk == 0) continue;
      if(PositionGetString(POSITION_SYMBOL) != _Symbol) continue;
      if(PositionGetInteger(POSITION_MAGIC) != InpMagic) continue;

      ENUM_POSITION_TYPE pt = (ENUM_POSITION_TYPE)PositionGetInteger(POSITION_TYPE);
      bool isBuy    = (pt == POSITION_TYPE_BUY);
      double openPx = PositionGetDouble(POSITION_PRICE_OPEN);
      double curSL  = PositionGetDouble(POSITION_SL);
      double curTP  = PositionGetDouble(POSITION_TP);
      double curPx  = isBuy ? bid : ask;

      if(InpOrderFixedTpSteps > 0.0)
        {
         double tpDist = InpOrderFixedTpSteps * g_stepPrice;
         if((isBuy && (curPx - openPx) >= tpDist) || (!isBuy && (openPx - curPx) >= tpDist))
           {
            AsyncPositionClose(tk);
            continue;
           }
        }

      if(!InpUseBrokerTrailSL) continue;

      if(isBuy && buyTargetSL > 0.0)
        {
         // Lệnh nào chưa dương (targetSL <= openPx) thì chưa dịch SL
         if(buyTargetSL > openPx + g_point && buyTargetSL <= NormalizePrice(bid - minStopDist) &&
            (curSL == 0.0 || buyTargetSL >= curSL + minMove))
           {
            if(AsyncPositionModify(tk, buyTargetSL, curTP, true, minMove))
               g_trailSlMoves++;
           }
        }
      else if(!isBuy && sellTargetSL > 0.0)
        {
         if(sellTargetSL < openPx - g_point && sellTargetSL >= NormalizePrice(ask + minStopDist) &&
            (curSL == 0.0 || sellTargetSL <= curSL - minMove))
           {
            if(AsyncPositionModify(tk, sellTargetSL, curTP, false, minMove))
               g_trailSlMoves++;
           }
        }
     }
  }

void ManageTierLossCuts(bool &hasBuyPos[], bool &hasSellPos[])
  {
   if(!InpUseTierLossCut || g_stepPrice <= 0.0) return;

   double bid = SymbolInfoDouble(_Symbol, SYMBOL_BID);
   double ask = SymbolInfoDouble(_Symbol, SYMBOL_ASK);
   if(bid <= 0.0 || ask <= 0.0) return;

   double cutDist = InpTierCutSteps * g_stepPrice;

   for(int i = PositionsTotal() - 1; i >= 0; i--)
     {
      ulong tk = PositionGetTicket(i);
      if(tk == 0) continue;
      if(PositionGetString(POSITION_SYMBOL) != _Symbol) continue;
      if(PositionGetInteger(POSITION_MAGIC) != InpMagic) continue;

      ENUM_POSITION_TYPE pt = (ENUM_POSITION_TYPE)PositionGetInteger(POSITION_TYPE);
      bool isBuy    = (pt == POSITION_TYPE_BUY);
      double openPx = PositionGetDouble(POSITION_PRICE_OPEN);

      bool cBuy = false; int slot = -1;
      if(!ParseSlotComment(PositionGetString(POSITION_COMMENT), cBuy, slot) || cBuy != isBuy || slot < 0 || slot >= g_levels)
        {
         slot = -1;
         double tol = (g_stepPrice > 0.0) ? (0.45 * g_stepPrice) : (10.0 * g_point);
         for(int k = 0; k < g_levels; k++)
           {
            double gridPx = isBuy ? g_buyPrices[k] : g_sellPrices[k];
            if(MathAbs(openPx - gridPx) <= tol) { slot = k; break; }
           }
        }
      if(slot < 0 || slot >= g_levels) continue;
      if(slot < InpTier1Count) continue;
      if(slot >= InpTier1Count + InpTier2Count && !InpCutTier3Too) continue;

      double flt    = PositionGetDouble(POSITION_PROFIT) + PositionGetDouble(POSITION_SWAP);
      double advDist = isBuy ? (openPx - bid) : (ask - openPx);

      bool hit = (InpTierCutUSD > 0.0) ? (flt <= -InpTierCutUSD)
                                       : (InpTierCutSteps > 0.0 && advDist >= cutDist && flt < 0.0);
      if(hit)
        {
         if(AsyncPositionClose(tk))
           {
            g_tierLossCuts++;
            if(!IsAsyncActive(InpAsyncCloseCancel))
              {
               if(isBuy) hasBuyPos[slot] = false;
               else      hasSellPos[slot] = false;
              }
           }
        }
     }
  }

void DeployOrRearmSlots(const datetime tc, const bool initialDeploy, const bool &hasBuyPos[], const bool &hasSellPos[],
                        const bool &hasBuyPend[], const bool &hasSellPend[])
  {
   RefreshSymbolInfo();
   double ask = SymbolInfoDouble(_Symbol, SYMBOL_ASK);
   double bid = SymbolInfoDouble(_Symbol, SYMBOL_BID);
   if(ask <= 0.0 || bid <= 0.0) return;

   double spreadPts = (ask - bid) / g_point;
   if(InpMaxSpreadPts > 0 && spreadPts > (double)InpMaxSpreadPts) return;

   double minDist = (g_stops + 2.0) * g_point;
   double freeM = AccountInfoDouble(ACCOUNT_MARGIN_FREE);

   for(int i = 0; i < g_levels; i++)
     {
      if(!hasBuyPos[i] && !hasBuyPend[i] && !IsSlotLocked(true, i, tc) && !HasAnyAtLevel(true, i))
        {
         double px = g_buyPrices[i];
         if(px > ask + minDist)
           {
            double lot = g_buyLots[i];
            double margin = 0.0;
            bool okMargin = true;
            if(OrderCalcMargin(ORDER_TYPE_BUY, _Symbol, lot, px, margin) && margin > 0.0)
               okMargin = (freeM >= margin * 1.15);
            if(okMargin && AsyncPlaceStop(true, i, lot, px, tc))
              {
               if(!initialDeploy) g_slotRearms++;
              }
           }
        }

      if(!hasSellPos[i] && !hasSellPend[i] && !IsSlotLocked(false, i, tc) && !HasAnyAtLevel(false, i))
        {
         double px = g_sellPrices[i];
         if(px < bid - minDist)
           {
            double lot = g_sellLots[i];
            double margin = 0.0;
            bool okMargin = true;
            if(OrderCalcMargin(ORDER_TYPE_SELL, _Symbol, lot, px, margin) && margin > 0.0)
               okMargin = (freeM >= margin * 1.15);
            if(okMargin && AsyncPlaceStop(false, i, lot, px, tc))
              {
               if(!initialDeploy) g_slotRearms++;
              }
           }
        }
     }
  }

ulong GetLatestDealTicket(const datetime tc)
  {
   ulong maxTk = g_cycleStartDealTicket;
   if(HistorySelect(tc - 60, tc + 60))
     {
      int n = HistoryDealsTotal();
      for(int i = n - 1; i >= 0; i--)
        {
         ulong tk = HistoryDealGetTicket(i);
         if(tk > maxTk) maxTk = tk;
        }
     }
   return maxTk;
  }

//--- Persist the deployed grid (anchor+step) in terminal global variables so
//--- an EA reattach/restart recovers the EXACT grid instead of estimating it
//--- from fills (TryRecoverExistingCycle). Platform addition; the strategy's
//--- own deploy/rearm logic below is unchanged from BotThePincer.
string GridMarkerName(const string kind)
  {
   string sym = _Symbol;
   StringReplace(sym, ".", "_");
   string name = "PBR_G" + kind + "_" + IntegerToString(InpMagic) + "_" + sym;
   if(StringLen(name) > 63) name = StringSubstr(name, 0, 63);
   return name;
  }

void StoreGridMarker()
  {
   GlobalVariableSet(GridMarkerName("A"), g_anchorPrice);
   GlobalVariableSet(GridMarkerName("S"), g_stepPrice);
   GlobalVariablesFlush();
  }

void ClearGridMarker()
  {
   GlobalVariableDel(GridMarkerName("A"));
   GlobalVariableDel(GridMarkerName("S"));
   GlobalVariablesFlush();
  }

void StartNewCycle(const datetime tc)
  {
   RefreshSymbolInfo();
   double ask = SymbolInfoDouble(_Symbol, SYMBOL_ASK);
   double bid = SymbolInfoDouble(_Symbol, SYMBOL_BID);
   if(ask <= 0.0 || bid <= 0.0) return;

   double spreadPts = (ask - bid) / g_point;
   if(InpMaxSpreadPts > 0 && spreadPts > (double)InpMaxSpreadPts) return;

   g_levels      = MathMax(1, MathMin(MAX_PINCER_LEVELS, InpLevelsPerSide));
   g_anchorPrice = NormalizePrice((ask + bid) * 0.5);
   g_stepPrice   = CalcStepPrice(g_anchorPrice);

   for(int i = 0; i < g_levels; i++)
     {
      g_buyPrices[i]  = NormalizePrice(g_anchorPrice + (i + 1) * g_stepPrice);
      g_sellPrices[i] = NormalizePrice(g_anchorPrice - (i + 1) * g_stepPrice);
      double lot = TierLotForIndex(i);
      g_buyLots[i]    = lot;
      g_sellLots[i]   = lot;
      g_buyLockAt[i]  = 0;
      g_sellLockAt[i] = 0;
      g_buyLockMs[i]  = 0;
      g_sellLockMs[i] = 0;
     }

   g_cycleId++;
   g_cycleActive          = true;
   g_cycleDeployed        = false;
   g_hadOpenInCycle       = false;
   g_buyMaxLvl            = 0;
   g_sellMaxLvl           = 0;
   ResetT2ExitState();
   g_cycleStartAt         = tc;
   g_cycleStartDealTicket = GetLatestDealTicket(tc);
   g_cycleStartEq         = AccountInfoDouble(ACCOUNT_EQUITY);
   g_cycleRealized        = 0.0;
   g_cyclePeakPnl         = 0.0;

   StoreGridMarker();
   bool emptyFlags[MAX_PINCER_LEVELS];
   ArrayInitialize(emptyFlags, false);
   DeployOrRearmSlots(tc, true, emptyFlags, emptyFlags, emptyFlags, emptyFlags);
   g_cycleDeployed = true;
   Print("Pincer cycle #", g_cycleId, " deployed: anchor=", DoubleToString(g_anchorPrice, g_digits),
         " step=", DoubleToString(g_stepPrice, g_digits), " levels=", g_levels,
         " buy0=", DoubleToString(g_buyPrices[0], g_digits), " sell0=", DoubleToString(g_sellPrices[0], g_digits));
  }

bool TryRecoverExistingCycle(const datetime tc)
  {
   RefreshSymbolInfo();
   double bid = SymbolInfoDouble(_Symbol, SYMBOL_BID);
   double estStep = (bid > 0.0) ? CalcStepPrice(bid) : CalcStepPrice(1.0);

   int posTotal = 0, pendTotal = 0;
   int bOpenCnt = 0, sOpenCnt = 0;
   double maxBuyT2Px = 0.0, minSellT2Px = 0.0;
   double tier1MaxVol = NormalizeVolume(InpTier1Lot) + 1e-6;
   double sumPx = 0.0;
   int cnt = 0;
   for(int i = PositionsTotal() - 1; i >= 0; i--)
     {
      ulong tk = PositionGetTicket(i);
      if(tk == 0) continue;
      if(PositionGetString(POSITION_SYMBOL) != _Symbol || PositionGetInteger(POSITION_MAGIC) != InpMagic) continue;
      posTotal++;
      ENUM_POSITION_TYPE pt = (ENUM_POSITION_TYPE)PositionGetInteger(POSITION_TYPE);
      double px  = PositionGetDouble(POSITION_PRICE_OPEN);
      double vol = PositionGetDouble(POSITION_VOLUME);
      if(pt == POSITION_TYPE_BUY) bOpenCnt++; else sOpenCnt++;

      bool isBuy = false; int slot = -1;
      bool parsed = ParseSlotComment(PositionGetString(POSITION_COMMENT), isBuy, slot);
      if(parsed)
        {
         double estAnchor = isBuy ? (px - (slot + 1) * estStep) : (px + (slot + 1) * estStep);
         sumPx += estAnchor;
         cnt++;
        }
      if((parsed && slot >= InpTier1Count) || vol > tier1MaxVol)
        {
         if(pt == POSITION_TYPE_BUY)
           {
            if(maxBuyT2Px == 0.0 || px > maxBuyT2Px) maxBuyT2Px = px;
           }
         else
           {
            if(minSellT2Px == 0.0 || px < minSellT2Px) minSellT2Px = px;
           }
        }
     }
   for(int i = OrdersTotal() - 1; i >= 0; i--)
     {
      ulong tk = OrderGetTicket(i);
      if(tk == 0) continue;
      if(OrderGetString(ORDER_SYMBOL) != _Symbol || OrderGetInteger(ORDER_MAGIC) != InpMagic) continue;
      pendTotal++;
      bool isBuy = false; int slot = -1;
      if(ParseSlotComment(OrderGetString(ORDER_COMMENT), isBuy, slot))
        {
         double px = OrderGetDouble(ORDER_PRICE_OPEN);
         double estAnchor = isBuy ? (px - (slot + 1) * estStep) : (px + (slot + 1) * estStep);
         sumPx += estAnchor;
         cnt++;
        }
     }
   if(posTotal == 0 && pendTotal == 0) return false;

   double refPx = (cnt > 0) ? (sumPx / cnt) : bid;
   g_levels      = MathMax(1, MathMin(MAX_PINCER_LEVELS, InpLevelsPerSide));
   // Prefer the exact grid persisted at deploy time; estimation from fills is
   // only a fallback (e.g. orders placed by the standalone original EA).
   if(GlobalVariableCheck(GridMarkerName("A")) && GlobalVariableCheck(GridMarkerName("S")))
     {
      g_anchorPrice = NormalizePrice(GlobalVariableGet(GridMarkerName("A")));
      g_stepPrice   = GlobalVariableGet(GridMarkerName("S"));
      Print("Pincer cycle recovered from stored grid: anchor=", DoubleToString(g_anchorPrice, g_digits),
            " step=", DoubleToString(g_stepPrice, g_digits), " levels=", g_levels);
     }
   else
     {
      g_anchorPrice = NormalizePrice(refPx);
      g_stepPrice   = CalcStepPrice(g_anchorPrice);
      Print("Pincer cycle recovered by estimation: anchor=", DoubleToString(g_anchorPrice, g_digits),
            " step=", DoubleToString(g_stepPrice, g_digits), " levels=", g_levels,
            " (no stored grid marker)");
     }
   for(int i = 0; i < g_levels; i++)
     {
      g_buyPrices[i]  = NormalizePrice(g_anchorPrice + (i + 1) * g_stepPrice);
      g_sellPrices[i] = NormalizePrice(g_anchorPrice - (i + 1) * g_stepPrice);
      double lot = TierLotForIndex(i);
      g_buyLots[i]  = lot;
      g_sellLots[i] = lot;
     }
   g_cycleActive          = true;
   g_cycleDeployed        = true;
   g_hadOpenInCycle       = (posTotal > 0);
   g_cycleStartAt         = tc;
   g_cycleStartDealTicket = GetLatestDealTicket(tc);
   g_cycleStartEq         = AccountInfoDouble(ACCOUNT_EQUITY);
   g_cycleRealized        = 0.0;
   g_cyclePeakPnl         = 0.0;
   ResetT2ExitState();
   if(InpUseT2RetraceExit && g_stepPrice > 0.0)
     {
      double ask = SymbolInfoDouble(_Symbol, SYMBOL_ASK);
      if(minSellT2Px > 0.0 && bOpenCnt >= InpT2ExitMinOppCnt)
        {
         g_sellT2DeepestPx = (bid > 0.0) ? MathMin(bid, minSellT2Px) : minSellT2Px;
         g_sellT2State     = (bid > 0.0 && (bid - g_sellT2DeepestPx) >= InpT2RetraceSteps * g_stepPrice) ? 2 : 1;
        }
      if(maxBuyT2Px > 0.0 && sOpenCnt >= InpT2ExitMinOppCnt)
        {
         g_buyT2PeakPx = (ask > 0.0) ? MathMax(ask, maxBuyT2Px) : maxBuyT2Px;
         g_buyT2State  = (ask > 0.0 && (g_buyT2PeakPx - ask) >= InpT2RetraceSteps * g_stepPrice) ? 2 : 1;
        }
     }
   return true;
  }

int OnInit()
  {
   RefreshSymbolInfo();
   trade.SetExpertMagicNumber(InpMagic);
   trade.SetDeviationInPoints(30);
   trade.SetTypeFillingBySymbol(_Symbol);
   trade.SetAsyncMode(false);

   g_cycleActive      = false;
   g_cycleDeployed    = false;
   g_closingCycle     = false;
   g_hadOpenInCycle   = false;
   g_dayStopped       = false;
   g_curSessionDay    = -1;
   g_cycleId          = 0;
   g_buyMaxLvl        = 0;
   g_sellMaxLvl       = 0;
   g_cycleStartAt     = 0;
   g_cycleStartDealTicket = 0;
   g_cycleStartEq     = AccountInfoDouble(ACCOUNT_EQUITY);
   g_cycleRealized    = 0.0;
   g_cyclePeakPnl     = 0.0;
   g_cyclesCompleted  = 0;
   g_trailSlMoves     = 0;
   g_tierLossCuts     = 0;
   g_slotRearms       = 0;
   g_hardStopHits     = 0;
   g_dupEvents        = 0;
   g_t2RetraceExits   = 0;
   ResetT2ExitState();
   ResetAsyncTrackers();
   ArrayInitialize(g_buyLockAt, 0);
   ArrayInitialize(g_sellLockAt, 0);

   g_wkStart   = 0;
   g_wkCloseAt = 0;
   g_wkDone    = false;
   if(InpOptWeek > 0)
     {
      g_wkStart = D'2026.01.05 00:00:00' + (datetime)((long)(InpOptWeek - 1) * 7 * 86400);
      int friCloseHour = (InpOptWeek == 47) ? 21 : 22; // W47 Thanksgiving Fri Nov 27 closes 21:59
      g_wkCloseAt = g_wkStart + (datetime)(4 * 86400 + friCloseHour * 3600 + 45 * 60);
     }

   TryRecoverExistingCycle(TimeCurrent());
   g_inProcess = false;
   if(!MQLInfoInteger(MQL_TESTER))
      EventSetMillisecondTimer(50);
   if(!PlatformBridgeInit()) return INIT_PARAMETERS_INCORRECT;
   return INIT_SUCCEEDED;
  }

void OnDeinit(const int reason)
  {
   if(!MQLInfoInteger(MQL_TESTER))
      EventKillTimer();
   Comment("");
  }

bool ProcessTier2Side(const bool isBuySide, const int curLvl, const bool hasT2Pos, const int oppCnt,
                      const int t2StartLvl, const int t2EndLvl, const double px,
                      const double impulseDist, const double cyclePnl, const double minProfit,
                      int &state, double &extPx)
  {
   if(state == 0)
     {
      if((curLvl >= t2StartLvl || hasT2Pos) && oppCnt >= InpT2ExitMinOppCnt)
        {
         if(!(InpT2HoldOnStrongBreak && curLvl > t2EndLvl))
           {
            state = 1;
            extPx = px;
           }
        }
      return false;
     }

   if(state == 1)
     {
      if((isBuySide && px > extPx) || (!isBuySide && px < extPx))
         extPx = px;

      if(InpT2HoldOnStrongBreak && curLvl > t2EndLvl)
        {
         state = 0;
         extPx = 0.0;
         return false;
        }

      double retraceDist = isBuySide ? (extPx - px) : (px - extPx);
      if(retraceDist >= InpT2RetraceSteps * g_stepPrice)
         state = 2;
      return false;
     }

   if(state == 2)
     {
      if(cyclePnl >= minProfit)
        {
         bool pastT2       = (curLvl > t2EndLvl);
         bool brokeExtreme = isBuySide ? (px >= extPx) : (px <= extPx);
         bool strongBreak  = InpT2HoldOnStrongBreak &&
                             (pastT2 || (InpT2StrongImpulseSteps > 0.0 &&
                                         impulseDist >= InpT2StrongImpulseSteps * g_stepPrice && brokeExtreme));
         if(strongBreak)
           {
            state = 3;
            g_t2HoldPeakPnl = cyclePnl;
            return false;
           }
         g_t2RetraceExits++;
         return true;
        }
      return false;
     }

   //--- state == 3: Strong break hold & profit-locked trail
   if(cyclePnl > g_t2HoldPeakPnl) g_t2HoldPeakPnl = cyclePnl;
   double trailFloor = g_t2HoldPeakPnl * (1.0 - MathMax(1.0, InpT2TrailBackPct) / 100.0);
   bool hitMinFloor   = (cyclePnl < minProfit - 1e-6);
   bool hitTrailFloor = (g_t2HoldPeakPnl > minProfit + 1e-6 && cyclePnl <= MathMax(minProfit, trailFloor));
   if(hitMinFloor || hitTrailFloor)
     {
      g_t2RetraceExits++;
      return true;
     }
   return false;
  }

bool CheckTier2RetraceExit(const int bCnt, const int sCnt, const double cyclePnl)
  {
   if(!InpUseT2RetraceExit || g_stepPrice <= 0.0 || g_levels <= InpTier1Count) return false;

   double bid = SymbolInfoDouble(_Symbol, SYMBOL_BID);
   double ask = SymbolInfoDouble(_Symbol, SYMBOL_ASK);
   if(bid <= 0.0 || ask <= 0.0) return false;

   int t2StartLvl = InpTier1Count + 1;
   int t2EndLvl   = MathMin(g_levels, InpTier1Count + InpTier2Count);
   double minPnl  = InpT2ExitMinProfitUSD;

   int curBuyLvl = 0, curSellLvl = 0;
   for(int k = g_levels; k >= 1; k--)
     {
      if(ask >= g_buyPrices[k - 1] - g_point * 0.5) { curBuyLvl = k; break; }
     }
   for(int k = g_levels; k >= 1; k--)
     {
      if(bid <= g_sellPrices[k - 1] + g_point * 0.5) { curSellLvl = k; break; }
     }

   bool hasBuyT2Pos = false, hasSellT2Pos = false;
   double tier1MaxVol = NormalizeVolume(InpTier1Lot) + 1e-6;
   double tol         = 0.45 * g_stepPrice;
   for(int i = PositionsTotal() - 1; i >= 0; i--)
     {
      ulong tk = PositionGetTicket(i);
      if(tk == 0) continue;
      if(PositionGetString(POSITION_SYMBOL) != _Symbol || PositionGetInteger(POSITION_MAGIC) != InpMagic) continue;
      ENUM_POSITION_TYPE pt = (ENUM_POSITION_TYPE)PositionGetInteger(POSITION_TYPE);
      bool isBuy  = (pt == POSITION_TYPE_BUY);
      double vol  = PositionGetDouble(POSITION_VOLUME);
      double open = PositionGetDouble(POSITION_PRICE_OPEN);
      bool cBuy = false; int slot = -1;
      bool parsed = ParseSlotComment(PositionGetString(POSITION_COMMENT), cBuy, slot);
      if(!parsed || cBuy != isBuy || slot < 0 || slot >= g_levels)
        {
         slot = -1;
         for(int k = 0; k < g_levels; k++)
           {
            double gridPx = isBuy ? g_buyPrices[k] : g_sellPrices[k];
            if(MathAbs(open - gridPx) <= tol) { slot = k; break; }
           }
        }
      if((slot >= InpTier1Count) || vol > tier1MaxVol)
        {
         if(isBuy) hasBuyT2Pos = true;
         else      hasSellT2Pos = true;
        }
     }

   double h0 = iHigh(_Symbol, PERIOD_M1, 0), h1 = iHigh(_Symbol, PERIOD_M1, 1);
   double l0 = iLow(_Symbol, PERIOD_M1, 0),  l1 = iLow(_Symbol, PERIOD_M1, 1);
   double recentDrop = (h0 > 0.0) ? (MathMax(h0, (h1 > 0.0 ? h1 : h0)) - bid) : 0.0;
   double recentRise = (l0 > 0.0) ? (ask - MathMin(l0, (l1 > 0.0 ? l1 : l0))) : 0.0;

   if(ProcessTier2Side(false, curSellLvl, hasSellT2Pos, bCnt, t2StartLvl, t2EndLvl,
                       bid, recentDrop, cyclePnl, minPnl, g_sellT2State, g_sellT2DeepestPx))
      return true;

   if(ProcessTier2Side(true, curBuyLvl, hasBuyT2Pos, sCnt, t2StartLvl, t2EndLvl,
                       ask, recentRise, cyclePnl, minPnl, g_buyT2State, g_buyT2PeakPx))
      return true;

   return false;
  }

void OnTick()
  {
   // Pick up commands on the tick path too (1s throttle inside), then run the
   // engine in the same tick — a START executed here deploys its cycle now,
   // not on some later timeframe/tick.
   PollCommands();
   g_needImmediateRun = false;
   gPlatformEngineKick = false; // consumed by the ProcessEngine() below
   ProcessEngine();
  }

void OnTimer()
  {
   if(MQLInfoInteger(MQL_TESTER)) return;
    PlatformTimerTick();
   // A command just executed (START/RESUME/UPDATE_CONFIG) forces one engine
   // pass right away, even if no tick arrives and even mid-cycle/time gates
   // would otherwise skip the timer-driven run. PlatformTradingAllowed()
   // inside still decides whether trades may actually open.
   if(gPlatformEngineKick)
     {
      gPlatformEngineKick = false;
      ProcessEngine();
     }
   else if(g_needImmediateRun || g_closingCycle || (!g_cycleActive && IsTimeAllowed()))
     {
      g_needImmediateRun = false;
      ProcessEngine();
     }
  }

void ProcessEngine()
  {
   if(g_inProcess) return;
   g_inProcess = true;
   ProcessEngineBody();
   g_inProcess = false;
  }

void ProcessEngineBody()
  {
   datetime tc = TimeCurrent();
   if(!MQLInfoInteger(MQL_TESTER))
     {
      TkPurge();
      ReqPurge();
     }

   if(InpOptWeek > 0)
     {
      if(g_wkDone) return;
      if(tc < g_wkStart) return;
      if(tc >= g_wkCloseAt)
        {
         CancelAllPendings();
         CloseAllPositions();
         int pT, oT, bC, sC; double bV, sV, tF;
         bool hbp[MAX_PINCER_LEVELS], hsp[MAX_PINCER_LEVELS], hbo[MAX_PINCER_LEVELS], hso[MAX_PINCER_LEVELS];
         CollectState(pT, oT, bC, sC, bV, sV, tF, hbp, hsp, hbo, hso);
         if(pT == 0 && oT == 0) g_wkDone = true;
         return;
        }
     }

   int today = (int)(tc / 86400);
   if(today != g_curSessionDay)
     {
      g_curSessionDay = today;
      g_dayStopped    = false;
     }

   int posTotal, pendTotal, bCnt, sCnt;
   double bVol, sVol, totalFlt;
   bool hasBuyPos[MAX_PINCER_LEVELS], hasSellPos[MAX_PINCER_LEVELS];
   bool hasBuyPend[MAX_PINCER_LEVELS], hasSellPend[MAX_PINCER_LEVELS];

   CollectState(posTotal, pendTotal, bCnt, sCnt, bVol, sVol, totalFlt,
                hasBuyPos, hasSellPos, hasBuyPend, hasSellPend);

   //--- 1. Đóng nốt chu kỳ đang thanh lý
   if(g_closingCycle)
     {
      if(posTotal > 0 || pendTotal > 0 || HasInFlightPlace())
        {
         if(pendTotal > 0) CancelAllPendings();
         if(posTotal > 0)  CloseAllPositions();
         return;
        }
      g_closingCycle  = false;
      g_cycleActive   = false;
      ClearGridMarker();
      g_cycleRealized = 0.0;
      g_cyclePeakPnl  = 0.0;
      ResetT2ExitState();
      // Half-manual runs exactly one cycle per START.
      if(gTradingMode == "HALF_MANUAL") SetHalfManualDone(true);
     }

   //--- 1b. Platform stop: flat -> really stop (graceful STOP or half-manual done).
   if(gState != STATE_STOPPED && posTotal == 0 && pendTotal == 0 && !HasInFlightPlace() &&
      (gDesiredState == STATE_STOPPED || (gTradingMode == "HALF_MANUAL" && gHalfManualDone)))
     {
      g_cycleActive  = false;
      g_closingCycle = false;
      ClearGridMarker();
      gState         = STATE_STOPPED;
     }

   if(g_dayStopped)
     {
      if(pendTotal > 0) CancelAllPendings();
      if(posTotal > 0)  CloseAllPositions();
      return;
     }

   //--- 2. Đóng cuối ngày nếu bật
   if(InpCloseEod)
     {
      MqlDateTime eodDt;
      TimeToStruct(tc, eodDt);
      if(eodDt.hour > InpEodCloseHour || (eodDt.hour == InpEodCloseHour && eodDt.min >= InpEodCloseMin))
        {
         if(pendTotal > 0) CancelAllPendings();
         if(posTotal > 0)  CloseAllPositions();
         g_closingCycle = true;
         return;
        }
     }

   //--- 2b. Theo dõi trống lệnh -> dịch bracket sang chu kỳ mới
   if(g_cycleActive)
     {
      if(posTotal > 0) g_hadOpenInCycle = true;
      else if(g_hadOpenInCycle && posTotal == 0)
        {
         g_cyclesCompleted++;
         g_closingCycle = true;
         if(pendTotal > 0) CancelAllPendings();
         return;
        }
     }

   //--- 3. Kiểm tra Hard Stop chu kỳ
   if(g_cycleActive && InpUseHardStop && g_cycleStartEq > 0.0)
     {
      double lossLimit = (InpHardStopMoney > 0.0) ? InpHardStopMoney
                                                  : (g_cycleStartEq * MathMax(0.1, InpHardStopPct) / 100.0);
      double eq = AccountInfoDouble(ACCOUNT_EQUITY);
      if(g_cycleStartEq - eq >= lossLimit)
        {
         g_hardStopHits++;
         g_closingCycle = true;
         if(InpStopDayOnHardStop) g_dayStopped = true;
         CancelAllPendings();
         CloseAllPositions();
         return;
        }
     }

   //--- 4. Kiểm tra thoát toàn bộ chu kỳ (Basket Trailing Profit / Hard TP)
   double cyclePnl = (InpIncludeCycleRealized ? g_cycleRealized : 0.0) + totalFlt;
   if(g_cycleActive)
     {
      if(cyclePnl > g_cyclePeakPnl) g_cyclePeakPnl = cyclePnl;

      bool closeCycle = false;
      if(CheckTier2RetraceExit(bCnt, sCnt, cyclePnl))
         closeCycle = true;

      if(!closeCycle && InpBasketHardTpUSD > 0.0 && cyclePnl >= InpBasketHardTpUSD)
         closeCycle = true;

      if(!closeCycle && InpUseBasketTrail && g_cyclePeakPnl >= InpBasketTrailStartUSD && cyclePnl > 0.0)
        {
         double dropAllowed = MathMax(InpBasketTrailMinBackUSD,
                                      g_cyclePeakPnl * MathMax(0.0, InpBasketTrailBackPct) / 100.0);
         if((g_cyclePeakPnl - cyclePnl) >= dropAllowed)
            closeCycle = true;
        }

      if(closeCycle)
        {
         g_cyclesCompleted++;
         g_closingCycle = true;
         CancelAllPendings();
         CloseAllPositions();
         return;
        }
     }

   //--- 5. Ladder Trailing SL sàn (lệnh lãi) & Tỉa lệnh âm tầng 2+
   if(g_cycleActive && posTotal > 0)
     {
      ManageLadderTrailingSL();
      ManageTierLossCuts(hasBuyPos, hasSellPos);
     }

   //--- 6. Khởi tạo chu kỳ mới hoặc rải lại slot trống nếu cho phép giao dịch
   if(!IsTimeAllowed())
     {
      if(pendTotal > 0) CancelAllPendings();
      return;
     }

   //--- Platform gate: STOP/PAUSE/qua gioi han -> khong mo chu ky moi.
   //    PAUSE con huy lenh cho; STOP de chu ky hien tai chay het.
   if(!PlatformTradingAllowed())
     {
      if(gState == STATE_PAUSED && pendTotal > 0) CancelAllPendings();
      // A STOP with no fills yet: cancel the resting grid so the stop can complete.
      else if(gDesiredState == STATE_STOPPED && posTotal == 0 && pendTotal > 0) CancelAllPendings();
      return;
     }

   if(!g_cycleActive && posTotal == 0 && pendTotal == 0)
     {
      StartNewCycle(tc);
     }
   else if(g_cycleActive && InpRearmClosedSlots)
     {
      DeployOrRearmSlots(tc, false, hasBuyPos, hasSellPos, hasBuyPend, hasSellPend);
     }

   if(InpShowInfo && (!MQLInfoInteger(MQL_TESTER) || MQLInfoInteger(MQL_VISUAL_MODE)))
     {
      Comment(StringFormat("THE PINCER | Cycle #%d | Step=%.2f | Buy: %d (%.2f) | Sell: %d (%.2f) | CyclePnL: %.2f$ (Peak: %.2f$) | T2: B%d/S%d (%d) | SLMoves: %d | TierCuts: %d | Rearms: %d",
                           g_cycleId, g_stepPrice, bCnt, bVol, sCnt, sVol, cyclePnl, g_cyclePeakPnl, g_buyT2State, g_sellT2State, g_t2RetraceExits, g_trailSlMoves, g_tierLossCuts, g_slotRearms));
     }
  }

void OnTradeTransaction(const MqlTradeTransaction &trans,
                        const MqlTradeRequest &request,
                        const MqlTradeResult &result)
  {
   if(trans.type == TRADE_TRANSACTION_REQUEST)
     {
      bool reqOk = (result.retcode == TRADE_RETCODE_DONE ||
                    result.retcode == TRADE_RETCODE_PLACED ||
                    result.retcode == TRADE_RETCODE_DONE_PARTIAL);
      if(request.action == TRADE_ACTION_PENDING)
        {
         ReqComplete(result.request_id, reqOk);
         if(!reqOk) g_needImmediateRun = true;
        }
      else if(request.action == TRADE_ACTION_SLTP && request.position > 0)
        {
         TkClear(request.position, TK_SLTP);
         if(!reqOk) g_needImmediateRun = true;
        }
      else if(request.action == TRADE_ACTION_DEAL && request.position > 0 && !reqOk)
        {
         TkClear(request.position, TK_CLOSE);
         g_needImmediateRun = true;
        }
      else if(request.action == TRADE_ACTION_REMOVE && request.order > 0 && !reqOk)
        {
         TkClear(request.order, TK_CANCEL);
         g_needImmediateRun = true;
        }
      return;
     }
   if(trans.type == TRADE_TRANSACTION_ORDER_ADD)
     {
      if(trans.order > 0 && OrderSelect(trans.order) &&
         OrderGetString(ORDER_SYMBOL) == _Symbol &&
         (long)OrderGetInteger(ORDER_MAGIC) == InpMagic)
        {
         UnlockSlotByComment(OrderGetString(ORDER_COMMENT));
        }
      return;
     }
   if(trans.type == TRADE_TRANSACTION_ORDER_DELETE)
     {
      if(trans.order > 0) TkClear(trans.order, TK_CANCEL);
      if(g_closingCycle) g_needImmediateRun = true;
      return;
     }
   if(trans.type != TRADE_TRANSACTION_DEAL_ADD) return;
   if(trans.position > 0) TkClear(trans.position, TK_CLOSE);
   if(HistoryDealSelect(trans.deal) &&
      HistoryDealGetString(trans.deal, DEAL_SYMBOL) == _Symbol &&
      (long)HistoryDealGetInteger(trans.deal, DEAL_MAGIC) == InpMagic)
     {
      ENUM_DEAL_ENTRY de = (ENUM_DEAL_ENTRY)HistoryDealGetInteger(trans.deal, DEAL_ENTRY);
      if(de == DEAL_ENTRY_OUT || de == DEAL_ENTRY_INOUT || de == DEAL_ENTRY_OUT_BY)
        {
         UnlockSlotByComment(HistoryDealGetString(trans.deal, DEAL_COMMENT));
         if(g_closingCycle || InpRearmClosedSlots) g_needImmediateRun = true;
        }
     }
   if(!g_cycleActive || g_closingCycle) return;
   if(trans.deal <= g_cycleStartDealTicket) return;
   if(!HistoryDealSelect(trans.deal)) return;
   if(HistoryDealGetString(trans.deal, DEAL_SYMBOL) != _Symbol) return;
   if((long)HistoryDealGetInteger(trans.deal, DEAL_MAGIC) != InpMagic) return;
   datetime dt = (datetime)HistoryDealGetInteger(trans.deal, DEAL_TIME);
   if(dt < g_cycleStartAt) return;
   ENUM_DEAL_ENTRY e = (ENUM_DEAL_ENTRY)HistoryDealGetInteger(trans.deal, DEAL_ENTRY);
   double net = HistoryDealGetDouble(trans.deal, DEAL_PROFIT) +
                HistoryDealGetDouble(trans.deal, DEAL_SWAP) +
                HistoryDealGetDouble(trans.deal, DEAL_COMMISSION);
   if(e == DEAL_ENTRY_IN)
      g_cycleRealized += HistoryDealGetDouble(trans.deal, DEAL_COMMISSION);
   else if(e == DEAL_ENTRY_OUT || e == DEAL_ENTRY_INOUT || e == DEAL_ENTRY_OUT_BY)
      g_cycleRealized += net;
  }

double OnTester()
  {
   double initDep   = TesterStatistics(STAT_INITIAL_DEPOSIT);
   double netProfit = TesterStatistics(STAT_PROFIT);
   double pf        = TesterStatistics(STAT_PROFIT_FACTOR);
   double eqDD      = TesterStatistics(STAT_EQUITY_DD);
   double eqDDPct   = TesterStatistics(STAT_EQUITYDD_PERCENT);
   double trades    = TesterStatistics(STAT_TRADES);

   HistorySelect(0, D'2030.01.01 00:00');
   int nDeals = HistoryDealsTotal();
   double lotIn = 0.0, openBuy = 0.0, openSell = 0.0, maxOpenSide = 0.0;
   double runBal = initDep, peakBal = initDep;
   int isStopOut = 0;

   for(int i = 0; i < nDeals; i++)
     {
      ulong tk = HistoryDealGetTicket(i);
      if(tk == 0) continue;
      ENUM_DEAL_TYPE dt = (ENUM_DEAL_TYPE)HistoryDealGetInteger(tk, DEAL_TYPE);
      if(dt != DEAL_TYPE_BUY && dt != DEAL_TYPE_SELL) continue;
      ENUM_DEAL_ENTRY en = (ENUM_DEAL_ENTRY)HistoryDealGetInteger(tk, DEAL_ENTRY);
      double v = HistoryDealGetDouble(tk, DEAL_VOLUME);
      string cmt = HistoryDealGetString(tk, DEAL_COMMENT);
      double net = HistoryDealGetDouble(tk, DEAL_PROFIT) + HistoryDealGetDouble(tk, DEAL_SWAP) + HistoryDealGetDouble(tk, DEAL_COMMISSION);
      if(en == DEAL_ENTRY_IN)
        {
         lotIn += v;
         if(dt == DEAL_TYPE_BUY) openBuy += v; else openSell += v;
         if(MathMax(openBuy, openSell) > maxOpenSide) maxOpenSide = MathMax(openBuy, openSell);
        }
      else if(en == DEAL_ENTRY_OUT || en == DEAL_ENTRY_OUT_BY || en == DEAL_ENTRY_INOUT)
        {
         if(dt == DEAL_TYPE_SELL) openBuy = MathMax(0.0, openBuy - v);
         else                     openSell = MathMax(0.0, openSell - v);
         if(StringFind(cmt, "so ") == 0) isStopOut = 1;
        }
      if(net != 0.0) { runBal += net; if(runBal > peakBal) peakBal = runBal; }
     }

   if(InpStatsTag != "")
     {
      string outFile = (InpOptWeek > 0) ? StringFormat("%s\\week_%02d.txt", InpStatsTag, InpOptWeek)
                                        : StringFormat("%s\\run.txt", InpStatsTag);
      int fh = FileOpen(outFile, FILE_WRITE | FILE_TXT | FILE_COMMON | FILE_ANSI);
      if(fh != INVALID_HANDLE)
        {
         if(InpOptWeek > 0)
            FileWriteString(fh, StringFormat("WeekIndex=%d\nWeekStart=%s\n",
                            InpOptWeek, TimeToString(g_wkStart, TIME_DATE)));
         FileWriteString(fh, StringFormat("InitialDeposit=%.2f\nNetProfit=%.2f\nPeakBalance=%.2f\nProfitFactor=%.4f\n",
                         initDep, netProfit, peakBal, pf));
         FileWriteString(fh, StringFormat("EquityDDMax=%.2f\nEquityDDMaxPct=%.2f\nTrades=%.0f\nLotIn=%.2f\nMaxOpenSideLot=%.2f\n",
                         eqDD, eqDDPct, trades, lotIn, maxOpenSide));
         FileWriteString(fh, StringFormat("CyclesCompleted=%d\nTrailSLMoves=%d\nTierLossCuts=%d\nSlotRearms=%d\nHardStopHits=%d\nStopOut=%d\nDuplicateLevelEvents=%d\nT2RetraceExits=%d\n",
                         g_cyclesCompleted, g_trailSlMoves, g_tierLossCuts, g_slotRearms, g_hardStopHits, isStopOut, g_dupEvents, g_t2RetraceExits));
         FileClose(fh);
        }
     }
   return netProfit;
  }
//+------------------------------------------------------------------+
