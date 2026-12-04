import { NextResponse } from "next/server";
import { AccessToken } from "livekit-server-sdk";
import type { PlayerRole } from "@/lib/dance-engine/types";

interface TokenRequestBody {
  roomCode?: string;
  identity?: string;
  name?: string;
  role?: PlayerRole;
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as TokenRequestBody;
    const roomCode = (body.roomCode || "DEFAULT").toUpperCase();
    const identity = body.identity || `user-${Date.now()}`;
    const name = body.name || "Dançarino";
    const role: PlayerRole = body.role || "spectator";

    const apiKey = process.env.LIVEKIT_API_KEY;
    const apiSecret = process.env.LIVEKIT_API_SECRET;
    const livekitUrl = process.env.NEXT_PUBLIC_LIVEKIT_URL;

    if (
      !apiKey ||
      !apiSecret ||
      !livekitUrl ||
      apiKey.includes("your-livekit") ||
      livekitUrl.includes("your-project")
    ) {
      return NextResponse.json({
        demoMode: true,
        token: null,
        url: null,
        message:
          "LiveKit não configurado no .env.local. Usando preview de webcam local.",
      });
    }

    const token = new AccessToken(apiKey, apiSecret, {
      identity,
      name,
      ttl: "4h",
    });

    token.addGrant({
      roomJoin: true,
      room: `justparty-${roomCode}`,
      canPublish: role === "webcam",
      canSubscribe: true,
      canPublishData: true,
    });

    const jwt = await token.toJwt();

    return NextResponse.json({
      demoMode: false,
      token: jwt,
      url: livekitUrl,
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Erro ao gerar token LiveKit",
      },
      { status: 500 }
    );
  }
}
