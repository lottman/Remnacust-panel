import { InboundConfig } from "xray-typed";

import { ConfigProfileInboundEntity } from "@modules/config-profiles/entities";

interface VlessSettingsWithFlow {
  settings: {
    flow: "xtls-rprx-vision" | "" | "none";
  };
}

export const hasVlessSettingsWithFlow = (
  obj: unknown,
): obj is VlessSettingsWithFlow => {
  return (
    typeof obj === "object" &&
    obj !== null &&
    "settings" in obj &&
    typeof (obj as VlessSettingsWithFlow).settings === "object" &&
    (obj as VlessSettingsWithFlow).settings !== null &&
    "flow" in (obj as VlessSettingsWithFlow).settings &&
    typeof (obj as VlessSettingsWithFlow).settings.flow === "string"
  );
};

function transport(inbound: object | null, fallback?: string | null): string {
  const stream = (inbound as { streamSettings?: { method?: string; network?: string } } | null)?.streamSettings;
  const network = stream?.method ?? stream?.network ?? fallback;
  return typeof network === "string" ? network.toLowerCase() : "";
}

const withoutVision = new Set(["grpc", "xera", "xera-http"]);

export const getVlessFlow = (
  inbound: InboundConfig,
): "xtls-rprx-vision" | "" => {
  if (inbound.protocol !== "vless" || !inbound.settings) {
    return "";
  }

  const network = transport(inbound);
  if (withoutVision.has(network)) {
    return "";
  }

  if (inbound.settings.flow !== undefined) {
    if (inbound.settings.flow === "xtls-rprx-vision") {
      return "xtls-rprx-vision";
    } else {
      return "";
    }
  }

  if (inbound.streamSettings) {
    if (
      ["reality", "tls"].includes(inbound.streamSettings.security || "") &&
      ["raw", "tcp"].includes(network)
    ) {
      return "xtls-rprx-vision";
    }
  }

  return "";
};

export function getVlessFlowFromDbInbound(
  inbound: ConfigProfileInboundEntity,
): "xtls-rprx-vision" | "" {
  const network = transport(inbound.rawInbound, inbound.network);
  if (inbound.type !== "vless" || withoutVision.has(network)) return "";
  if (inbound.rawInbound && hasVlessSettingsWithFlow(inbound.rawInbound)) {
    return inbound.rawInbound.settings.flow === "xtls-rprx-vision" ? "xtls-rprx-vision" : "";
  }

  if (
    (network === "tcp" || network === "raw") &&
    (inbound.security === "reality" || inbound.security === "tls")
  ) {
    return "xtls-rprx-vision";
  }

  return "";
}
