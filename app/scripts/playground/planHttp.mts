import type { PlanBuilder } from './filesPlan.mts';
import { png, shade } from './formats.mts';
import { httpSamples, httpTextPayloads } from './httpSamples.mts';
import { sampleHttp } from './httpTour.mts';

export function planHttp({ file, section }: PlanBuilder): void {
  section(
    'http',
    'Requests in .http and .rest files against live public test services (httpbun.com, httpbin.org, dummyjson.com and countries.trevorblades.com/graphql), to edit with F4 and open in an HTTP tab with Alt+Enter inside any ### block: sample.http walks through every method, query style, header, auth scheme, dynamic {{$variable}}, body kind, status code, redirect, compression, image or binary response, timeout and dialect edge case; rest-crud.http runs CRUD and a live JWT login, graphql.http native and JSON GraphQL queries, uploads-and-files.http forms, multipart attachments and < ./payloads/... body files with their companion payloads beside them, responses-and-media.http pretty/raw text, image previews, hex bytes, redirects and cancellation, and legacy.rest a .rest file with implicit GET, Host headers and inline curl.',
  );
  file('http/sample.http', sampleHttp);
  for (const [name, content] of Object.entries(httpSamples)) {
    file(`http/${name}`, content);
  }
  for (const [name, content] of Object.entries(httpTextPayloads)) {
    file(`http/payloads/${name}`, content);
  }
  file('http/payloads/avatar.png', () =>
    png(64, 64, (x, y) => [
      shade(0.15 + x * 0.6),
      shade(0.35 + y * 0.45),
      shade(0.85 - x * 0.4),
    ]),
  );
}
