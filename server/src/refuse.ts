import { CLOSE_REFUSED, type RoomError, type ServerMessage } from "../../src/features/multiplayer/protocol";

export function sendMessage(socket: WebSocket, message: ServerMessage): void {
  socket.send(JSON.stringify(message));
}

/** Tell the client why, then close for good. */
export function dismiss(socket: WebSocket, error: RoomError): void {
  sendMessage(socket, { type: "error", error });
  socket.close(CLOSE_REFUSED, error);
}

/**
 * Refuse a WebSocket. Browsers hide the status of a failed upgrade, so the
 * connection is accepted just long enough to say what is wrong.
 */
export function refuseSocket(error: RoomError): Response {
  const { 0: client, 1: server } = new WebSocketPair();
  server.accept();
  dismiss(server, error);
  return new Response(null, { status: 101, webSocket: client });
}
