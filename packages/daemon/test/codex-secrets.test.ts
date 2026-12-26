// @module-tag contract
// Which values of an MCP server's configuration are credentials (docs/spec.md "Config dialogs", Codex). Every value here is made up.
import { expect, it } from "vitest";
import { reachOf, secretsOf, type Place, type Reach, VALUE_MAX } from "../src/codex-secrets.ts";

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
  // Nor a host name or an address without a credential in it.
  ["env", "AUTH_HOST", "api.example.com", "own"],
  ["env", "COOKIE_DOMAIN", "example.com:8443", "own"],
  ["env", "AUTH_URL", "https://login.example.com/realms/acme", "own"],
  ["env", "AUTH_URL", "https://login.example.com/?id=canary-1", "everywhere"],
  ["env", "HOOK_SECRET", "https://hooks.example.com/T0/Zx81kQm47TpW", "everywhere"],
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

const TOKEN = "ntn_4839201Canary8Kq2Lm9Xz7Rt5";
it.each<[string, object, string]>([
  ["JSON in a variable", { env: { OPENAPI_MCP_HEADERS: JSON.stringify({ Authorization: `Bearer ${TOKEN}`, "Notion-Version": "2022-06-28" }) } }, TOKEN],
  ["JSON deeper, a weak value", { args: ["--config", JSON.stringify({ a: [{ exaApiKey: "team-canary" }] })] }, "team-canary"],
  ["a header without a space", { args: ["--header", "X-Api-Key:team-canary"] }, "team-canary"],
  ["a header with a scheme", { args: ["--header", "Authorization: Bearer team-canary"] }, "team-canary"],
  ["quotes in a script", { args: ["-c", `export TOKEN="team-canary"; run`] }, "team-canary"],
  ["quotes, without a name that says it", { args: ["-c", `run '${TOKEN}'`] }, TOKEN],
  ["a flag with a variable", { args: ["--env=GH_TOKEN=team-canary"] }, "team-canary"],
  ["an address with several hosts", { env: { MONGODB_URI: "mongodb://app:canary-pw@h1:27017,h2:27017/db" } }, "canary-pw"],
  ["a DSN of Go", { env: { DB_DSN: "app:canary-pw@tcp(h:3306)/db" } }, "canary-pw"],
  ["user:password", { env: { BASIC_AUTH: "app:canary-pw" } }, "canary-pw"],
])("finds the credential in %s", (_name, entry, secret) => {
  expect(secretsOf(entry).everywhere).toContain(secret);
});

it("does not look into a very long value", () => {
  const value = (size: number) => secretsOf({ env: { X: `API_KEY=team-canary ${"x ".repeat(size / 2)}` } }).everywhere;
  expect(value(VALUE_MAX - 100)).toContain("team-canary");
  expect(value(VALUE_MAX)).toEqual([]);
});

it.each(["a", "a=", "a:", "a1.", "a-", '"', "'a", "{", "[", '{"a":', "a@", "a:b@", "a://", "a://b:c@", ",", "-", "/", "\\", " ", "Bearer "])("a value of 300 KB of %j costs nothing", (part) => {
  const value = part.repeat(300_000 / part.length);
  // Also right below the size that is looked into.
  const t = performance.now();
  for (const v of [value, value.slice(0, VALUE_MAX), `${value.slice(0, VALUE_MAX - 1)};`]) secretsOf({ env: { API_KEY: v, X: v }, args: [v], http_headers: { X: v }, url: v });
  expect(performance.now() - t).toBeLessThan(1000);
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
