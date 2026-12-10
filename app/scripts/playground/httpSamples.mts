import { brand } from '../../src/lib/shared/brand.ts';

const restCrudHttp = `# Realistic REST CRUD & JWT Authentication Workflow (DummyJSON)
# Place the cursor inside any ### block and press Alt+Enter to open it in HTTP.

@baseUrl = https://dummyjson.com
@pageSize = 10
@productId = 12
@userAgent = ${brand.name}-Playground/1.0

### List products with pagination and field projection
GET {{baseUrl}}/products
    ?limit={{pageSize}}
    &skip=0
    &select=id,title,category,price,rating,stock
Accept: application/json
User-Agent: {{userAgent}}

### Search products by keyword
GET {{baseUrl}}/products/search?q=laptop&limit=5
Accept: application/json

### Get a single product by ID
GET {{baseUrl}}/products/{{productId}}
Accept: application/json

### Create a new product (simulated 201/200 creation)
POST {{baseUrl}}/products/add
Content-Type: application/json
Accept: application/json

{
  "title": "Ergonomic Split Keyboard",
  "description": "Hot-swappable low-profile switches with tenting kit",
  "category": "accessories",
  "price": 189,
  "stock": 24,
  "tags": ["keyboard", "ergonomic", "hardware"]
}

### Replace product fields with PUT
PUT {{baseUrl}}/products/{{productId}}
Content-Type: application/json

{
  "title": "Ergonomic Split Keyboard Pro",
  "price": 199,
  "stock": 18
}

### Partially update product price with PATCH
PATCH {{baseUrl}}/products/{{productId}}
Content-Type: application/json

{
  "price": 169
}

### Delete a product
DELETE {{baseUrl}}/products/{{productId}}
Accept: application/json

### Log in with public demo credentials to receive a live JWT accessToken
POST {{baseUrl}}/auth/login
Content-Type: application/json

{
  "username": "emilys",
  "password": "emilyspass",
  "expiresInMins": 30
}
`;

const graphqlHttp = `# Live Public Countries GraphQL Playground
# Endpoint: https://countries.trevorblades.com/graphql

@graphqlEndpoint = https://countries.trevorblades.com/graphql
@countryCode = JP
@continentCode = EU

### Query a single country using native GraphQL block + variables JSON
POST {{graphqlEndpoint}}
Content-Type: application/json
X-Request-Type: GraphQL

query CountryOverview($code: ID!) {
  country(code: $code) {
    code
    name
    native
    capital
    emoji
    currency
    phone
    continent {
      code
      name
    }
    languages {
      code
      name
      native
    }
  }
}

{
  "code": "{{countryCode}}"
}

### Filter countries in a continent using native GraphQL block
POST {{graphqlEndpoint}}
Content-Type: application/json
X-Request-Type: GraphQL

query CountriesInContinent($continent: String!) {
  countries(filter: { continent: { eq: $continent } }) {
    code
    name
    capital
    currency
    emoji
  }
}

{
  "continent": "{{continentCode}}"
}

### List all continents over standard JSON GraphQL envelope
POST {{graphqlEndpoint}}
Content-Type: application/json
Accept: application/json

{
  "query": "query AllContinents { continents { code name countries { code } } }"
}

### Introspect GraphQL schema types
POST {{graphqlEndpoint}}
Content-Type: application/json
X-Request-Type: GraphQL

query SchemaTypes {
  __schema {
    queryType {
      name
    }
    types {
      kind
      name
    }
  }
}
`;

const uploadsAndFilesHttp = `# Form Submissions, Multipart File Uploads & External Body Includes
# Every relative < ./payloads/... file below is generated next to this file.

@echoBase = https://httpbun.com
@apiVersion = v2
@productId = 42

### OAuth-style x-www-form-urlencoded token exchange
POST {{echoBase}}/post
Content-Type: application/x-www-form-urlencoded
Accept: application/json

grant_type=authorization_code
&client_id=${brand.slug}-desktop
&redirect_uri=https%3A%2F%2Fexample.com%2Fcallback
&code=auth_code_{{$random.alphabetic(12)}}

### Multipart form-data upload with text, JSON metadata, SVG, TXT, and PNG files
POST {{echoBase}}/post
Content-Type: multipart/form-data; boundary=----UploadBoundary9921A

------UploadBoundary9921A
Content-Disposition: form-data; name="release"

2026.12
------UploadBoundary9921A
Content-Disposition: form-data; name="manifest"
Content-Type: application/json

{"channel":"stable","signed":true}
------UploadBoundary9921A
Content-Disposition: form-data; name="notes"; filename="notes.txt"
Content-Type: text/plain; charset=utf-8

< ./payloads/notes.txt
------UploadBoundary9921A
Content-Disposition: form-data; name="badge"; filename="badge.svg"
Content-Type: image/svg+xml

< ./payloads/badge.svg
------UploadBoundary9921A
Content-Disposition: form-data; name="avatar"; filename="avatar.png"
Content-Type: image/png

< ./payloads/avatar.png
------UploadBoundary9921A--

### External JSON body sent verbatim from disk (< ./payloads/order.json)
POST {{echoBase}}/post
Content-Type: application/json
X-Correlation-Id: {{$uuid}}

< ./payloads/order.json

### External JSON template with {{variable}} expansion (<@ ./payloads/order-template.json)
POST {{echoBase}}/post
Content-Type: application/json
X-Correlation-Id: {{$uuid}}

<@ ./payloads/order-template.json
`;

