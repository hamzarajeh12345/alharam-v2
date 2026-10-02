import { defineRailway, postgres, preserve, project, service, volume } from "railway/iac";

export default defineRailway(() => {
  const Postgres = postgres("Postgres", { region: "sfo" });
  Postgres.networking = { privateNetworkEndpoint: "postgres" };
  const postgresVolume = volume("postgres-volume", { alerts: { usage: { "100": {}, "80": {}, "95": {} } }, allowOnlineResize: true, region: "sfo", sizeMB: 500 });
  const shahmWeb = service("shahm-web", {
    replicas: { "sfo": 1 },
    env: { ADMIN_KEY: preserve(), DATABASE_URL: preserve(), GREEN_API_INSTANCE_ID: preserve(), GREEN_API_TOKEN: preserve(), GREEN_API_URL: preserve(), GREEN_API_WEBHOOK_TOKEN: preserve(), PORTAL_MODE: preserve() },
  });
  const captainDashboard = service("captain-dashboard", {
    start: "pnpm --filter @workspace/api-server run start",
    replicas: { "sfo": 1 },
    env: {
      DATABASE_URL: preserve(),
      GREEN_API_INSTANCE_ID: preserve(),
      GREEN_API_TOKEN: preserve(),
      GREEN_API_URL: preserve(),
      GREEN_API_WEBHOOK_TOKEN: preserve(),
      PORTAL_MODE: preserve(),
    },
  });
  const wonderfulTrust = service("wonderful-trust", {
    replicas: { "sfo": 1 },
  });

  return project("shahm-passenger", {
    resources: [shahmWeb, captainDashboard, Postgres, wonderfulTrust, postgresVolume],
  });
});
