import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

process.env.ML_MODEL_PATH = "__no_model_in_tests__.json";
process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";

const { app } = await import("../src/app.js");
const { openApiDocument } = await import("../src/docs/openapi.js");

const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src");
const METHODS = ["get", "post", "put", "patch", "delete"];

/** Every route the code defines, as "METHOD /path/{param}", read from app.js and src/routes/*.js. */
const routesInCode = () => {
  const appSrc = fs.readFileSync(path.join(SRC, "app.js"), "utf8");
  const fileOf = Object.fromEntries([...appSrc.matchAll(/import (\w+) from "\.\/routes\/([\w.-]+)"/g)].map((m) => [m[1], m[2]]));
  const toOpenApi = (p) => p.replace(/:(\w+)/g, "{$1}");
  const join = (prefix, p) => (p === "/" ? prefix : prefix + p);
  const out = new Set();

  // app-level routes: app.get("/x", ...) or app.get(["/a", "/b"], ...)
  for (const m of appSrc.matchAll(/app\.(get|post|put|patch|delete)\(\s*(\[[^\]]*\]|"[^"]+")/g)) {
    for (const p of m[2].match(/"([^"]+)"/g).map((s) => s.slice(1, -1))) out.add(`${m[1].toUpperCase()} ${p}`);
  }
  // mounted routers: app.use("/api/v1/x", xRouter)
  for (const [, prefix, routerVar] of appSrc.matchAll(/app\.use\(\s*"([^"]+)",\s*(\w+)\s*\)/g)) {
    const file = fileOf[routerVar];
    assert.ok(file, `router ${routerVar} has an import`);
    const src = fs.readFileSync(path.join(SRC, "routes", file), "utf8");
    for (const m of src.matchAll(/\w+Router\.(get|post|put|patch|delete)\(\s*"([^"]+)"/g)) {
      out.add(`${m[1].toUpperCase()} ${toOpenApi(join(prefix, m[2]))}`);
    }
    for (const m of src.matchAll(/\.route\(\s*"([^"]+)"\s*\)([\s\S]*?);/g)) {
      for (const mm of m[2].matchAll(/\.(get|post|put|patch|delete)\(/g)) {
        out.add(`${mm[1].toUpperCase()} ${toOpenApi(join(prefix, m[1]))}`);
      }
    }
  }
  return out;
};

const operationsInSpec = () => {
  const out = new Map();
  for (const [p, item] of Object.entries(openApiDocument.paths)) {
    for (const method of METHODS) if (item[method]) out.set(`${method.toUpperCase()} ${p}`, item[method]);
  }
  return out;
};

describe("OpenAPI document", () => {
  it("is OpenAPI 3.1 and points at the production server", () => {
    assert.equal(openApiDocument.openapi, "3.1.0");
    assert.equal(openApiDocument.servers[0].url, "https://alumni-connect-i8ux.onrender.com");
    assert.ok(openApiDocument.components.securitySchemes.bearerAuth);
  });

  it("describes exactly the routes the server defines", () => {
    const code = routesInCode();
    const spec = new Set(operationsInSpec().keys());
    const missingFromSpec = [...code].filter((r) => !spec.has(r));
    const notInCode = [...spec].filter((r) => !code.has(r));
    assert.deepEqual(missingFromSpec, [], "routes in the code but not in openapi.js");
    assert.deepEqual(notInCode, [], "operations in openapi.js but not in the code");
    assert.ok(code.size >= 55, `found ${code.size} routes`);
  });

  it("has no broken $ref and declares every path parameter", () => {
    const text = JSON.stringify(openApiDocument);
    for (const [, kind, name] of text.matchAll(/"#\/components\/(\w+)\/(\w+)"/g)) {
      assert.ok(openApiDocument.components[kind]?.[name], `missing #/components/${kind}/${name}`);
    }
    for (const [key, operation] of operationsInSpec()) {
      const declared = (operation.parameters || []).filter((p) => p.in === "path").map((p) => p.name).sort();
      const inPath = [...key.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
      assert.deepEqual(declared, inPath, `${key} path parameters`);
      assert.ok(Object.keys(operation.responses).length > 0, `${key} has responses`);
    }
  });

  describe("served by the API", () => {
    let server;
    let baseUrl;
    before(async () => {
      await new Promise((resolve) => {
        server = http.createServer(app).listen(0, () => {
          baseUrl = `http://127.0.0.1:${server.address().port}`;
          resolve();
        });
      });
    });
    after(async () => server && new Promise((resolve) => server.close(resolve)));

    it("GET /api/v1/openapi.json and /openapi.json return the document", async () => {
      for (const p of ["/api/v1/openapi.json", "/openapi.json"]) {
        const res = await fetch(baseUrl + p);
        assert.equal(res.status, 200, p);
        assert.match(res.headers.get("content-type"), /application\/json/);
        const doc = await res.json();
        assert.equal(doc.openapi, "3.1.0");
        assert.deepEqual(Object.keys(doc.paths), Object.keys(openApiDocument.paths));
      }
    });

    it("every operation that requires a session refuses requests without one (401)", async () => {
      const id = "64b000000000000000000001";
      const secured = [...operationsInSpec()].filter(
        ([, operation]) => operation.security?.length === 1 && operation.security[0].bearerAuth
      );
      assert.ok(secured.length >= 30, `found ${secured.length} secured operations`);
      for (const [key] of secured) {
        const [method, p] = key.split(" ");
        const res = await fetch(baseUrl + p.replace(/\{\w+\}/g, id), {
          method,
          headers: { "Content-Type": "application/json" },
          body: method === "GET" || method === "DELETE" ? undefined : "{}",
        });
        assert.equal(res.status, 401, `${key} without a session`);
        assert.equal((await res.json()).success, false);
      }
    });
  });
});
