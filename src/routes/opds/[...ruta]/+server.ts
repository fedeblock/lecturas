import { atenderOpds } from '$lib/server/opds/http';
import type { RequestHandler } from './$types';
export const GET: RequestHandler = atenderOpds;
export const HEAD: RequestHandler = atenderOpds;
