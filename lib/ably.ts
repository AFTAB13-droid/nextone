import Ably from "ably";

let ablyRest: Ably.Rest | null = null;

export function getAblyRest(): Ably.Rest | null {
  const key = process.env.ABLY_API_KEY;
  if (!key) return null;
  if (!ablyRest) {
    ablyRest = new Ably.Rest({ key });
  }
  return ablyRest;
}

/**
 * Non-blocking real-time publish. If Ably is not configured or hits free-tier limits,
 * this silently returns without failing the API request (client auto-fallback handles sync).
 */
export async function publishChatEvent(
  channelName: string,
  eventName: string,
  data: unknown
): Promise<void> {
  try {
    const client = getAblyRest();
    if (!client) return;
    const channel = client.channels.get(channelName);
    await channel.publish(eventName, data);
  } catch (err) {
    console.warn(`[Ably Fallback] Failed to publish ${eventName} to ${channelName}:`, err);
  }
}

export async function publishToUsers(
  userIds: string[],
  eventName: string,
  data: unknown
): Promise<void> {
  const unique = Array.from(new Set(userIds.filter(Boolean)));
  await Promise.all(
    unique.map((uid) => publishChatEvent(`user:${uid}`, eventName, data))
  );
}
