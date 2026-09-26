export type PortalMode = "captain" | "staff";

const configuredMode = process.env.PORTAL_MODE || "staff";

if (configuredMode !== "captain" && configuredMode !== "staff") {
  throw new Error("PORTAL_MODE must be either 'captain' or 'staff'");
}

export const portalMode: PortalMode = configuredMode;