const responsesAndMediaHttp = `# Response Viewer Modes: Pretty/Raw, Compression, Images, Hex, Redirects & Timeouts

@echoBase = https://httpbun.com
@binBase = https://httpbin.org

### Pretty vs Raw JSON response (50 products for search & word-wrap testing)
GET https://dummyjson.com/products?limit=50
Accept: application/json

### XML response document (Pretty / Raw XML formatting)
GET {{binBase}}/xml
Accept: application/xml

### HTML response document (rendered safely as highlighted source text)
GET {{binBase}}/html
Accept: text/html

### Brotli-compressed JSON response
GET {{binBase}}/brotli
Accept-Encoding: br

### Gzip-compressed JSON response
GET {{binBase}}/gzip
Accept-Encoding: gzip

### PNG image response (switches response viewer to Image Preview with zoom & pan)
GET {{binBase}}/image/png
Accept: image/png

### SVG vector response (Image Preview + switchable to Text / Hex)
GET {{binBase}}/image/svg
Accept: image/svg+xml

### WebP image response
GET {{binBase}}/image/webp
Accept: image/webp

### Arbitrary binary bytes (opens in paged Hex view)
GET {{binBase}}/bytes/512

### Follow 3 redirect hops automatically (inspect Redirects in the Headers tab afterwards)
GET {{echoBase}}/redirect/3

### Stop at first 302 redirect without following (# @no-redirect)
# @no-redirect
GET {{echoBase}}/redirect-to?url=https%3A%2F%2Fhttpbun.com%2Fget&status_code=302

### Short 1.5s timeout against a 5s endpoint (# @timeout 1500)
# @timeout 1500
GET {{echoBase}}/delay/5

### Slow 8s endpoint to test clicking Cancel while in flight
GET {{echoBase}}/delay/8
`;

const legacyRest = `# .rest Extension Variant — Shorthands, Auth, Origin-Form & Inline cURL

@host = httpbun.com
@echo = https://httpbun.com
@user = demo
@pass = secret
@token = rest-file-bearer-2026

### Implicit GET without method keyword
{{echo}}/get?source=legacy-rest-file

### Origin-form request path combined with Host header
GET /anything/wire-origin?format=rest HTTP/1.1
Host: {{host}}
Accept: application/json

### Basic auth with space-separated credentials
GET {{echo}}/basic-auth/{{user}}/{{pass}}
Authorization: Basic {{user}} {{pass}}

### Bearer token auth with dynamic request ID
GET {{echo}}/bearer/{{token}}
Authorization: Bearer {{token}}
X-Request-Id: {{$guid}}
X-Timestamp: {{$datetime iso8601}}

### Inline cURL command imported directly into the HTTP workbench
curl -X POST "{{echo}}/post" \\
  -H "Content-Type: application/json" \\
  -H "X-Source: rest-curl" \\
  -d '{"imported":true,"client":"${brand.slug}"}'
`;

export const httpSamples: Readonly<Record<string, string>> = {
  'rest-crud.http': restCrudHttp,
  'graphql.http': graphqlHttp,
  'uploads-and-files.http': uploadsAndFilesHttp,
  'responses-and-media.http': responsesAndMediaHttp,
  'legacy.rest': legacyRest,
};

export const httpTextPayloads: Readonly<Record<string, string>> = {
  'order.json': `${JSON.stringify(
    {
      orderId: 'ORD-2026-4096',
      customer: {
        name: ' Klára Varga'.trim(),
        city: 'Budapest',
        tier: 'enterprise',
      },
      lines: [
        { sku: 'WORKSTATION-G2', quantity: 2, unitPriceEur: 1450 },
        { sku: 'DOCK-TB5', quantity: 2, unitPriceEur: 240 },
      ],
      paid: true,
    },
    null,
    2,
  )}\n`,
  'order-template.json': `${JSON.stringify(
    {
      apiVersion: '{{apiVersion}}',
      requestId: '{{$uuid}}',
      generatedAt: '{{$isoTimestamp}}',
      productId: '{{productId}}',
      contactEmail: '{{$random.email}}',
    },
    null,
    2,
  )}\n`,
  'notes.txt':
    ' Field report attached from http/payloads/notes.txt.\nUTF-8 check: Árvíztűrő tükörfúrógép — Zürich — 東京 🚀\n'.trimStart(),
  'badge.svg':
    '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="28" viewBox="0 0 120 28">\n  <rect width="120" height="28" rx="4" fill="#1e40af"/>\n  <text x="12" y="18" fill="#ffffff" font-family="monospace" font-size="12">HTTP 200 OK</text>\n</svg>\n',
};
