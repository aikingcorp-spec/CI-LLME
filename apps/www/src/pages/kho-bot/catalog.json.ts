import catalog from "@rakazo/core/bot-template-catalog.json" with { type: "json" };
import type { APIRoute } from "astro";

export const GET: APIRoute = () => Response.json(catalog);
