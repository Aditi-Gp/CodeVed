const API_SERVER_URL = import.meta.env.VITE_API_SERVER_URL || "http://localhost:5000";
const EXECUTION_BACKEND_URL = import.meta.env.VITE_EXECUTION_BACKEND_URL || "http://localhost:8000";

export const getToken = () => window.localStorage.getItem("codeved_token");

export const saveSession = ({ token, refreshToken, user }) => {
  window.localStorage.setItem("codeved_token", token);
  if (refreshToken) window.localStorage.setItem("codeved_refresh_token", refreshToken);
  if (user) window.localStorage.setItem("codeved_user", JSON.stringify(user));
};

export const clearSession = () => {
  window.localStorage.removeItem("codeved_token");
  window.localStorage.removeItem("codeved_refresh_token");
  window.localStorage.removeItem("codeved_user");
};

export const refreshSession = async () => {
  const refreshToken = window.localStorage.getItem("codeved_refresh_token");
  if (!refreshToken) throw new Error("No refresh token available");

  const response = await fetch(`${API_SERVER_URL}/api/auth/refresh`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ refreshToken }),
    signal: AbortSignal.timeout(10000),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || "Session refresh failed");
  saveSession(payload);
  return payload;
};

async function request(baseUrl, endpoint, options = {}, retry = true) {
  const { publicRequest, ...fetchOptions } = options;
  const headers = { ...(options.body && { "Content-Type": "application/json" }), ...(options.headers || {}) };
  const token = baseUrl === API_SERVER_URL && !publicRequest ? getToken() : null;
  if (token) headers.Authorization = `Bearer ${token}`;

  const response = await fetch(`${baseUrl}${endpoint}`, { ...fetchOptions, headers });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401 && retry && token && !["/api/auth/login", "/api/auth/register"].includes(endpoint)) {
      try {
        await refreshSession();
        return request(baseUrl, endpoint, options, false);
      } catch {
        clearSession();
      }
    }
    const error = new Error(payload.error || payload.message || `Request failed (${response.status})`);
    error.status = response.status;
    error.kind = payload.kind;
    error.verdict = payload.verdict;
    throw error;
  }
  return payload;
}

export const apiRequest = (endpoint, options) => request(API_SERVER_URL, endpoint, options);
export const executionRequest = (endpoint, options) => request(EXECUTION_BACKEND_URL, endpoint, { ...options, publicRequest: true });

export const login = (credentials) => apiRequest("/api/auth/login", {
  method: "POST",
  body: JSON.stringify(credentials),
});

export const register = (details) => apiRequest("/api/auth/register", {
  method: "POST",
  body: JSON.stringify(details),
});

export async function getProblems(signal) {
  const transient = [408, 500, 502, 503, 504];
  for (let attempt = 0; ; attempt++) {
    const timeout = AbortSignal.timeout(7000);
    try {
      const data = await apiRequest("/api/problems", {
        publicRequest: true,
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      });
      if (!Array.isArray(data)) throw new Error("The catalogue returned an unexpected response");
      return data;
    } catch (error) {
      if (signal?.aborted || attempt > 0 ||
          !(transient.includes(error.status) || error.name === "TimeoutError" || error instanceof TypeError)) throw error;
    }
  }
}
export const getProblem = (id) => apiRequest(`/api/problems/${encodeURIComponent(id)}`, { signal: AbortSignal.timeout(10000) });
export const getDashboard = () => apiRequest("/api/users/me/dashboard");
export const verifyToken = () => apiRequest("/api/auth/verify");
export const getProgress = (userId) => apiRequest(`/api/auth/${encodeURIComponent(userId)}/progress`);
export const getSupportedLanguages = () => executionRequest("/languages");
export const getExecutionHealth = () => executionRequest("/");

async function pollResult(result, isPending, read) {
  const deadline = Date.now() + 195000;
  while (isPending(result)) {
    if (Date.now() >= deadline) throw new Error("Result is still pending. Check the dashboard for submitted solutions.");
    await new Promise(resolve => setTimeout(resolve, 1500));
    result = await read(AbortSignal.timeout(10000));
  }
  return result;
}

export async function runCode(language, code, input = "") {
  const result = await executionRequest("/run", {
    method: "POST", body: JSON.stringify({ language, code, input }), signal: AbortSignal.timeout(30000),
  });
  return pollResult(result, data => Boolean(data.runToken), signal => executionRequest("/run", {
    headers: { "X-Run-Token": result.runToken }, signal,
  }));
}

export async function submitCode(problemId, language, code) {
  const endpoint = `/api/submit/${encodeURIComponent(problemId)}`;
  const idempotencyKey = crypto.randomUUID();
  const submit = () => apiRequest(endpoint, {
    method: "POST", body: JSON.stringify({ language, code }), signal: AbortSignal.timeout(15000),
    headers: { "Idempotency-Key": idempotencyKey },
  });
  const result = await submit().catch(error => {
    if (error.name === "TimeoutError" || error instanceof TypeError) return submit();
    throw error;
  });
  return pollResult(result, data => Boolean(data.state), signal => apiRequest(
    `/api/submit/${encodeURIComponent(result.submissionId)}/result`, { signal },
  ));
}

export const explainCode = (language, code) => apiRequest("/api/explain", {
  method: "POST",
  body: JSON.stringify({ language, code }),
});
