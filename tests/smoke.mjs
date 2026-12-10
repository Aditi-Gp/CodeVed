import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

const frontend = process.env.CODEVED_FRONTEND_URL || 'http://127.0.0.1';
const api = process.env.CODEVED_API_URL || 'http://127.0.0.1:5000';
const runner = process.env.CODEVED_RUNNER_URL || 'http://127.0.0.1:8000';

async function request(route, { body, token, base = api } = {}) {
  const response = await fetch(base + route, {
    method: body === undefined ? 'GET' : 'POST',
    body: body === undefined ? undefined : JSON.stringify(body),
    headers: {
      ...(token && { Authorization: `Bearer ${token}` }),
      ...(body !== undefined && { 'Content-Type': 'application/json' }),
    },
    signal: AbortSignal.timeout(30000),
  });
  const data = await response.json();
  assert.equal(response.status, 200, JSON.stringify(data));
  return data;
}

const pages = [
  ['/', 'CodeVed, Get fluent, not just ranked'],
  ['/login&register', 'Authenticate — CodeVed'],
  ['/problemlist', 'Problems — CodeVed'],
  ['/compiler', 'Compiler — CodeVed'],
  ['/dashboard', 'Dashboard — CodeVed'],
];

for (const [route, title] of pages) {
  const response = await fetch(frontend + route, { signal: AbortSignal.timeout(5000) });
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.ok(html.includes(`<title>${title}</title>`), `Unexpected page at ${route}`);
  const asset = html.match(/<script[^>]+src="([^"]+)"/)?.[1];
  assert.ok(asset, `Vite build script missing on ${route}`);
  const script = await fetch(new URL(asset, frontend), { signal: AbortSignal.timeout(5000) });
  assert.equal(script.status, 200);
  assert.match(script.headers.get('content-type'), /javascript/);
}

const username = `smoke-${randomUUID().slice(0, 8)}`;
const credentials = { email: `${username}@example.test`, password: randomUUID() };
await request('/api/auth/register', { body: { username, ...credentials } });
const { token } = await request('/api/auth/login', { body: credentials });
assert.ok(token);

const problems = await request('/api/problems');
const problem = problems.find(item => item.name === 'Sum of Two Numbers');
assert.ok(problem, 'Seed the sample problems before running the smoke test');
const detail = await request(`/api/problems/${problem._id}`);
assert.equal(Object.hasOwn(detail, 'testCases'), false);
assert.deepEqual(detail.examples, [{ input: '2 3', output: '5' }]);
const cpp = '#include <iostream>\nint main(){int a,b;std::cin>>a>>b;std::cout<<a+b;}';
const result = await request(`/api/submit/${problem._id}`, {
  body: { code: cpp, language: 'cpp' }, token,
});
assert.equal(result.verdict, 'Accepted');
const saved = await request(`/api/submit/${result.submissionId}`, { token });
assert.equal(saved.verdict, 'Accepted');
assert.equal(saved.problemId, problem._id);

const output = await request('/run', {
  base: runner, body: { language: 'python', code: 'print("CodeVed")' },
});
assert.equal(output.output, 'CodeVed');
console.log('Smoke test passed: frontend routes, sign-in, C++ submission, saved verdict, and compiler endpoint');
