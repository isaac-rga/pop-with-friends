export function syntheticDescription(kind) {
  const offer = kind === "offer";
  const address = (offer ? [192, 0, 2, 1] : [198, 51, 100, 1]).join(".");
  const candidate = [
    "candidate:" + (offer ? 1 : 2), 1, "UDP", 1, address, 9, "typ", offer ? "host" : "srflx"
  ].join(" ");
  return [
    "v=0",
    "m=application 9 UDP/DTLS/SCTP webrtc-datachannel",
    ["a", candidate].join("="),
    ""
  ].join("\r\n");
}
