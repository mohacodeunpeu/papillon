import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import postgres from "postgres";
import { IllegalTransitionError } from "../state-machine";
import { SarvamFailure } from "../sarvam/errors";
import { EngineError } from "../engine/engine";
import { databaseUrl, PostgresStore } from "./postgres-store";
import { SqliteStore } from "./sqlite-store";
import type { ServerStore } from "../engine/store";

const COOKIE = "papillon_sid";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const globals = globalThis as typeof globalThis & { papillonStore?: ServerStore };

/** Serverless disks are wiped between requests, so without a database receipts would silently disappear. */
export const canStore = () => !process.env.VERCEL || databaseUrl(process.env) !== null;

function openStore(): ServerStore {
  if (!canStore()) throw new SarvamFailure("not_configured", "no database address");
  const url = databaseUrl(process.env);
  if (!url) return new SqliteStore(process.env.PAPILLON_DB_PATH || ".data/papillon.db");
  // Supabase's transaction pooler does not support prepared statements.
  const sql = postgres(url, { prepare: false, max: 3, idle_timeout: 20, connect_timeout: 10, onnotice: () => {} });
  return new PostgresStore((text, params = []) => sql.unsafe(text, params as string[]));
}

export function getStore(): ServerStore {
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

/** The address the visitor is using, which is also where their cookie works. */
export function siteOf(request: Request): string {
  const url = new URL(request.url);
  const protocol = request.headers.get("x-forwarded-proto")?.split(",")[0] ?? url.protocol.slice(0, -1);
  return `${protocol}://${request.headers.get("host") ?? url.host}/`;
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

/** A safe message for the browser. Details go to the server log. */
export function describeFailure(error: unknown): { status: number; body: { error: string; code: string } } {
  if (error instanceof SarvamFailure) {
    console.error(`[sarvam] ${error.code} ${error.internal}`);
    return { status: error.httpStatus, body: { error: error.message, code: error.code } };
  }
  if (error instanceof EngineError) {
    return { status: error.httpStatus, body: { error: error.message, code: "engine" } };
  }
  if (error instanceof IllegalTransitionError) {
    return { status: 409, body: { error: "That step is not available now.", code: "engine" } };
  }
  console.error("[papillon]", error instanceof Error ? error.stack : "unknown error");
  return { status: 500, body: { error: "Something broke on our side. Try again.", code: "internal" } };
}

export async function respond(handler: () => Promise<Response>): Promise<Response> {
  try {
    return await handler();
  } catch (error) {
    const { status, body } = describeFailure(error);
    return NextResponse.json(body, { status });
  }
}
