import express from "express";

export function createApp({
  checkDatabase,
}: {
  checkDatabase: () => Promise<boolean>;
}) {
  const app = express();
  app.disable("x-powered-by");
  app.get("/api/v1/health", async (_request, response) => {
    const healthy = await checkDatabase().catch(() => false);
    response.set("Cache-Control", "no-store");
    response.status(healthy ? 200 : 503).json({
      status: healthy ? "ok" : "unavailable",
      db: healthy ? "ok" : "unavailable",
    });
  });
  return app;
}
