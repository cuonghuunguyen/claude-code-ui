// @module-tag contract
// Which values of an MCP server's configuration are credentials (docs/spec.md "Config dialogs", Codex). Every value here is made up.
import { expect, it } from "vitest";
import { reachOf, secretsOf, type Place, type Reach } from "../src/codex-secrets.ts";

it.each<[Place, string, string, Reach]>([
  // The name says it.
  ["env", "DB_PASS", "canaryPass1234", "everywhere"],
  ["env", "PASSPHRASE", "correct horse battery", "everywhere"],
  ["env", "MYSQL_PWD", "canary-pass", "everywhere"],
  ["env", "GITHUB_PAT", "abcd-efgh", "everywhere"],
  ["env", "PGPASSWORD", "canary-pass", "everywhere"],
  ["env", "SENTRY_DSN", "https://canary@example.com/1", "everywhere"],
  ["env", "apiKey", "canary-pass", "everywhere"],
  ["env", "OPENAI_APIKEY", "canary-pass", "everywhere"],
  ["arg", "--pass", "canary-pass", "everywhere"],
  ["arg", "--pat", "canary-pass", "everywhere"],
  ["header", "Authorization", "Bearer canary-pass", "everywhere"],
  ["env", "API_KEY", "q7x2", "own"],
  // A plain word is never hidden in other texts, also under such a name.
  ["env", "API_KEY", "production", "own"],
  ["env", "SSL_KEY", "/etc/ssl/private/server.pem", "own"],
  ["env", "PWD", "/work/proj", "own"],
  // A part of a name is not the name.
  ["env", "GIT_AUTHOR_NAME", "Alice Anderson", "own"],
  ["env", "KEYCLOAK_URL", "https://login.example.com/realms/acme", "own"],
  ["env", "MONKEY", "bananas-and-more", "own"],
  ["env", "MAX_TOKENS", "20000000", "own"],
  // An ordinary name: the value says it.
  ["env", "ACME", "Zx81kQm47TpW", "everywhere"],
  ["env", "ACME", "3b241101-e2bb-4255-8caf-4136c566a962", "everywhere"],
  ["arg", "", "abcdef0123456789abcdef", "everywhere"],
  ["env", "MODEL", "claude-sonnet-4-5-20250929", "own"],
  ["env", "AWS_REGION", "eu-central-1", "own"],
  ["header", "X-Org", "canaryOrg36", "everywhere"],
  ["query", "k", "x7k9q2m4", "everywhere"],
  ["query", "", "canaryQuery33", "everywhere"],
  ["header", "X-Env", "production", "own"],
  ["header", "X-Version", "2024-11-05", "own"],
  ["header", "Accept", "application/json, text/event-stream", "own"],
  ["query", "features", "database", "own"],
  // Without a hint a short number or a word says nothing.
  ["query", "v", "1", "none"],
  ["arg", "", "server", "none"],
  ["env", "PORT", "80", "none"],
  ["env", "NODE_ENV", "production", "none"],
  ["arg", "", "", "none"],
])("%s %s=%s: %s", (place, name, value, reach) => {
  expect(reachOf(place, name, value)).toBe(reach);
});

it("finds the credentials inside of a value", () => {
  const { everywhere, own } = secretsOf(
    {
      env: { DATABASE_URL: "postgres://app:canaryPw%2F12@db.example.com/shop?sslpassword=canary-ssl", ODBC: "Server=db;Pwd=canary-pwd" },
      args: ["-y", "--api-key=canary-arg", "--token", "canary-next", "-e", "GH_TOKEN=canary-inner"],
      url: "https://bob:canary-user@mcp.example.com/mcp?features=database&key=canary-query&v=1",
      http_headers: { Authorization: "Bearer canary-header" },
      env_http_headers: { "X-Api-Key": "FROM_ENV" },
      bearer_token_env_var: "BEARER",
      env_vars: ["AUTH_TOKEN", { name: "LANG" }],
    },
    { FROM_ENV: "canary-env-header", BEARER: "canary-bearer", AUTH_TOKEN: "canary-env-var", LANG: "en_US.UTF-8" },
  );
  for (const v of ["canaryPw%2F12", "canaryPw/12", "canary-ssl", "canary-pwd", "canary-arg", "canary-next", "canary-inner", "canary-user", "canary-query", "canary-header", "canary-env-header", "canary-bearer", "canary-env-var"]) expect.soft(everywhere, v).toContain(v);
  for (const v of ["database", "en_US.UTF-8", "Bearer", "-y"]) expect.soft(everywhere, v).not.toContain(v);
  expect(own).toEqual(expect.arrayContaining(["database", ...everywhere]));
  expect(own).not.toContain("1");
});
