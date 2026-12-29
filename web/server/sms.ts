/** Sends through GatewayAPI's Messaging API, https://gatewayapi.com/docs/message/overview/ */
export function smsSender(token: string, url: string) {
  return (phone: string, message: string) => {
    if (!token) return;
    void fetch(`${url}/mobile/single`, {
      method: "POST",
      headers: { Authorization: `Token ${token}`, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ sender: "BarberZone", recipient: Number(phone.slice(1)), message }),
      signal: AbortSignal.timeout(15_000),
    })
      .then(async (r) => {
        if (!r.ok) console.error(`An SMS was refused: ${r.status} ${await r.text()}`);
      })
      .catch((e: unknown) => console.error("An SMS could not be sent", e));
  };
}
