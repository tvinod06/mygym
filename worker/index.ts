export default {
  async fetch(request: Request, _env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === '/api/health') {
      console.log(
        JSON.stringify({
          message: 'health check',
          method: request.method,
          path: url.pathname,
          timestamp: new Date().toISOString(),
        }),
      );
      return Response.json({
        ok: true,
        app: 'mygym-tv',
        runtime: 'cloudflare-workers',
        timestamp: new Date().toISOString(),
      });
    }

    if (url.pathname.startsWith('/api/')) {
      return Response.json(
        { error: 'Not found', path: url.pathname },
        { status: 404 },
      );
    }

    return new Response(null, { status: 404 });
  },
} satisfies ExportedHandler<Env>;
