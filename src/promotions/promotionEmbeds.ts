import { errorContainer } from "../utils/containers.js";

export function promotionPermissionDeniedContainer() {
  return errorContainer("PROMOTION PERMISSION", "You do not have permission to use this command.");
}
