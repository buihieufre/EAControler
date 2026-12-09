export * from "./constants.js";
export * from "./schemas.js";

/** Capability required to issue each command type. */
export function capabilityForCommand(
  commandType:
    | "START"
    | "PAUSE"
    | "RESUME"
    | "STOP"
    | "UPDATE_CONFIG"
    | "CLOSE_POSITIONS"
    | "CLOSE_PENDING_ORDERS"
    | "CLOSE_ALL",
): "START" | "PAUSE" | "STOP" | "CONFIG" | "CLOSE" {
  switch (commandType) {
    case "START":
    case "RESUME":
      return "START";
    case "PAUSE":
      return "PAUSE";
    case "STOP":
      return "STOP";
    case "UPDATE_CONFIG":
      return "CONFIG";
    case "CLOSE_POSITIONS":
    case "CLOSE_PENDING_ORDERS":
    case "CLOSE_ALL":
      return "CLOSE";
  }
}
