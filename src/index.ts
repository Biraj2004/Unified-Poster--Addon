import { WorkerEntrypoint } from "cloudflare:workers";
import { routeRequest } from "./app.ts";

export class ArtworkCacheTier extends WorkerEntrypoint<Env> {
  override async fetch(request: Request): Promise<Response> {
    return routeRequest(request, this.env as unknown as Record<string, unknown>, this.ctx);
  }
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    return routeRequest(request, env as unknown as Record<string, unknown>, ctx);
  },
} satisfies ExportedHandler<Env>;
