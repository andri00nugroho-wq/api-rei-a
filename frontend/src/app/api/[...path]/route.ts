import { NextRequest, NextResponse } from "next/server";

const getBackendUrl = () =>
  (process.env.BACKEND_URL || "http://127.0.0.1:8000").replace(/\/+$/, "");

async function proxyRequest(
  req: NextRequest,
  context: { params: Promise<{ path: string[] }> }
) {
  const { path } = await context.params;
  const targetUrl = new URL(
    `/api/${path.join("/")}${req.nextUrl.search}`,
    getBackendUrl()
  ).toString();

  const headers = new Headers();
  const forwardHeaders = ["content-type", "x-api-key", "authorization", "accept", "cookie"];
  for (const h of forwardHeaders) {
    const val = req.headers.get(h);
    if (val) headers.set(h, val);
  }

  const hasBody = !["GET", "HEAD"].includes(req.method);
  const body = hasBody ? await req.arrayBuffer() : undefined;

  try {
    const upstream = await fetch(targetUrl, {
      method: req.method,
      headers,
      body,
      cache: "no-store",
    });

    if (upstream.status === 204) {
      const res204 = new NextResponse(null, { status: 204 });
      const setCookies = upstream.headers.getSetCookie?.() ?? [];
      for (const sc of setCookies) {
        res204.headers.append("set-cookie", sc);
      }
      return res204;
    }

    const resHeaders = new Headers();
    const contentType = upstream.headers.get("content-type");
    if (contentType) resHeaders.set("content-type", contentType);
    const setCookies = upstream.headers.getSetCookie?.() ?? [];
    for (const sc of setCookies) {
      resHeaders.append("set-cookie", sc);
    }

    const data = await upstream.arrayBuffer();
    return new NextResponse(data, {
      status: upstream.status,
      headers: resHeaders,
    });
  } catch (err) {
    return NextResponse.json(
      {
        detail: `Backend tidak dapat dijangkau (${targetUrl}): ${
          err instanceof Error ? err.message : "Unknown error"
        }`,
      },
      { status: 502 }
    );
  }
}

export const dynamic = "force-dynamic";

export const GET = proxyRequest;
export const POST = proxyRequest;
export const PUT = proxyRequest;
export const PATCH = proxyRequest;
export const DELETE = proxyRequest;
