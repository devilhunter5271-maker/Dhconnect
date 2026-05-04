import { useEffect, useRef, useState } from "react";

export type SignalingMessage = {
  type: string;
  payload: any;
};

export function useSignaling(onMessage: (msg: SignalingMessage) => void) {
  const ws = useRef<WebSocket | null>(null);
  const [isConnected, setIsConnected] = useState(false);

  useEffect(() => {
    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const host = window.location.host;
    const socket = new WebSocket(`${protocol}//${host}`);

    socket.onopen = () => {
      setIsConnected(true);
    };

    socket.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        onMessage(msg);
      } catch (e) {
        console.error("Signaling error:", e);
      }
    };

    socket.onclose = () => {
      setIsConnected(false);
    };

    ws.current = socket;

    return () => {
      socket.close();
    };
  }, []);

  const send = (type: string, payload: any) => {
    if (ws.current && ws.current.readyState === WebSocket.OPEN) {
      ws.current.send(JSON.stringify({ type, payload }));
    }
  };

  return { send, isConnected };
}
