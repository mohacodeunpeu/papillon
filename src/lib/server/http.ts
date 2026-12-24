import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import postgres from "postgres";
import { IllegalTransitionError } from "../state-machine";
import { SarvamFailure } from "../sarvam/errors";
import { EngineError } from "./engine";
import { PostgresStore } from "./postgres-store";
import { SqliteStore } from "./sqlite-store";
import type { Store } from "./store";

const COOKIE = "papillon_sid";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const globals = globalThis as typeof globalThis & { papillonStore?: Store };

function openStore(): Store {
  const url = process.env.DATABASE_URL?.trim();
  if (!url) {
    // Serverless disks are wiped between requests, so receipts would silently disappear.
    if (process.env.VERCEL) throw new Error("DATABASE_URL is required on Vercel");
    return new SqliteStore(process.env.PAPILLON_DB_PATH || ".data/papillon.db");
  }
  // Supabase's transaction pooler does not support prepared statements.
  const sql = postgres(url, { prepare: false, max: 3, idle_timeout: 20, connect_timeout: 10 });
  return new PostgresStore((text, params = []) => sql.unsafe(text, params as string[]));
}

export function getStore(): Store {
  globals.papillonStore ??= openStore();
  return globals.papillonStore;
}

/** An unguessable cookie is the only identity. There are no accounts. */
export async function sessionFor(request: Request): Promise<string> {
  const jar = await cookies();
  const existing = jar.get(COOKIE)?.value;
  if (existing && UUID.test(existing)) return existing;
  const id = crypto.randomUUID();
  const protocol = request.headers.get("x-forwarded-proto") ?? new URL(request.url).protocol;
  jar.set(COOKIE, id, {
    httpOnly: true,
    sameSite: "lax",
    secure: protocol.startsWith("https"),
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
  return id;
}

export async function readJson(request: Request): Promise<unknown> {
  const body = await request.text();
  if (body.length > 20_000) throw new EngineError("That is too long.", 413);
  try {
    return JSON.parse(body) as unknown;
  } catch {
    throw new EngineError("The request was not valid JSON.", 400);
  }
}

/** Turns every failure into a safe message. Details go to the server log, never to the browser. */
export async function respond(handler: () => Promise<Response>): Promise<Response> {
  try {
    return await handler();
  } catch (error) {
    if (error instanceof SarvamFailure) {
      console.error(`[sarvam] ${error.code} ${error.internal}`);
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.httpStatus });
    }
    if (error instanceof EngineError) {
      return NextResponse.json({ error: error.message, code: "engine" }, { status: error.httpStatus });
    }
    if (error instanceof IllegalTransitionError) {
      return NextResponse.json({ error: "That step is not available now.", code: "engine" }, { status: 409 });
    }
    console.error("[papillon]", error instanceof Error ? error.stack : "unknown error");
    return NextResponse.json({ error: "Something broke on our side. Try again.", code: "internal" }, { status: 500 });
  }
}
