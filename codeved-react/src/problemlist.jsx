import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import { getProblems } from "./api.js";
import Footer from "./Footer.jsx";
import publicCatalogue from "./public-catalogue.json";

const cacheKey = "codeved.catalogue.v1";
const isPublicSite = ["www.codeved.org", "codeved.org"].includes(window.location.hostname);

function loadSavedCatalogue() {
  try {
    const saved = JSON.parse(window.localStorage.getItem(cacheKey));
    if (Array.isArray(saved?.problems) && saved.problems.length && Date.now() - saved.timestamp < 86400000) {
      return saved.problems;
    }
  } catch {
    // The release snapshot remains usable when browser storage is unavailable.
  }
  return isPublicSite ? publicCatalogue.problems : [];
}

function rememberCatalogue(problems) {
  try {
    if (problems.length) window.localStorage.setItem(cacheKey, JSON.stringify({ problems, timestamp: Date.now() }));
    else window.localStorage.removeItem(cacheKey);
  } catch {
    // A storage failure does not prevent rendering the live catalogue.
  }
}

function ProblemListApp() {
  const [fallback] = useState(loadSavedCatalogue);
  const [view, setView] = useState({ status: fallback.length ? "refreshing" : "loading" });
  const [problems, setProblems] = useState(fallback);
  const [menuOpen, setMenuOpen] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const saved = loadSavedCatalogue();
    setView({ status: saved.length ? "refreshing" : "loading" });
    getProblems(controller.signal).then(response => {
      if (controller.signal.aborted) return;
      rememberCatalogue(response);
      setProblems(response);
      setView({ status: response.length ? "data" : "empty" });
    }).catch(error => {
      if (controller.signal.aborted) return;
      const message = error.status === 429 ? "Too many catalogue requests. Wait a moment and try again."
        : error.name === "TimeoutError" ? "The catalogue took too long to respond. Try again."
          : "The problem catalogue is temporarily unavailable. Try again.";
      if (saved.length) setProblems(saved);
      setView({ status: saved.length ? "saved" : "error", message });
    });
    return () => controller.abort();
  }, [attempt]);

  const filtered = problems.filter(problem => `${problem.name ?? ""} ${problem.difficulty ?? ""} ${(problem.topics ?? []).join(" ")}`
    .toLowerCase().includes(query.trim().toLowerCase()));

  return (
    <div className="relative z-[2] flex min-h-screen flex-col">
      <header className="sticky top-0 z-50 border-b border-[var(--line)] bg-[#f4f0e8]/95 backdrop-blur-xl">
        <div className="mx-auto flex h-[72px] w-full max-w-[1264px] items-center justify-between px-8">
          <a href="/" className="relative z-20 flex items-center gap-[9px] font-serif text-[25px] font-semibold tracking-[-1px]">
            <span className="grid h-7 w-7 -rotate-1 place-items-center border-[1.5px] border-[var(--ink)] font-mono text-[11px] font-medium">&lt;/&gt;</span>
            CodeVed
          </a>
          <nav className={`${menuOpen ? "flex" : "hidden"} absolute left-0 right-0 top-[72px] flex-col gap-5 border-b border-[var(--line)] bg-[var(--paper)] px-6 py-[22px] text-sm text-[var(--muted)] md:static md:flex md:flex-row md:gap-[30px] md:border-0 md:bg-transparent md:p-0`}>
            <a href="/problemlist" className="font-semibold text-[var(--ink)]">Problems</a>
            <a href="/compiler">Compiler</a>
            <a href="/#curriculum">Learn</a>
            <a href="/#mentors">Mentors</a>
          </nav>
          <div className="hidden items-center gap-[18px] md:flex">
            <a href="/login&register" className="text-sm text-[var(--muted)] hover:text-[var(--ink)]">Sign in</a>
            <a href="/dashboard" className="bg-[var(--ink)] px-[17px] py-3 text-[13px] font-semibold text-[var(--paper)] shadow-[4px_4px_0_var(--orange)]">Dashboard ↗</a>
          </div>
          <button className="relative z-20 text-2xl md:hidden" onClick={() => setMenuOpen((open) => !open)} aria-label="menu">☰</button>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1264px] flex-1 px-8 pb-[100px] pt-[60px]">
        <div className="mb-[60px]">
          <h1 className="mb-3 font-serif text-[clamp(42px,5vw,64px)] font-medium leading-none tracking-[-.04em]">The Curriculum</h1>
          <p className="max-w-[600px] font-mono text-base text-[var(--muted)]">Find a problem by name, difficulty, or topic.</p>
        </div>
        {view.status === "loading" && <StatusState><p role="status">Loading problems…</p></StatusState>}
        {view.status === "error" && <StatusState><p role="alert" className="mb-6">{view.message}</p><button onClick={() => setAttempt(value => value + 1)} className="border border-[var(--ink)] px-4 py-2 font-semibold shadow-[3px_3px_0_var(--acid)]">Retry</button></StatusState>}
        {view.status === "empty" && <StatusState><p role="status">No problems are available.</p></StatusState>}
        {view.status === "refreshing" && <p role="status" className="mb-4 font-mono text-sm">Showing a saved catalogue while checking for updates…</p>}
        {view.status === "saved" && <div className="mb-4 flex flex-wrap items-center gap-4">
          <p role="status" className="font-mono text-sm">Showing a saved catalogue. The live catalogue is unavailable.</p>
          <button onClick={() => setAttempt(value => value + 1)} className="border border-[var(--ink)] px-3 py-1 font-semibold">Retry</button>
        </div>}
        {["data", "refreshing", "saved"].includes(view.status) && <>
          <label className="mb-8 block max-w-md font-mono text-sm font-semibold">Search problems
            <input type="search" className="mt-2 block w-full border border-[var(--ink)] bg-[var(--white)] p-3" value={query} onChange={event => setQuery(event.target.value)} />
          </label>
          {filtered.length ? <div className="grid grid-cols-[repeat(auto-fill,minmax(340px,1fr))] gap-8 max-[800px]:grid-cols-1">{filtered.map(problem => <ProblemCard key={problem._id || problem.id} problem={problem} />)}</div>
            : <StatusState><p role="status">No problems match your search.</p></StatusState>}
        </>}
      </main>

      <Footer />
    </div>
  );
}

