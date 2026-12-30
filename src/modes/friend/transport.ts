import { BroadcastChannelTransport } from './broadcastTransport';
import type { OpenRoomSummary, RoomTransport } from './protocol';
import { isSupabaseConfigured, SupabaseRealtimeTransport } from './supabaseTransport';
import { WsRelayTransport } from './wsRelayTransport';

/**
 * Create the best available RoomTransport automatically:
 * 1. Supabase Realtime when VITE_SUPABASE_URL + VITE_SUPABASE_ANON_KEY are configured
 * 2. Local / LAN WebSocket relay (`/ws/rooms`, built into `npm run dev` & `npm run relay`)
 * 3. BroadcastChannel cross-tab fallback for pure static builds without a backend
 */
export function createAutoTransport(): RoomTransport {
  if (isSupabaseConfigured()) {
    return new SupabaseRealtimeTransport();
  }
  return new WsRelayTransport();
}

export function createFallbackBroadcastTransport(): RoomTransport {
  return new BroadcastChannelTransport();
}

/**
 * Query open rooms currently waiting on the local network relay (non-fatal if offline).
 */
export async function probeOpenLanRooms(): Promise<OpenRoomSummary[]> {
  if (isSupabaseConfigured()) return [];
  const relay = new WsRelayTransport();
  try {
    return await relay.listOpenRooms();
  } finally {
    relay.leave();
  }
}
