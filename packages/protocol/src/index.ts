export * from "./constants.js";
export * from "./schemas.js";

/** Capability required to issue each command type. */
export function capabilityForCommand(
  commandType:
    | "START"
    | "PAUSE"
    | "RESUME"
    | "STOP"
    | "FORCE_STOP"
    | "UPDATE_CONFIG"
    | "CLOSE_POSITIONS"
    | "CLOSE_PENDING_ORDERS"
    | "CLOSE_ALL"
    | "CLOSE_PROFITABLE"
    | "CLOSE_LOSING"
    | "SET_MODE",
): "START" | "PAUSE" | "STOP" | "CONFIG" | "CLOSE" {
  switch (commandType) {
    case "START":
    case "RESUME":
      return "START";
    case "PAUSE":
      return "PAUSE";
    case "STOP":
    case "FORCE_STOP":
      return "STOP";
    case "UPDATE_CONFIG":
    case "SET_MODE":
      return "CONFIG";
    case "CLOSE_POSITIONS":
    case "CLOSE_PENDING_ORDERS":
    case "CLOSE_ALL":
    case "CLOSE_PROFITABLE":
    case "CLOSE_LOSING":
      return "CLOSE";
  }
}