function StatusState({ className = "", children }) {
  return <section className={`text-center border border-[var(--ink)] bg-[var(--white)] px-5 py-20 shadow-[8px_8px_0_rgba(24,23,20,.08)] ${className}`}>{children}</section>;
}

function ProblemCard({ problem }) {
  const difficulty = getDifficulty(problem.difficulty);
  const description = problem.statement?.trim() ? `${problem.statement.slice(0, 100)}${problem.statement.length > 100 ? "..." : ""}` : "No description";
  return (
    <article className="relative flex flex-col border border-[var(--ink)] bg-[var(--white)] p-7 shadow-[6px_6px_0_rgba(24,23,20,.06)] transition hover:-translate-x-1 hover:-translate-y-1 hover:shadow-[10px_10px_0_var(--orange)]">
      <div className="mb-4 flex items-start justify-between"><span className={`border border-[var(--ink)] px-2 py-1 font-mono text-[10px] font-semibold uppercase tracking-[.05em] ${difficulty.className}`}>{difficulty.label}</span></div>
      <h2 className="mb-3 font-sans text-[22px] font-semibold leading-tight">{problem.name || "Untitled Problem"}</h2>
      <p className={`mb-8 flex-1 font-mono text-sm leading-[1.6] text-[var(--muted)] ${problem.statement ? "" : "italic opacity-70"}`}>{description}</p>
      <div className="flex justify-end border-t border-[var(--line)] pt-5"><a href={`/problemdetails?id=${encodeURIComponent(problem._id || problem.id || "")}`} className="font-mono text-[13px] font-semibold uppercase hover:text-[var(--orange)]">View &amp; Solve ↗</a></div>
    </article>
  );
}

function getDifficulty(difficulty) {
  const normalized = (difficulty || "").toLowerCase();
  if (normalized === "easy") return { label: "Easy", className: "bg-[var(--acid)]" };
  if (normalized === "medium") return { label: "Medium", className: "bg-[var(--orange)] text-[var(--white)]" };
  if (normalized === "hard") return { label: "Hard", className: "bg-[var(--red)] text-[var(--white)]" };
  return { label: difficulty || "Unspecified", className: "border-[var(--muted)] bg-[var(--line)] text-[var(--muted)]" };
}

createRoot(document.getElementById("root")).render(<ProblemListApp />);
