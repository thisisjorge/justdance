import { EventEmitter } from "events";

export const dynamic = "force-dynamic";

interface DemoMotionPacket {
  roomCode: string;
  playerId: string;
  x: number;
  y: number;
  z: number;
  ts: number;
  seq: number;
}

const globalForDemo = globalThis as unknown as {
  __justPartyDemoBus?: EventEmitter;
};

function getDemoBus(): EventEmitter {
  if (!globalForDemo.__justPartyDemoBus) {
    const bus = new EventEmitter();
    bus.setMaxListeners(100);
    globalForDemo.__justPartyDemoBus = bus;
  }
  return globalForDemo.__justPartyDemoBus;
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as Partial<DemoMotionPacket>;
    const roomCode = (body.roomCode || "DEMO1").toUpperCase();
    if (!body.playerId) {
      return Response.json(
        { error: "playerId obrigatório" },
        { status: 400 }
      );
    }

    const packet: DemoMotionPacket = {
      roomCode,
      playerId: body.playerId,
      x: Number(body.x ?? 0),
      y: Number(body.y ?? 0),
      z: Number(body.z ?? 0),
      ts: Number(body.ts ?? Date.now()),
      seq: Number(body.seq ?? 0),
    };

    getDemoBus().emit(`motion:${roomCode}`, packet);
    return Response.json({ ok: true });
  } catch {
    return Response.json({ error: "Payload inválido" }, { status: 400 });
  }
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const roomCode = (searchParams.get("room") || "DEMO1").toUpperCase();
  const bus = getDemoBus();
  const eventName = `motion:${roomCode}`;
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode(": connected\n\n"));

      const onMotion = (packet: DemoMotionPacket) => {
        try {
          controller.enqueue(
            encoder.encode(`data: ${JSON.stringify(packet)}\n\n`)
          );
        } catch {
          // stream already closed
        }
      };

      bus.on(eventName, onMotion);

      const keepAlive = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(": ping\n\n"));
        } catch {
          clearInterval(keepAlive);
        }
      }, 15000);

      req.signal.addEventListener("abort", () => {
        clearInterval(keepAlive);
        bus.off(eventName, onMotion);
        try {
          controller.close();
        } catch {
          // ignore
        }
      });
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
