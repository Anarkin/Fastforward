import { brand } from '../../src/lib/shared/brand.ts';

const base64Sample = Buffer.from(
  `${brand.name} HTTP playground payload!`,
  'utf8',
).toString('base64');

export const sampleHttp = `# ==============================================================================
# Comprehensive .http / REST Client Manual Test Suite
# ==============================================================================
# Live public targets used in this file (no signup or API keys required):
#   1. https://httpbun.com                      - Modern HTTP echo, auth, status, redirects, cookies, delays
#   2. https://httpbin.org                      - Compression (gzip/br/deflate), XML/HTML, PNG/SVG/WebP, streams, bytes
#   3. https://dummyjson.com                    - Realistic REST CRUD, pagination, search, and live JWT auth
#   4. https://countries.trevorblades.com       - Live public GraphQL endpoint
#
# Open any request below in the HTTP tool by placing the cursor anywhere inside
# its ### block in the Editor and pressing Alt+Enter.
# ==============================================================================

@echoBase = https://httpbun.com
@binBase = https://httpbin.org
@dummyBase = https://dummyjson.com
@graphqlUrl = https://countries.trevorblades.com/graphql

@apiVersion = v1
@echoApi = {{echoBase}}/anything/{{apiVersion}}
@demoUser = demo
@demoPassword = secret
@basicBase64 = ZGVtbzpzZWNyZXQ=
@bearerToken = live-demo-token-2026
@apiKey = ak_test_998877665544332211
@defaultLimit = 5
@productId = 7
@countryCode = HU
@clientAgent = ${brand.name}-HTTP-Playground/1.0


# ==============================================================================
# SECTION 1: CORE HTTP METHODS & REQUEST-LINE VARIANTS
# ==============================================================================

### 1.1 Standard GET request
GET {{echoBase}}/get
Accept: application/json
User-Agent: {{clientAgent}}

### 1.2 Standard POST with explicit HTTP/1.1 version
POST {{echoApi}}/orders HTTP/1.1
Content-Type: application/json
Accept: application/json

{
  "orderId": "ORD-1001",
  "currency": "EUR",
  "items": [
    { "sku": "KB-ISO-PRO", "qty": 2, "unitPrice": 49.5 }
  ]
}

### 1.3 PUT (full resource replacement)
PUT {{dummyBase}}/products/{{productId}}
Content-Type: application/json

{
  "title": "Updated Mechanical Keyboard (ISO)",
  "price": 139,
  "stock": 42
}

### 1.4 PATCH (partial resource update)
PATCH {{dummyBase}}/products/{{productId}}
Content-Type: application/json

{
  "price": 119
}

### 1.5 DELETE request
DELETE {{dummyBase}}/products/{{productId}}
Accept: application/json

### 1.6 HEAD request (response headers only, empty body)
HEAD {{echoBase}}/get
Accept: */*

### 1.7 OPTIONS request (CORS preflight simulation)
OPTIONS {{echoApi}}/orders
Origin: https://app.example.com
Access-Control-Request-Method: POST
Access-Control-Request-Headers: content-type, authorization, x-request-id

### 1.8 Implicit GET (no HTTP method specified)
{{dummyBase}}/test

### 1.9 Origin-form path with explicit Host header (RFC 9112 wire style)
GET /anything/origin-form?mode=wire HTTP/1.1
Host: httpbun.com
Accept: application/json


# ==============================================================================
# SECTION 2: URLS, PATH PARAMS & QUERY PARAMETERS
# ==============================================================================

### 2.1 Single-line query parameters with variable interpolation
GET {{dummyBase}}/products/search?q=phone&limit={{defaultLimit}}&skip=0&select=id,title,price,rating
Accept: application/json

### 2.2 Multiline query continuation (? and & on indented lines)
GET {{echoApi}}/search
    ?q=${brand.slug}+desktop+tools
    &category=developer-tools
    &sort=updated_desc
    &page=1
    &pageSize={{defaultLimit}}
    &includeArchived=false
Accept: application/json

### 2.3 Repeated query keys, empty values, flags, and URL-encoded Unicode
GET {{echoBase}}/get
    ?tag=http
    &tag=rest
    &tag=desktop
    &emptyValue=
    &flagOnly
    &city=Z%C3%BCrich
    &greeting=Hell%C3%B3%20Vil%C3%A1g%21
    &filter=price%3E%3D100%26currency%3DEUR
Accept: application/json

### 2.4 Deep path segments with interpolated variables and special characters
GET {{echoBase}}/anything/orgs/acme-corp/projects/{{apiVersion}}/items/{{productId}}/audit-log
Accept: application/json

### 2.5 Larger paginated JSON list (response scrolling & search)
GET {{dummyBase}}/products?limit=50&skip=0
Accept: application/json


# ==============================================================================
# SECTION 3: HEADERS & CONTENT NEGOTIATION
# ==============================================================================

### 3.1 Custom headers, correlation IDs, and colons inside header values
GET {{echoBase}}/headers
Accept: application/json
User-Agent: {{clientAgent}}
X-Api-Key: {{apiKey}}
X-Correlation-Id: corr-2026-0001
X-Upstream-Target: https://internal.example.local:8443/v1/resource
X-Empty-Optional:
Cache-Control: no-cache, no-store, must-revalidate

### 3.2 Duplicate header names (multiple headers with the same key)
GET {{echoBase}}/headers
X-Feature-Flag: new-http-tab
X-Feature-Flag: strict-tls
Accept: application/json
Accept: text/plain;q=0.8

### 3.3 Inspect custom response headers echoed back by server
GET {{echoBase}}/response-headers
    ?X-RateLimit-Limit=1000
    &X-RateLimit-Remaining=997
    &X-Request-Cost=3
    &Cache-Control=public,%20max-age%3D120

### 3.4 Conditional GET with ETag (200 OK when ETag differs)
GET {{echoBase}}/etag/release-v1.4.0
If-None-Match: "release-v1.3.9"

### 3.5 Conditional GET with matching ETag (304 Not Modified, empty body)
GET {{echoBase}}/etag/release-v1.4.0
If-None-Match: release-v1.4.0


# ==============================================================================
# SECTION 4: AUTHENTICATION SCENARIOS
# ==============================================================================

### 4.1 Bearer Token Auth — valid token (200 OK)
GET {{echoBase}}/bearer/{{bearerToken}}
Authorization: Bearer {{bearerToken}}
Accept: application/json

### 4.2 Bearer Token Auth — missing or wrong token (401 Unauthorized)
GET {{echoBase}}/bearer/{{bearerToken}}
Authorization: Bearer wrong-token-value
Accept: application/json

### 4.3 Basic Auth — standard pre-encoded Base64 header (demo:secret -> 200 OK)
GET {{echoBase}}/basic-auth/{{demoUser}}/{{demoPassword}}
Authorization: Basic {{basicBase64}}

### 4.4 Basic Auth — plaintext shorthand (VS Code REST Client: "Basic user pass")
GET {{echoBase}}/basic-auth/{{demoUser}}/{{demoPassword}}
Authorization: Basic {{demoUser}} {{demoPassword}}

### 4.5 Basic Auth — colon shorthand (JetBrains: "Basic user:pass")
GET {{echoBase}}/basic-auth/{{demoUser}}/{{demoPassword}}
Authorization: Basic {{demoUser}}:{{demoPassword}}

### 4.6 Digest Auth challenge inspection (returns 401 WWW-Authenticate challenge header)
GET {{echoBase}}/digest-auth/auth/{{demoUser}}/{{demoPassword}}
Accept: application/json

### 4.7 API Key in header + query parameter simultaneously
GET {{echoApi}}/protected-data?api_key={{apiKey}}
x-api-key: {{apiKey}}
Accept: application/json

### 4.8 Live JWT Login (DummyJSON public demo account — returns real accessToken & refreshToken)
# @name dummyLogin
POST {{dummyBase}}/auth/login
Content-Type: application/json

{
  "username": "emilys",
  "password": "emilyspass",
  "expiresInMins": 30
}

### 4.9 Authenticated Profile Request (paste accessToken from 4.8 into Auth -> Bearer)
GET {{dummyBase}}/auth/me
Authorization: Bearer {{bearerToken}}
Accept: application/json


# ==============================================================================
# SECTION 5: DYNAMIC / BUILT-IN VARIABLES SHOWCASE
# ==============================================================================

### 5.1 Built-in dynamic variables (VS 2026 / VS Code REST Client syntax)
POST {{echoBase}}/post
Content-Type: application/json
X-Request-Id: {{$guid}}

{
  "guid": "{{$guid}}",
  "unixTimestamp": "{{$timestamp}}",
  "yesterdayTimestamp": "{{$timestamp -1 d}}",
  "isoUtc": "{{$datetime iso8601}}",
  "rfc1123Date": "{{$datetime rfc1123}}",
  "localIso": "{{$localDatetime iso8601}}",
  "randomScore": {{$randomInt 1 100}}
}

### 5.2 Built-in dynamic variables (JetBrains HTTP Client syntax)
POST {{echoBase}}/post
Content-Type: application/json
X-Request-Id: {{$uuid}}

{
  "uuid": "{{$uuid}}",
  "timestamp": {{$timestamp}},
  "isoTimestamp": "{{$isoTimestamp}}",
  "randomInt": {{$randomInt}},
  "randomBounded": {{$random.integer(100, 999)}},
  "randomSlug": "{{$random.alphabetic(10)}}",
  "randomEmail": "{{$random.email}}"
}


# ==============================================================================
# SECTION 6: JSON, PATCH & STRUCTURED REQUEST BODIES
# ==============================================================================

### 6.1 Deeply nested JSON with Unicode, numbers, booleans, nulls, and arrays
POST {{echoBase}}/post
Content-Type: application/json; charset=utf-8

{
  "tenant": {
    "id": "tnt_01HV8X99K",
    "name": "Árvíztűrő Tükörfúrógép Kft.",
    "verified": true,
    "parentTenant": null
  },
  "limits": {
    "maxRequestsPerMinute": 1200,
    "timeoutSeconds": 15.5,
    "zeroCheck": 0
  },
  "tags": ["production", "eu-central", "日本語テスト", "🚀"],
  "literalBracesCheck": "Escaped or raw template text"
}

### 6.2 RFC 6902 JSON Patch (application/json-patch+json)
PATCH {{echoApi}}/users/42
Content-Type: application/json-patch+json

[
  { "op": "replace", "path": "/email", "value": "alice.new@example.com" },
  { "op": "add", "path": "/roles/-", "value": "auditor" },
  { "op": "remove", "path": "/temporaryPassword" }
]

### 6.3 RFC 7396 JSON Merge Patch (application/merge-patch+json)
PATCH {{echoApi}}/users/42
Content-Type: application/merge-patch+json

{
  "displayName": "Alice Bauer",
  "preferences": {
    "theme": "dark",
    "legacyBanner": null
  }
}

### 6.4 Newline-Delimited JSON / NDJSON batch upload (application/x-ndjson)
POST {{echoApi}}/telemetry/batch
Content-Type: application/x-ndjson

{"ts":"2026-12-10T14:00:00Z","event":"app.open","durationMs":42}
{"ts":"2026-12-10T14:00:05Z","event":"tab.create","tool":"http"}
{"ts":"2026-12-10T14:00:07Z","event":"http.send","status":200,"durationMs":183}

### 6.5 POST with explicit empty body (Content-Length: 0 trigger endpoint)
POST {{echoApi}}/jobs/rebuild-index/trigger
Content-Length: 0
Accept: application/json


# ==============================================================================
# SECTION 7: FORM URL-ENCODED & MULTIPART FORM-DATA
# ==============================================================================

### 7.1 URL-encoded form submission — single line
POST {{echoBase}}/post
Content-Type: application/x-www-form-urlencoded

grant_type=client_credentials&client_id=${brand.slug}-cli&scope=read%3Aitems%20write%3Aitems

### 7.2 URL-encoded form submission — multiline continuation (& on each line)
POST {{echoBase}}/post
Content-Type: application/x-www-form-urlencoded

username=emilys
&email=emily.johnson%40example.com
&role=maintainer
&newsletter=true

### 7.3 Multipart form-data with text fields, JSON part, and file attachment
POST {{echoBase}}/post
Content-Type: multipart/form-data; boundary=----PlaygroundBoundary7MA4YWxkTrZu0gW

------PlaygroundBoundary7MA4YWxkTrZu0gW
Content-Disposition: form-data; name="title"

Quarterly Architecture Report
------PlaygroundBoundary7MA4YWxkTrZu0gW
Content-Disposition: form-data; name="metadata"
Content-Type: application/json

{"department":"Engineering","confidential":false,"year":2026}
------PlaygroundBoundary7MA4YWxkTrZu0gW
Content-Disposition: form-data; name="notes"; filename="notes.txt"
Content-Type: text/plain; charset=utf-8

< ./payloads/notes.txt
------PlaygroundBoundary7MA4YWxkTrZu0gW
Content-Disposition: form-data; name="diagram"; filename="badge.svg"
Content-Type: image/svg+xml

< ./payloads/badge.svg
------PlaygroundBoundary7MA4YWxkTrZu0gW--


# ==============================================================================
# SECTION 8: XML, SOAP, CSV & PLAIN TEXT PAYLOADS
# ==============================================================================

### 8.1 REST XML payload (application/xml)
POST {{echoBase}}/post
Content-Type: application/xml; charset=utf-8
Accept: application/xml, application/json

<?xml version="1.0" encoding="UTF-8"?>
<order id="ORD-2026-88" currency="USD">
  <customer id="CUST-09">
    <name>Ada Lovelace</name>
  </customer>
  <items>
    <item sku="ANALYTICAL-ENGINE" quantity="1" price="9999.00" />
  </items>
</order>

### 8.2 SOAP 1.1 Envelope (text/xml + SOAPAction header)
POST {{echoApi}}/soap/WeatherService
Content-Type: text/xml; charset=utf-8
SOAPAction: "http://example.com/weather/GetForecast"

<?xml version="1.0" encoding="utf-8"?>
<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">
  <soap:Header>
    <wsse:Security xmlns:wsse="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-secext-1.0.xsd">
      <wsse:ApiToken>{{apiKey}}</wsse:ApiToken>
    </wsse:Security>
  </soap:Header>
  <soap:Body>
    <GetForecast xmlns="http://example.com/weather">
      <City>Budapest</City>
      <Days>5</Days>
    </GetForecast>
  </soap:Body>
</soap:Envelope>

### 8.3 CSV bulk import body (text/csv)
POST {{echoApi}}/imports/accounts
Content-Type: text/csv; charset=utf-8

id,company,country,arr_eur
1,Acme Systems,DE,125000
2,Nordic Cloud AB,SE,89000
3,"Comma, Inc.",US,240000

### 8.4 Raw plain text / Markdown body (text/plain)
PUT {{echoApi}}/notes/daily
Content-Type: text/plain; charset=utf-8

# Daily Engineering Log
- Verified .http request parsing across GET, POST, PUT, PATCH, DELETE.
- Checked multiline query params and multipart boundaries.


# ==============================================================================
# SECTION 9: GRAPHQL QUERIES (LIVE PUBLIC ENDPOINT)
# ==============================================================================

### 9.1 GraphQL over standard JSON POST (works in every HTTP client)
POST {{graphqlUrl}}
Content-Type: application/json
Accept: application/json

{
  "query": "query CountryDetails($code: ID!) { country(code: $code) { code name native capital emoji currency languages { code name } continent { name } } }",
  "variables": {
    "code": "{{countryCode}}"
  }
}

### 9.2 GraphQL native block syntax (VS Code REST Client X-REQUEST-TYPE: GraphQL)
POST {{graphqlUrl}}
Content-Type: application/json
X-REQUEST-TYPE: GraphQL

query FilterCountriesByContinent($continentCode: String!) {
  countries(filter: { continent: { eq: $continentCode } }) {
    code
    name
    capital
    currency
  }
}

{
  "continentCode": "EU"
}


# ==============================================================================
# SECTION 10: HTTP STATUS CODES & ERROR RESPONSES
# ==============================================================================

### 10.1 200 OK
GET {{echoBase}}/status/200

### 10.2 201 Created
POST {{echoBase}}/status/201
Content-Type: application/json

{ "created": true }

### 10.3 204 No Content (empty response body)
DELETE {{echoBase}}/status/204

### 10.4 400 Bad Request
POST {{echoBase}}/status/400
Content-Type: application/json

{ "invalidField": "missing_required_value" }

### 10.5 401 Unauthorized
GET {{echoBase}}/status/401

### 10.6 403 Forbidden
GET {{echoBase}}/status/403

### 10.7 404 Not Found
GET {{echoBase}}/status/404

### 10.8 418 I'm a teapot
GET {{echoBase}}/status/418

### 10.9 429 Too Many Requests (rate limiting check)
GET {{echoBase}}/status/429

### 10.10 500 Internal Server Error
GET {{echoBase}}/status/500

### 10.11 503 Service Unavailable
GET {{echoBase}}/status/503


# ==============================================================================
# SECTION 11: REDIRECTS & COOKIES
# ==============================================================================

### 11.1 Multi-hop redirect (3 hops -> final 200 OK when auto-follow is enabled)
GET {{echoBase}}/redirect/3

### 11.2 Disabled redirect following (# @no-redirect -> inspect raw 302 + Location header)
# @no-redirect
GET {{echoBase}}/redirect-to?url=https%3A%2F%2Fhttpbun.com%2Fget&status_code=302

### 11.3 307 Temporary Redirect preserving POST method & body
POST {{echoBase}}/redirect-to?url=https%3A%2F%2Fhttpbun.com%2Fpost&status_code=307
Content-Type: application/json

{ "preserveMethod": true }

### 11.4 Server sets cookies via Set-Cookie header
# @no-redirect
GET {{echoBase}}/cookies/set/app_theme/dark

### 11.5 Send explicit Cookie header without cookie jar persistence
# @no-cookie-jar
GET {{echoBase}}/cookies
Cookie: app_session=sess_abc123; app_theme=dark; app_locale=en-US


# ==============================================================================
# SECTION 12: RESPONSE CONTENT TYPES, COMPRESSION & BINARY MEDIA
# ==============================================================================

### 12.1 Compressed response — gzip
GET {{binBase}}/gzip
Accept-Encoding: gzip

### 12.2 Compressed response — Brotli (br)
GET {{binBase}}/brotli
Accept-Encoding: br

### 12.3 Compressed response — deflate
GET {{binBase}}/deflate
Accept-Encoding: deflate

### 12.4 XML response document (syntax highlighting / formatting check)
GET {{binBase}}/xml
Accept: application/xml

### 12.5 HTML response document (raw source view, never executes scripts)
GET {{binBase}}/html
Accept: text/html

### 12.6 SVG image response (image/svg+xml)
GET {{binBase}}/image/svg
Accept: image/svg+xml

### 12.7 PNG raster image response (image/png binary preview check)
GET {{binBase}}/image/png
Accept: image/png

### 12.8 JPEG raster image response (image/jpeg)
GET {{binBase}}/image/jpeg
Accept: image/jpeg

### 12.9 WebP raster image response (image/webp)
GET {{binBase}}/image/webp
Accept: image/webp

### 12.10 Raw arbitrary binary bytes (application/octet-stream -> Hex view)
GET {{binBase}}/bytes/256

### 12.11 Base64 decoded text endpoint
GET {{echoBase}}/base64/${base64Sample}


# ==============================================================================
# SECTION 13: LATENCY, CANCELLATION / ABORT & STREAMING
# ==============================================================================

### 13.1 Fast 1-second delay (verify elapsed duration indicator)
GET {{echoBase}}/delay/1

### 13.2 Slow 6-second delay (press Send, then test Cancel mid-flight)
GET {{echoBase}}/delay/6

### 13.3 Request with explicit short timeout directive (# @timeout)
# @timeout 2000
GET {{echoBase}}/delay/5

### 13.4 Chunked streaming JSON lines (5 chunks streamed sequentially)
GET {{binBase}}/stream/5


# ==============================================================================
# SECTION 14: DIALECT TORTURE TESTS & PARSER EDGE CASES
# ==============================================================================

### 14.1 Unrecognized IDE-specific tokens passed through verbatim as literal text
POST {{echoApi}}/dangerous-operation
Content-Type: application/json

{
  "targetEnvironment": "{{$prompt envName Target environment (staging/prod)}}",
  "osUser": "{{$processEnv USERNAME}}",
  "dotenvExample": "{{$dotenv OPTIONAL_LOCAL_SECRET}}"
}

### 14.2 External file body inclusion (< raw file)
POST {{echoBase}}/post
Content-Type: application/json

< ./payloads/order.json

### 14.3 External file body with variable substitution + output redirection
POST {{echoBase}}/post
Content-Type: application/json

<@ ./payloads/order-template.json

>> ./responses/last-post-response.json

### 14.4 Pre-request and post-response handler scripts (stripped cleanly)
< {%
  request.variables.set("computedNonce", "nonce-" + Date.now());
%}
GET {{echoBase}}/get?nonce={{$uuid}}
Accept: application/json

> {%
  client.test("Status is 200", function() {
    client.assert(response.status === 200, "Expected 200 OK");
  });
%}

### 14.5 Inline cURL syntax inside a .http file
curl -X POST "{{echoBase}}/post" \\
  -H "Content-Type: application/json" \\
  -H "X-Imported-From: curl" \\
  -d '{"hello":"from inline curl","count":3}'

###
# 14.6 Bare ### separator with no title, mixed comments, and extra blank lines
# Hash comment style before request

GET {{echoBase}}/anything/minimal-separator-test
X-Test-Case: bare-separator
`;
